from __future__ import annotations

import hmac
import hashlib
import base64
import json
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import Header, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .config import Settings
from .errors import ForbiddenError, UnauthorizedError


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode((text + padding).encode("ascii"))


@dataclass
class PairingCodeEntry:
    code: str
    expires_at: float
    used: bool = False


@dataclass
class SessionClaims:
    jti: str
    client_name: str
    exp: float


class SecurityManager:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        # Ephemeral HMAC signing key per worker boot (invalidates old tokens across restarts)
        self._hmac_key: bytes = secrets.token_bytes(32)
        self._bootstrap_secret: str = settings.bootstrap_secret or secrets.token_urlsafe(24)
        self._pairing_codes: dict[str, PairingCodeEntry] = {}
        self._revoked_jtis: set[str] = set()
        self._active_sessions: dict[str, float] = {}
        # Generate one initial code for local CLI/Tauri pairing
        self.initial_pairing_code = self.issue_pairing_code()

    @property
    def bootstrap_secret(self) -> str:
        return self._bootstrap_secret

    def verify_bootstrap_secret(self, provided: str | None) -> None:
        if not provided or not hmac.compare_digest(provided, self._bootstrap_secret):
            raise ForbiddenError("Invalid bootstrap secret.", error_code="INVALID_BOOTSTRAP_SECRET")

    def issue_pairing_code(self) -> str:
        now = time.time()
        # Prune expired codes
        self._pairing_codes = {
            k: v for k, v in self._pairing_codes.items() if v.expires_at > now and not v.used
        }
        code = secrets.token_hex(4).upper()  # 8 hex chars, e.g. A3F91C0B
        self._pairing_codes[code] = PairingCodeEntry(
            code=code,
            expires_at=now + self.settings.pairing_code_ttl_seconds,
        )
        return code

    def exchange_pairing_code(self, code: str, client_name: str) -> tuple[str, SessionClaims]:
        normalized = code.strip().upper()
        now = time.time()
        entry = self._pairing_codes.get(normalized)
        if not entry:
            raise UnauthorizedError("Invalid pairing code.", error_code="INVALID_PAIRING_CODE")
        if entry.used:
            raise UnauthorizedError("Pairing code already used.", error_code="PAIRING_CODE_USED")
        if entry.expires_at <= now:
            raise UnauthorizedError("Pairing code expired.", error_code="PAIRING_CODE_EXPIRED")

        entry.used = True
        return self._mint_session_token(client_name=client_name)

    def _mint_session_token(self, client_name: str) -> tuple[str, SessionClaims]:
        now = time.time()
        exp = now + self.settings.session_token_ttl_seconds
        jti = secrets.token_hex(16)
        payload = {"jti": jti, "client_name": client_name, "iat": int(now), "exp": int(exp)}
        payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        sig = hmac.new(self._hmac_key, payload_b64.encode("ascii"), hashlib.sha256).digest()
        token = f"{payload_b64}.{_b64url_encode(sig)}"
        self._prune_sessions(now)
        self._active_sessions[jti] = exp
        return token, SessionClaims(jti=jti, client_name=client_name, exp=exp)

    def verify_session_token(self, token: str) -> SessionClaims:
        parts = token.split(".")
        if len(parts) != 2:
            raise UnauthorizedError("Malformed session token.", error_code="MALFORMED_TOKEN")
        payload_b64, sig_b64 = parts
        expected_sig = hmac.new(self._hmac_key, payload_b64.encode("ascii"), hashlib.sha256).digest()
        try:
            provided_sig = _b64url_decode(sig_b64)
        except Exception as exc:
            raise UnauthorizedError("Invalid token encoding.", error_code="MALFORMED_TOKEN") from exc

        if not hmac.compare_digest(expected_sig, provided_sig):
            raise UnauthorizedError("Invalid token signature.", error_code="INVALID_TOKEN")

        try:
            payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        except Exception as exc:
            raise UnauthorizedError("Corrupt token payload.", error_code="MALFORMED_TOKEN") from exc

        jti = str(payload.get("jti", ""))
        exp = float(payload.get("exp", 0))
        client_name = str(payload.get("client_name", "unknown"))
        if jti in self._revoked_jtis:
            raise UnauthorizedError("Session token revoked.", error_code="TOKEN_REVOKED")
        if exp <= time.time():
            raise UnauthorizedError("Session token expired.", error_code="TOKEN_EXPIRED")

        return SessionClaims(jti=jti, client_name=client_name, exp=exp)

    def refresh_session(self, token: str) -> tuple[str, SessionClaims]:
        claims = self.verify_session_token(token)
        self._revoked_jtis.add(claims.jti)
        self._active_sessions.pop(claims.jti, None)
        return self._mint_session_token(claims.client_name)

    def revoke_session(self, token: str) -> None:
        claims = self.verify_session_token(token)
        self._revoked_jtis.add(claims.jti)
        self._active_sessions.pop(claims.jti, None)

    def active_session_count(self) -> int:
        self._prune_sessions(time.time())
        return len(self._active_sessions)

    def _prune_sessions(self, now: float) -> None:
        self._active_sessions = {k: v for k, v in self._active_sessions.items() if v > now}

    @staticmethod
    def format_exp(exp: float) -> str:
        return datetime.fromtimestamp(exp, tz=timezone.utc).isoformat()

    @staticmethod
    def format_ttl(exp: float) -> int:
        return max(0, int(exp - time.time()))


class OriginValidationMiddleware(BaseHTTPMiddleware):
    """Rejects requests carrying an untrusted browser Origin header."""

    def __init__(self, app, allowed_origins: list[str]) -> None:
        super().__init__(app)
        self.allowed_origins = set(allowed_origins)

    def _is_allowed(self, origin: str) -> bool:
        normalized = origin.strip().rstrip("/")
        if normalized in self.allowed_origins:
            return True
        # Allow Vercel deployments for this project
        if (
            normalized.startswith("https://aivideoeditor-")
            or normalized.startswith("https://hyder-ai-agent")
        ) and normalized.endswith(".vercel.app"):
            return True
        return False

    async def dispatch(self, request: Request, call_next):
        origin = request.headers.get("origin")
        if origin and not self._is_allowed(origin):
            return JSONResponse(
                status_code=403,
                content={
                    "error_code": "ORIGIN_FORBIDDEN",
                    "message": f"Origin '{origin}' is not in the local worker allowlist.",
                    "recoverable": False,
                },
            )
        response = await call_next(request)
        if origin and self._is_allowed(origin):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
            response.headers["Access-Control-Allow-Credentials"] = "false"
            response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type, X-Bootstrap-Secret"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
            if request.headers.get("access-control-request-private-network", "").lower() == "true":
                response.headers["Access-Control-Allow-Private-Network"] = "true"
        return response


def extract_bearer_token(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise UnauthorizedError("Missing Bearer session token.", error_code="MISSING_BEARER_TOKEN")
    token = authorization[len("Bearer ") :].strip()
    if not token:
        raise UnauthorizedError("Empty Bearer session token.", error_code="MISSING_BEARER_TOKEN")
    return token
