pub mod ds4_ex;
pub mod kbm;
pub mod noop;
pub mod vigem;

use std::sync::Arc;

use crate::config::DriverMode;
use crate::domain::{ControllerType, DriverKind, DriverStatus, InputSnapshot};

pub type RumbleCallback = Arc<dyn Fn(f32, f32) + Send + Sync + 'static>;

pub trait VirtualGamepad: Send {
    fn driver_kind(&self) -> DriverKind;
    fn apply_state(&mut self, state: &InputSnapshot);
    fn reset(&mut self);
    fn set_rumble_listener(&mut self, _cb: Option<RumbleCallback>) {}
}

pub struct GamepadDriverFactory {
    status: DriverStatus,
    vigem_client: Option<Arc<vigem_client::Client>>,
}

impl GamepadDriverFactory {
    pub fn new(mode: DriverMode) -> Self {
        if mode == DriverMode::Noop {
            return Self {
                status: DriverStatus {
                    kind: DriverKind::Noop,
                    available: true,
                    reason: "Noop driver requested by configuration.".to_string(),
                },
                vigem_client: None,
            };
        }

        match vigem_client::Client::connect() {
            Ok(client) => Self {
                status: DriverStatus {
                    kind: DriverKind::Vigem,
                    available: true,
                    reason: "ViGEmBus driver connected.".to_string(),
                },
                vigem_client: Some(Arc::new(client)),
            },
            Err(err) => {
                let reason = format!(
                    "ViGEmBus unavailable ({err:?}). Install ViGEmBus for virtual Xbox/DS4 pads."
                );
                Self {
                    status: DriverStatus {
                        kind: DriverKind::Noop,
                        available: false,
                        reason,
                    },
                    vigem_client: None,
                }
            }
        }
    }

    pub fn status(&self) -> DriverStatus {
        self.status.clone()
    }

    pub fn create(&self, controller_type: ControllerType) -> Box<dyn VirtualGamepad> {
        if controller_type == ControllerType::Kbm {
            return Box::new(kbm::KbmDriver::new());
        }
        if let Some(client) = &self.vigem_client {
            match vigem::create_vigem_pad(Arc::clone(client), controller_type) {
                Ok(pad) => return pad,
                Err(err) => {
                    tracing::warn!("Failed creating ViGEm {:?} pad: {}", controller_type, err);
                }
            }
        }
        Box::new(noop::NoopGamepad)
    }
}
