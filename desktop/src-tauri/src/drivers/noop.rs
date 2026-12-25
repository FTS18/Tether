use crate::domain::{DriverKind, InputSnapshot};
use crate::drivers::VirtualGamepad;

pub struct NoopGamepad;

impl VirtualGamepad for NoopGamepad {
    fn driver_kind(&self) -> DriverKind {
        DriverKind::Noop
    }

    fn apply_state(&mut self, _state: &InputSnapshot) {}

    fn reset(&mut self) {}
}
