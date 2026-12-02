"""Access to the live WebSocket from the Mediane web dashboard (page /dashboard/ai).

Local use is unchanged: the page served by this server (python run.py, or an
SSH tunnel to the VPS) connects from 127.0.0.1 without a ticket.

A connection that arrives through the public proxy (marked by Caddy with the
X-Mediane-Edge header, overwriting any value a client sends), or that comes
from an allowed origin directly (local development, no proxy), must:
  - come from an allowed origin (MEDIANE_AI_ALLOWED_ORIGINS: the dashboard URL);
  - send as its first message {"cmd": "auth", "ticket": "..."}: a ticket the
    Mediane API issued for the page (POST /api/v1/ai-dashboard/ticket, public
    and rate-limited per IP). The ticket is v1.<payload>.<signature>,
    HMAC-SHA256 with MEDIANE_AI_TICKET_SECRET, valid for 60 seconds, and
    accepted once.

The page is public, so a web viewer never receives the gateway's API address,
unit serial or driver (server/app.py, public_view), sends at most one command
per second, and at most MEDIANE_AI_MAX_REMOTE_CLIENTS (default 20) watch at once.

The ticket travels inside the WebSocket, never in the URL, so it is not
written to the proxy's access log.
"""
import base64
import binascii
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass

AUDIENCE = "mediane-ai-dashboard"
MAX_LIFETIME_SECONDS = 120          # a ticket that claims a longer validity is refused
CLOCK_SKEW_SECONDS = 5              # API and AI service run on the same host
MAX_TICKET_LENGTH = 1024
MIN_SECRET_LENGTH = 32


class TicketError(Exception):
    """The ticket is missing, malformed, forged, expired or already used."""


def _b64decode(text):
    if not isinstance(text, str) or not text:
        raise TicketError("malformed ticket")
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (binascii.Error, ValueError) as error:
        raise TicketError("malformed ticket") from error


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


class TicketVerifier:
    """Checks the API's tickets. One process, one event loop: no locking needed."""

    def __init__(self, secret, clock=time.time):
        self._secret = secret
        self._clock = clock
        self._used = {}                 # ticket id -> expiry, kept until the ticket expires

    def verify(self, ticket):
        if not isinstance(ticket, str) or len(ticket) > MAX_TICKET_LENGTH:
            raise TicketError("malformed ticket")
        parts = ticket.split(".")
        if len(parts) != 3 or parts[0] != "v1":
            raise TicketError("malformed ticket")
        expected = hmac.new(self._secret, f"{parts[0]}.{parts[1]}".encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(_b64decode(parts[2]), expected):
            raise TicketError("invalid signature")
        try:
            claims = json.loads(_b64decode(parts[1]))
        except (UnicodeDecodeError, ValueError) as error:
            raise TicketError("malformed ticket") from error
        if not isinstance(claims, dict) or claims.get("aud") != AUDIENCE:
            raise TicketError("wrong audience")
        sub, jti, iat, exp = (claims.get(k) for k in ("sub", "jti", "iat", "exp"))
        if not (isinstance(sub, str) and sub and isinstance(jti, str) and jti and _is_int(iat) and _is_int(exp)):
            raise TicketError("malformed ticket")
        now = self._clock()
        if exp <= now or iat > now + CLOCK_SKEW_SECONDS or exp - iat > MAX_LIFETIME_SECONDS:
            raise TicketError("expired ticket")
        self._used = {k: v for k, v in self._used.items() if v > now}
        if jti in self._used:
            raise TicketError("ticket already used")
        self._used[jti] = exp
        return {"sub": sub, "jti": jti}


@dataclass(frozen=True)
class RemoteAccess:
    verifier: TicketVerifier
    origins: frozenset
    max_clients: int

    def allows_origin(self, origin):
        return bool(origin) and origin.rstrip("/") in self.origins


def from_env(environ=os.environ):
    """None when remote access is not configured: the proxy then gets nothing."""
    secret = environ.get("MEDIANE_AI_TICKET_SECRET", "")
    origins = frozenset(o.strip().rstrip("/") for o in environ.get("MEDIANE_AI_ALLOWED_ORIGINS", "").split(",")
                        if o.strip())
    if not secret and not origins:
        return None
    if len(secret) < MIN_SECRET_LENGTH:
        raise RuntimeError(f"MEDIANE_AI_TICKET_SECRET must be at least {MIN_SECRET_LENGTH} characters")
    if not origins or any(not o.startswith(("https://", "http://localhost", "http://127.0.0.1")) for o in origins):
        raise RuntimeError("MEDIANE_AI_ALLOWED_ORIGINS must list https origins (http only for localhost)")
    max_clients = int(environ.get("MEDIANE_AI_MAX_REMOTE_CLIENTS", "20"))
    return RemoteAccess(TicketVerifier(secret.encode()), origins, max(1, max_clients))
