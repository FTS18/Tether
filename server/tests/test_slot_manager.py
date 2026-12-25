import time

import pytest

from app.core.errors import InvalidSlotError, SlotUnavailableError
from app.domain.models import ButtonName, InputSnapshot
from app.drivers.factory import GamepadDriverFactory
from app.drivers.noop_driver import NoopGamepadDriver
from app.services.slot_manager import SlotManager


def _make_manager(timeout: float = 5.0) -> SlotManager:
    factory = GamepadDriverFactory("noop")
    return SlotManager(factory, max_players=4, heartbeat_timeout_seconds=timeout)


def test_claim_assigns_lowest_slot_and_reconnect_is_idempotent() -> None:
    manager = _make_manager()
    first = manager.claim_slot("client-a", "Pixel", "xbox-standard", "xbox360")
    second = manager.claim_slot("client-b", "iPhone", "ds4-standard", "ds4")
    reconnect = manager.claim_slot("client-a", "Pixel Renamed", "xbox-standard", "xbox360")

    assert first.slot == 1
    assert second.slot == 2
    assert reconnect.slot == 1
    assert reconnect.client_label == "Pixel Renamed"


def test_preferred_slot_collision_and_bounds() -> None:
    manager = _make_manager()
    manager.claim_slot("client-a", "A", "xbox-standard", "xbox360", preferred_slot=2)

    with pytest.raises(SlotUnavailableError):
        manager.claim_slot("client-b", "B", "xbox-standard", "xbox360", preferred_slot=2)

    with pytest.raises(InvalidSlotError):
        manager.claim_slot("client-c", "C", "xbox-standard", "xbox360", preferred_slot=5)


def test_apply_input_drops_stale_sequence() -> None:
    manager = _make_manager()
    slot = manager.claim_slot("client-a", "A", "xbox-standard", "xbox360")
    assert manager.apply_input(
        slot.slot,
        "client-a",
        2,
        InputSnapshot(buttons=[ButtonName.SOUTH], lt=0.5),
    )
    assert not manager.apply_input(
        slot.slot,
        "client-a",
        1,
        InputSnapshot(buttons=[ButtonName.NORTH]),
    )
    snap = manager.snapshots()[0]
    assert snap.active_buttons == [ButtonName.SOUTH]


def test_swap_and_auto_sync_respect_follow_auto() -> None:
    manager = _make_manager()
    manager.claim_slot("client-a", "A", "xbox-standard", "xbox360", follow_auto=True)
    manager.claim_slot("client-b", "B", "ds4-standard", "ds4", follow_auto=False)

    changed = manager.sync_auto_profile("racing-pedals", "xbox360")
    assert changed is True
    assert manager.snapshots()[0].profile_id == "racing-pedals"
    assert manager.snapshots()[1].profile_id == "ds4-standard"

    swapped = manager.swap_slots(1, 2)
    assert swapped[0].client_id == "client-b"
    assert swapped[1].client_id == "client-a"


def test_sweep_expired_releases_and_closes_driver() -> None:
    manager = _make_manager(timeout=0.05)
    manager.claim_slot("client-a", "A", "xbox-standard", "xbox360")
    driver = manager._seats[1].gamepad
    assert isinstance(driver, NoopGamepadDriver)

    time.sleep(0.08)
    expired = manager.sweep_expired()
    assert expired == [1]
    assert driver.closed is True
    assert manager.snapshots()[0].status == "empty"
