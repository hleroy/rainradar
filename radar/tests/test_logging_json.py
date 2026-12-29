"""Structured JSON log formatter + emit helper."""

from __future__ import annotations

import json
import logging
import warnings

from django.core import mail
from django.core.checks import run_checks
from django.utils.log import AdminEmailHandler

from config.settings import base as base_settings
from radar.logging_json import JsonFormatter
from radar.logging_json import emit


def _record(**extra) -> logging.LogRecord:
    rec = logging.LogRecord(
        name="radar.archiver",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="poll_complete",
        args=(),
        exc_info=None,
    )
    for k, v in extra.items():
        setattr(rec, k, v)
    return rec


def test_formatter_emits_single_line_json():
    rec = _record(event="poll_complete", service="radar", tiles_written=12)
    line = JsonFormatter().format(rec)
    assert "\n" not in line
    payload = json.loads(line)
    assert payload["event"] == "poll_complete"
    assert payload["service"] == "radar"
    assert payload["tiles_written"] == 12
    assert payload["level"] == "INFO"
    assert "timestamp" in payload


def test_formatter_includes_exception():
    try:
        raise ValueError("boom")
    except ValueError:
        import sys  # noqa: PLC0415

        rec = logging.LogRecord(
            "radar",
            logging.ERROR,
            __file__,
            1,
            "fail",
            (),
            sys.exc_info(),
        )
    payload = json.loads(JsonFormatter().format(rec))
    assert "ValueError" in payload["exc_info"]


def test_default_mailer_discards_mail():
    """The configured default mailer is the dummy backend: the app sends no email.

    Read from the settings module itself, because the test runner swaps every
    MAILERS alias for locmem at runtime.
    """
    assert base_settings.MAILERS == {
        "default": {"BACKEND": "django.core.mail.backends.dummy.EmailBackend"}
    }


def test_admin_email_handler_does_not_warn():
    """A django.request ERROR goes through a configured mailer, with no warning.

    Django's default logging wires AdminEmailHandler to the "django" logger. Without
    MAILERS it fell back to SMTP on localhost:25 (no relay exists) and raised Django
    2028's "no default mailer" warning on every logged 5xx.
    """
    rec = logging.LogRecord(
        "django.request", logging.ERROR, __file__, 1, "Internal Server Error", (), None
    )
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        # Connections that earlier tests left open warn whenever the garbage collector
        # runs, which may be right here. They say nothing about the mailer.
        warnings.simplefilter("ignore", ResourceWarning)
        AdminEmailHandler().emit(rec)
    assert [str(w.message) for w in caught] == []
    assert len(mail.outbox) == 1  # locmem stands in for the dummy backend under test


def test_mailers_pass_the_system_checks():
    """No mail check fires, deploy checks included.

    MAILERS = {} would trip mail.W001 on every management command (the archiver's);
    the dummy backend trips the deploy-only mail.E001 unless it is silenced.
    """
    issues = run_checks(include_deployment_checks=True)
    # run_checks() returns silenced messages too; `manage.py check` drops them.
    assert [e.id for e in issues if e.id.startswith("mail.") and not e.is_silenced()] == []


def test_chatty_third_party_loggers_are_quiet():
    """httpx (one line per request) and APScheduler (two per job run) log at WARNING.

    They were ~80% of the archiver's output. Their warnings must still get through.
    """
    assert base_settings.LOGGING["loggers"] == base_settings.QUIET_LOGGERS
    for name in ("httpx", "apscheduler.executors.default", "apscheduler.scheduler"):
        assert not logging.getLogger(name).isEnabledFor(logging.INFO), name
        assert logging.getLogger(name).isEnabledFor(logging.WARNING), name


def test_emit_attaches_event_fields(caplog):
    logger = logging.getLogger("radar.test")
    with caplog.at_level(logging.INFO, logger="radar.test"):
        emit(logger, logging.INFO, "frame_archived", ts=123, status="ok")
    rec = caplog.records[-1]
    assert rec.event == "frame_archived"
    assert rec.service == "radar"
    assert rec.ts == 123
    assert rec.status == "ok"
