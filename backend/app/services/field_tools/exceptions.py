"""Domain exceptions for C3 Field Operations & Tools."""


class FieldToolsError(Exception):
    """Base error mapped by the Field Tools API router to standard error envelopes."""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class UnauthorizedError(FieldToolsError):
    def __init__(self, message: str = "Authentication required", code: str = "UNAUTHORIZED") -> None:
        super().__init__(code=code, message=message, status_code=401)


class ForbiddenError(FieldToolsError):
    def __init__(self, message: str = "Access denied", code: str = "FORBIDDEN") -> None:
        super().__init__(code=code, message=message, status_code=403)


class NotFoundError(FieldToolsError):
    def __init__(self, message: str = "Resource not found", code: str = "NOT_FOUND") -> None:
        super().__init__(code=code, message=message, status_code=404)


class ConflictError(FieldToolsError):
    def __init__(self, message: str = "Operation conflicts with current state", code: str = "CONFLICT") -> None:
        super().__init__(code=code, message=message, status_code=409)


class DomainValidationError(FieldToolsError):
    def __init__(self, message: str = "Invalid operational input", code: str = "VALIDATION_ERROR") -> None:
        super().__init__(code=code, message=message, status_code=422)


class FeatureDisabledError(FieldToolsError):
    def __init__(
        self,
        message: str = "Feature is not enabled pending business/team approval",
        code: str = "FEATURE_NOT_ENABLED",
    ) -> None:
        super().__init__(code=code, message=message, status_code=501)
