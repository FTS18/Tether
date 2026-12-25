from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from app.domain.models import ControllerType, InputSnapshot


class JoinMessage(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    type: Literal["join"]
    client_id: str = Field(alias="clientId", min_length=4, max_length=64)
    label: str = Field(default="Phone Controller", min_length=1, max_length=40)
    preferred_slot: int | None = Field(alias="preferredSlot", default=None, ge=1, le=4)
    controller_type: ControllerType | None = Field(alias="controllerType", default=None)
    profile_id: str | None = Field(alias="profileId", default=None)
    pin: str | None = Field(default=None, max_length=12)


class InputMessage(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    type: Literal["input"]
    seq: int = Field(ge=0)
    state: InputSnapshot


class PingMessage(BaseModel):
    type: Literal["ping"]
    ts: float


class SetPreferencesMessage(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    type: Literal["set_preferences"]
    controller_type: ControllerType | None = Field(alias="controllerType", default=None)
    profile_id: str | None = Field(alias="profileId", default=None)
    follow_auto: bool | None = Field(alias="followAuto", default=None)


ClientMessage = Annotated[
    JoinMessage | InputMessage | PingMessage | SetPreferencesMessage,
    Field(discriminator="type"),
]

CLIENT_MESSAGE_ADAPTER: TypeAdapter[ClientMessage] = TypeAdapter(ClientMessage)
