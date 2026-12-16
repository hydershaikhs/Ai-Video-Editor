from __future__ import annotations

from typing import Any
from fastapi import Request
from fastapi.responses import JSONResponse


class WorkerError(Exception):
    def __init__(
        self,
        error_code: str,
        message: str,
        status_code: int = 400,
        recoverable: bool = True,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.message = message
        self.status_code = status_code
        self.recoverable = recoverable
        self.details = details or {}


class UnauthorizedError(WorkerError):
    def __init__(self, message: str = "Authentication required", error_code: str = "UNAUTHORIZED"):
        super().__init__(error_code=error_code, message=message, status_code=401, recoverable=True)


class ForbiddenError(WorkerError):
    def __init__(self, message: str = "Forbidden", error_code: str = "FORBIDDEN"):
        super().__init__(error_code=error_code, message=message, status_code=403, recoverable=False)


class NotFoundError(WorkerError):
    def __init__(self, message: str = "Resource not found", error_code: str = "NOT_FOUND"):
        super().__init__(error_code=error_code, message=message, status_code=404, recoverable=False)


class ProviderNotConfiguredError(WorkerError):
    def __init__(self, message: str):
        super().__init__(
            error_code="PROVIDER_NOT_CONFIGURED",
            message=message,
            status_code=503,
            recoverable=True,
        )


async def worker_error_handler(_request: Request, exc: WorkerError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error_code": exc.error_code,
            "message": exc.message,
            "recoverable": exc.recoverable,
            "details": exc.details,
        },
    )
