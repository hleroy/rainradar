"""Météo-France OAuth2 client-credentials token cache.

Caches a bearer token minted from the portal "application ID" (a base64 blob =
``base64(consumer_key:consumer_secret)``) and refreshes it before expiry.
Refresh is single-flight — N concurrent callers produce exactly one token POST —
via a loop-bound ``asyncio.Lock`` rebuilt when the running loop changes, mirroring
:func:`radar.cache.get_client` (uvicorn keeps one loop; WSGI runserver does not).

A failed refresh is remembered for ``_FAILURE_COOLDOWN_S``: callers in that window
(the observation poll, every forecast lead, the callers queued on the lock behind
the failure) get ``AuthError`` at once instead of each running its own retry
ladder. Without it a long outage multiplied token POSTs — the 2026-11-24 DNS outage
logged ~960 failed fetches an hour — and a real token-endpoint outage would get
the same burst.

Never logs the token or the application ID.
"""

from __future__ import annotations

import asyncio
import logging
import random
import time

import httpx
from django.conf import settings

logger = logging.getLogger(__name__)

# Timeouts + fixed-backoff retry mirror rainviewer.py's frames policy.
_TIMEOUT = httpx.Timeout(connect=3.0, read=5.0, write=5.0, pool=5.0)
_BACKOFFS = (0.5, 1.0, 2.0)  # 3 retries
_BACKOFF_JITTER = 0.25  # de-synchronise a burst that all refreshed on the same tick
_REFRESH_MARGIN_S = 60  # refresh this long before the real expiry (safety margin)
_DEFAULT_TTL_S = 3600  # fallback if the token response omits expires_in
# Fail fast for this long after a refresh gives up. Under the 60 s observation poll,
# so the next poll after a blip always tries again: recovery costs at most one poll.
_FAILURE_COOLDOWN_S = 30.0
# Enough to hold a gateway's error page or JSON fault, small enough for one log line.
_BODY_EXCERPT_CHARS = 500
_REDACTED = "[redacted]"
# The API gateway's fault code for "Address endpoint ... State : SUSPENDED".
_GATEWAY_SUSPENDED_CODE = "303001"


def error_response_fields(resp: httpx.Response, token: str) -> dict[str, object]:
    """Log ``extra=`` fields describing a non-OK Météo-France API response.

    Shared by the DPRadar catalog/product fetches and the PIAF download so an upstream
    error says *which* request failed and what the server answered. The body is
    whitespace-collapsed and truncated, and the bearer token is scrubbed from it in
    case a gateway echoes the request back. The URL carries no secret: the token
    travels in the ``Authorization`` header and never in the query string.

    Redaction runs on the whole body *before* truncation: cutting first could split
    an echoed token and leave its prefix in the log. Only error paths call this, and
    the body is already in memory, so decoding all of it costs nothing that matters.

    Not for the token endpoint: that request carries the application ID in its Basic
    credentials, and only the bearer token is scrubbed here.
    """
    text = resp.content.decode("utf-8", errors="replace")
    if token:
        text = text.replace(token, _REDACTED)
    text = " ".join(text.split())
    return {
        "url": str(resp.request.url),
        "http_status": resp.status_code,
        "response_body": text[:_BODY_EXCERPT_CHARS],
    }


def is_gateway_suspended(resp: httpx.Response) -> bool:
    """Whether a 5xx is the gateway refusing for a backend it has suspended.

    Météo-France's API gateway (WSO2 API Manager) takes a failing backend out of
    service for a while and, until it lifts the suspension, answers every request
    with HTTP 500 and the JSON fault ``{"code": "303001", ... "State : SUSPENDED"}``
    without forwarding anything. All 179 HTTP 500s logged in the two days after
    v1.0.14 (radar and PIAF alike) were this fault, and the suspensions lasted from
    under a minute to several minutes.

    So callers treat it as a fast-fail signal and leave recovery to their next
    scheduled tick. Measured over those two days, a seconds-long retry ladder
    recovered from it only rarely (2 of 26 catalog ladders, ~2 of 13 PIAF leads); the
    rest repeated the same refusal, and the same log line, 3-4 times. Giving those few
    up costs at most one tick (the catalog is re-polled a minute later, well inside a
    frame's 5-minute window; a failed frame or forecast run is retried after its
    cooldown), and loses no frame.
    """
    if resp.status_code < httpx.codes.INTERNAL_SERVER_ERROR:
        return False
    try:
        fault = resp.json()
    except ValueError:  # not JSON (incl. undecodable bytes): some other 5xx
        return False
    return isinstance(fault, dict) and fault.get("code") == _GATEWAY_SUSPENDED_CODE


