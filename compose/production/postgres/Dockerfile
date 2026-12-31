# Pinned to a full version on purpose: the bare `17` tag floats across patch
# releases, so Dependabot can only ever see a major bump (17 -> 18) and patch
# updates land invisibly on rebuild. Pinning makes each one an explicit PR.
# Majors are ignored in .github/dependabot.yml — they need pg_upgrade.
# Also pinned by digest: tags are mutable; Dependabot refreshes the digest
# (after its cooldown) when the tag is republished. Never drop the @sha256.
FROM docker.io/postgres:17.12@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9

COPY ./compose/production/postgres/maintenance /usr/local/bin/maintenance
RUN chmod +x /usr/local/bin/maintenance/*
RUN mv /usr/local/bin/maintenance/* /usr/local/bin \
    && rmdir /usr/local/bin/maintenance
