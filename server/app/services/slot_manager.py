import threading
import time
from collections.abc import Callable

from app.core.errors import InvalidSlotError, SlotUnavailableError
from app.domain.models import ControllerType, InputSnapshot, SlotSnapshot
from app.drivers.base import VirtualGamepad
from app.drivers.factory import GamepadDriverFactory
from app.services.slot_seat import Seat

SeatRumbleHandler = Callable[[str, float, float], None]


class SlotManager:
    def __init__(
        self,
        driver_factory: GamepadDriverFactory,
        max_players: int,
        heartbeat_timeout_seconds: float,
    ) -> None:
        self._lock = threading.RLock()
        self._factory = driver_factory
        self._max_players = max_players
        self._heartbeat_timeout = heartbeat_timeout_seconds
        self._rumble_handler: SeatRumbleHandler | None = None
        self._seats: dict[int, Seat] = {
            slot: Seat(slot=slot) for slot in range(1, max_players + 1)
        }

    def set_rumble_handler(self, handler: SeatRumbleHandler | None) -> None:
        with self._lock:
            self._rumble_handler = handler

    def _attach_rumble(self, seat: Seat, pad: VirtualGamepad) -> None:
        def _forward(large: float, small: float) -> None:
            handler = self._rumble_handler
            cid = seat.client_id
            if handler is None or cid is None:
                return
            handler(cid, large, small)

        pad.set_rumble_listener(_forward)

    def _validate_slot(self, slot: int) -> Seat:
        seat = self._seats.get(slot)
        if seat is None:
            raise InvalidSlotError(f"Slot {slot} is outside 1..{self._max_players}.")
        return seat

    def snapshots(self) -> list[SlotSnapshot]:
        with self._lock:
            return [self._seats[idx].to_snapshot() for idx in sorted(self._seats)]

    def claim_slot(
        self,
        client_id: str,
        label: str,
        default_profile_id: str,
        default_controller_type: ControllerType,
        preferred_slot: int | None = None,
        follow_auto: bool = True,
    ) -> SlotSnapshot:
        now = time.monotonic()
        with self._lock:
            for existing in self._seats.values():
                if existing.client_id == client_id:
                    existing.status = "connected"
                    existing.client_label = label
                    existing.last_seen_at = now
                    existing.last_seq = -1
                    if existing.gamepad is None:
                        existing.gamepad = self._factory.create(existing.controller_type)
                        self._attach_rumble(existing, existing.gamepad)
                    return existing.to_snapshot()

            target: Seat | None = None
            if preferred_slot is not None:
                candidate = self._validate_slot(preferred_slot)
                if candidate.status != "empty":
                    raise SlotUnavailableError(f"Slot {preferred_slot} is already occupied.")
                target = candidate
            else:
                target = next(
                    (
                        self._seats[n]
                        for n in sorted(self._seats)
                        if self._seats[n].status == "empty"
                    ),
                    None,
                )

            if target is None:
                raise SlotUnavailableError("All controller slots are occupied.")

            target.status = "connected"
            target.client_id = client_id
            target.client_label = label
            target.profile_id = default_profile_id
            target.controller_type = default_controller_type
            target.follow_auto = follow_auto
            target.gamepad = self._factory.create(default_controller_type)
            self._attach_rumble(target, target.gamepad)
            target.active_buttons = []
            target.last_seen_at = now
            target.last_input_at = now
            target.last_seq = -1
            return target.to_snapshot()

    def apply_input(self, slot: int, client_id: str, seq: int, state: InputSnapshot) -> bool:
        with self._lock:
            seat = self._validate_slot(slot)
            if seat.client_id != client_id or seat.gamepad is None or seq <= seat.last_seq:
                return False

            seat.last_seq = seq
            now = time.monotonic()
            seat.last_seen_at = now
            seat.last_input_at = now
            seat.active_buttons = list(state.buttons)
            seat.gamepad.apply_state(state)
            return True

    def touch(self, slot: int, client_id: str) -> None:
        with self._lock:
            seat = self._validate_slot(slot)
            if seat.client_id == client_id:
                seat.last_seen_at = time.monotonic()

    def mark_disconnected(self, slot: int, client_id: str) -> SlotSnapshot | None:
        with self._lock:
            seat = self._validate_slot(slot)
            if seat.client_id != client_id:
                return None
            if seat.gamepad is not None:
                seat.gamepad.reset()
            seat.active_buttons = []
            seat.status = "reconnecting"
            seat.last_seen_at = time.monotonic()
            return seat.to_snapshot()

    def configure_slot(
        self,
        slot: int,
        profile_id: str | None = None,
        controller_type: ControllerType | None = None,
        follow_auto: bool | None = None,
        color: str | None = None,
    ) -> SlotSnapshot:
        with self._lock:
            seat = self._validate_slot(slot)
            if profile_id is not None:
                seat.profile_id = profile_id
            if follow_auto is not None:
                seat.follow_auto = follow_auto
            if color is not None and color.strip():
                seat.color = color.strip()[:16]
            if controller_type is not None and controller_type != seat.controller_type:
                seat.controller_type = controller_type
                if seat.gamepad is not None:
                    seat.gamepad.close()
                    seat.gamepad = self._factory.create(controller_type)
                    self._attach_rumble(seat, seat.gamepad)
                    seat.active_buttons = []
            return seat.to_snapshot()

    def set_reserve_p1(self, enabled: bool) -> list[SlotSnapshot]:
        with self._lock:
            first = self._seats[1]
            if enabled:
                if first.reserved:
                    return self.snapshots()
                if first.status != "empty" and not first.reserved:
                    # Try moving an active player on slot 1 to the first empty seat.
                    empty = next(
                        (
                            self._seats[n]
                            for n in sorted(self._seats)
                            if n > 1 and self._seats[n].status == "empty"
                        ),
                        None,
                    )
                    if empty is None:
                        raise SlotUnavailableError("No free slot available to move Player 1.")
                    first.swap_with(empty)
                first.status = "connected"
                first.reserved = True
                first.follow_auto = False
                first.client_id = "__reserved_p1__"
                first.client_label = "Reserved (Keyboard P1)"
                first.controller_type = "xbox360"
                first.profile_id = "xbox-standard"
                first.gamepad = self._factory.create("xbox360")
                first.last_seen_at = None
                first.last_input_at = None
            elif first.reserved:
                first.clear()
            return self.snapshots()

    def sync_auto_profile(self, profile_id: str, controller_type: ControllerType) -> bool:
        changed = False
        with self._lock:
            for seat in self._seats.values():
                if seat.status == "empty" or seat.reserved or not seat.follow_auto:
                    continue
                if seat.profile_id != profile_id or seat.controller_type != controller_type:
                    seat.profile_id = profile_id
                    if seat.controller_type != controller_type:
                        seat.controller_type = controller_type
                        if seat.gamepad is not None:
                            seat.gamepad.close()
                            seat.gamepad = self._factory.create(controller_type)
                            self._attach_rumble(seat, seat.gamepad)
                            seat.active_buttons = []
                    changed = True
        return changed

    def swap_slots(self, slot_a: int, slot_b: int) -> list[SlotSnapshot]:
        with self._lock:
            first = self._validate_slot(slot_a)
            second = self._validate_slot(slot_b)
            if slot_a != slot_b:
                first.swap_with(second)
            return self.snapshots()

    def release_slot(self, slot: int) -> SlotSnapshot:
        with self._lock:
            seat = self._validate_slot(slot)
            seat.clear()
            return seat.to_snapshot()

    def get_slot_for_client(self, client_id: str) -> int | None:
        with self._lock:
            for slot_num, seat in self._seats.items():
                if seat.client_id == client_id:
                    return slot_num
            return None

    def sweep_expired(self) -> list[int]:
        now = time.monotonic()
        expired: list[int] = []
        with self._lock:
            for slot_num, seat in self._seats.items():
                if seat.status == "empty" or seat.reserved or seat.last_seen_at is None:
                    continue
                if now - seat.last_seen_at > self._heartbeat_timeout:
                    seat.clear()
                    expired.append(slot_num)
        return expired

    def shutdown(self) -> None:
        with self._lock:
            for seat in self._seats.values():
                seat.clear()
