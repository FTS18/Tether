import pytest
from pydantic import ValidationError

from app.domain.protocol import CLIENT_MESSAGE_ADAPTER


def test_parses_valid_join_and_input_messages() -> None:
    join = CLIENT_MESSAGE_ADAPTER.validate_python(
        {
            "type": "join",
            "clientId": "phone-1234",
            "label": "Test Phone",
            "preferredSlot": 2,
        }
    )
    assert join.type == "join"
    assert join.preferred_slot == 2

    inp = CLIENT_MESSAGE_ADAPTER.validate_python(
        {
            "type": "input",
            "seq": 10,
            "state": {
                "buttons": ["south", "rb"],
                "left_stick": {"x": 0.75, "y": -0.5},
                "right_stick": {"x": 0.0, "y": 0.0},
                "lt": 0.25,
                "rt": 1.0,
            },
        }
    )
    assert inp.type == "input"
    assert inp.state.rt == 1.0


def test_rejects_out_of_range_stick_and_trigger() -> None:
    with pytest.raises(ValidationError):
        CLIENT_MESSAGE_ADAPTER.validate_python(
            {
                "type": "input",
                "seq": 1,
                "state": {"left_stick": {"x": 1.5, "y": 0.0}},
            }
        )

    with pytest.raises(ValidationError):
        CLIENT_MESSAGE_ADAPTER.validate_python(
            {
                "type": "input",
                "seq": 1,
                "state": {"rt": -0.1},
            }
        )