class AuthError(Exception):
    """Token could not be obtained after retries. Provider chains it onward."""


class MeteoFranceAuth:
    def __init__(self) -> None:
        self._token: str | None = None
        self._expires_at: float = 0.0  # monotonic-clock deadline
        self._failed_until: float = 0.0  # monotonic; refresh skipped (AuthError) before this
        self._lock: asyncio.Lock | None = None
        self._lock_loop: asyncio.AbstractEventLoop | None = None

    def _get_lock(self) -> asyncio.Lock:
        """Return an ``asyncio.Lock`` bound to the running loop (rebuilt on change)."""
        loop = asyncio.get_running_loop()
        if self._lock is None or self._lock_loop is not loop:
            self._lock = asyncio.Lock()
            self._lock_loop = loop
        return self._lock

    def _valid(self) -> bool:
        return self._token is not None and time.monotonic() < self._expires_at - _REFRESH_MARGIN_S

    async def get_token(self) -> str:
        """Return a valid bearer token, refreshing (single-flight) when needed."""
        if self._valid():
            return self._token  # type: ignore[return-value]  # _valid ⇒ not None
        async with self._get_lock():
            # Re-check under the lock: another caller may have refreshed while we waited.
            if self._valid():
                return self._token  # type: ignore[return-value]
            if time.monotonic() < self._failed_until:
                raise AuthError  # a refresh just gave up: don't run another ladder yet
            try:
                self._token, self._expires_at = await self._refresh()
            except AuthError:
                self._failed_until = time.monotonic() + _FAILURE_COOLDOWN_S
                raise
            self._failed_until = 0.0
            return self._token

    async def invalidate(self, stale: str) -> None:
        """Drop ``stale``, the token a 401 rejected, so the next ``get_token`` refreshes.

        A no-op if the cache already holds a different token. Minting revokes the
        application's previous token, and callers sharing this instance (the forecast's
        concurrent leads, the observation poll) get their 401s back at different
        moments: dropping whatever is cached would throw away the token another
        caller's 401 just minted, and each late 401 would mint — and revoke — again.
        """
        async with self._get_lock():
            if self._token != stale:
                return  # already replaced since that request went out: use the new one
            self._token = None
            self._expires_at = 0.0

    async def _refresh(self) -> tuple[str, float]:
        headers = {
            "Authorization": f"Basic {settings.METEOFRANCE_APPLICATION_ID}",
            "Content-Type": "application/x-www-form-urlencoded",
        }
        data = {"grant_type": "client_credentials"}
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            for attempt in range(len(_BACKOFFS) + 1):
                try:
                    resp = await client.post(
                        settings.METEOFRANCE_TOKEN_URL,
                        data=data,
                        headers=headers,
                    )
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    logger.warning("Météo-France token fetch error: %r", exc)
                else:
                    if resp.status_code == httpx.codes.OK:
                        return self._parse_token(resp)
                    # A 4xx (bad/expired credentials) will not fix on retry — fail fast.
                    logger.warning("Météo-France token endpoint -> HTTP %s", resp.status_code)
                    if resp.status_code < httpx.codes.INTERNAL_SERVER_ERROR:
                        break
                if attempt < len(_BACKOFFS):
                    await asyncio.sleep(_BACKOFFS[attempt] + random.uniform(0.0, _BACKOFF_JITTER))  # noqa: S311
        raise AuthError

    @staticmethod
    def _parse_token(resp: httpx.Response) -> tuple[str, float]:
        try:
            payload = resp.json()
        except ValueError as exc:
            raise AuthError from exc
        token = payload.get("access_token")
        if not isinstance(token, str) or not token:
            raise AuthError
        ttl = payload.get("expires_in")
        ttl = int(ttl) if isinstance(ttl, (int, float)) and ttl > 0 else _DEFAULT_TTL_S
        return token, time.monotonic() + ttl
