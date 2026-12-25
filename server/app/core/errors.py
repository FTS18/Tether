class TetherError(Exception):
    code: str = "internal_error"
    status_code: int = 500

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class SlotUnavailableError(TetherError):
    code = "slot_unavailable"
    status_code = 409


class InvalidSlotError(TetherError):
    code = "invalid_slot"
    status_code = 400


class ProfileNotFoundError(TetherError):
    code = "profile_not_found"
    status_code = 404


class DriverUnavailableError(TetherError):
    code = "driver_unavailable"
    status_code = 503
