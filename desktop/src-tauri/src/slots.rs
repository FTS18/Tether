use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use crate::domain::{
    default_slot_color, ButtonName, ControllerType, DriverKind, InputSnapshot, SlotSnapshot,
    SlotStatus,
};
use crate::drivers::{GamepadDriverFactory, RumbleCallback, VirtualGamepad};

pub type SeatRumbleHandler = Arc<dyn Fn(&str, f32, f32) + Send + Sync + 'static>;

struct Seat {
    slot: u8,
    status: SlotStatus,
    controller_type: ControllerType,
    profile_id: String,
    color: String,
    reserved: bool,
    follow_auto: bool,
    client_id: Option<String>,
    conn_id: Option<String>,
    client_label: Option<String>,
    gamepad: Option<Box<dyn VirtualGamepad>>,
    active_buttons: Vec<ButtonName>,
    last_input_at: Option<f64>,
    last_seen_at: Option<Instant>,
    last_seq: i64,
}

impl Seat {
    fn new(slot: u8) -> Self {
        Self {
            slot,
            status: SlotStatus::Empty,
            controller_type: ControllerType::Xbox360,
            profile_id: "xbox-standard".to_string(),
            color: default_slot_color(slot),
            reserved: false,
            follow_auto: true,
            client_id: None,
            conn_id: None,
            client_label: None,
            gamepad: None,
            active_buttons: Vec::new(),
            last_input_at: None,
            last_seen_at: None,
            last_seq: -1,
        }
    }

    fn clear(&mut self) {
        self.gamepad = None;
        self.active_buttons.clear();
        self.status = SlotStatus::Empty;
        self.reserved = false;
        self.client_id = None;
        self.conn_id = None;
        self.client_label = None;
        self.last_input_at = None;
        self.last_seen_at = None;
        self.last_seq = -1;
    }

    fn swap_fields(&mut self, other: &mut Self) {
        if let Some(pad) = &mut self.gamepad {
            pad.reset();
        }
        if let Some(pad) = &mut other.gamepad {
            pad.reset();
        }
        std::mem::swap(&mut self.status, &mut other.status);
        std::mem::swap(&mut self.controller_type, &mut other.controller_type);
        std::mem::swap(&mut self.profile_id, &mut other.profile_id);
        std::mem::swap(&mut self.color, &mut other.color);
        std::mem::swap(&mut self.reserved, &mut other.reserved);
        std::mem::swap(&mut self.follow_auto, &mut other.follow_auto);
        std::mem::swap(&mut self.client_id, &mut other.client_id);
        std::mem::swap(&mut self.conn_id, &mut other.conn_id);
        std::mem::swap(&mut self.client_label, &mut other.client_label);
        std::mem::swap(&mut self.gamepad, &mut other.gamepad);
        std::mem::swap(&mut self.active_buttons, &mut other.active_buttons);
        std::mem::swap(&mut self.last_input_at, &mut other.last_input_at);
        std::mem::swap(&mut self.last_seen_at, &mut other.last_seen_at);
        std::mem::swap(&mut self.last_seq, &mut other.last_seq);
    }

    fn snapshot(&self) -> SlotSnapshot {
        SlotSnapshot {
            slot: self.slot,
            status: self.status,
            controller_type: self.controller_type,
            profile_id: self.profile_id.clone(),
            color: self.color.clone(),
            reserved: self.reserved,
            client_id: self.client_id.clone(),
            client_label: self.client_label.clone(),
            driver_kind: self
                .gamepad
                .as_ref()
                .map(|p| p.driver_kind())
                .unwrap_or(DriverKind::Noop),
            active_buttons: self.active_buttons.clone(),
            last_input_at: self.last_input_at,
        }
    }
}

pub struct SlotManager {
    factory: Arc<GamepadDriverFactory>,
    max_players: u8,
    heartbeat_timeout_secs: f64,
    // Per-seat mutexes ensure a slow HID write on one controller never stalls the other 3 players.
    seats: BTreeMap<u8, Arc<Mutex<Seat>>>,
    rumble_handler: Mutex<Option<SeatRumbleHandler>>,
    started: Instant,
}

impl SlotManager {
    pub fn new(
        factory: Arc<GamepadDriverFactory>,
        max_players: usize,
        heartbeat_timeout_secs: f64,
    ) -> Self {
        let count = max_players.clamp(1, 4) as u8;
        let mut seats = BTreeMap::new();
        for n in 1..=count {
            seats.insert(n, Arc::new(Mutex::new(Seat::new(n))));
        }
        Self {
            factory,
            max_players: count,
            heartbeat_timeout_secs,
            seats,
            rumble_handler: Mutex::new(None),
            started: Instant::now(),
        }
    }

    pub fn set_rumble_handler(&self, handler: Option<SeatRumbleHandler>) {
        if let Ok(mut guard) = self.rumble_handler.lock() {
            *guard = handler;
        }
    }

    fn attach_rumble(&self, pad: &mut dyn VirtualGamepad, client_id: String) {
        let handler = self.rumble_handler.lock().ok().and_then(|g| g.clone());
        if let Some(cb) = handler {
            let wrapped: RumbleCallback = Arc::new(move |large, small| cb(&client_id, large, small));
            pad.set_rumble_listener(Some(wrapped));
        }
    }

    fn now_secs(&self) -> f64 {
        self.started.elapsed().as_secs_f64()
    }

    fn seat_arc(&self, slot: u8) -> Result<Arc<Mutex<Seat>>, String> {
        self.seats
            .get(&slot)
            .cloned()
            .ok_or_else(|| format!("Slot {slot} is outside 1..{}", self.max_players))
    }

    fn lock_ordered_pair(&self, slot_a: u8, slot_b: u8) -> Result<(Arc<Mutex<Seat>>, Arc<Mutex<Seat>>), String> {
        let a = self.seat_arc(slot_a)?;
        let b = self.seat_arc(slot_b)?;
        Ok((a, b))
    }

    pub fn snapshots(&self) -> Vec<SlotSnapshot> {
        self.seats
            .values()
            .filter_map(|arc| arc.lock().ok().map(|s| s.snapshot()))
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn claim_slot(
        &self,
        client_id: &str,
        label: &str,
        default_profile_id: &str,
        default_controller_type: ControllerType,
        preferred_slot: Option<u8>,
        follow_auto: bool,
    ) -> Result<SlotSnapshot, String> {
        self.claim_slot_with_conn(
            client_id,
            None,
            label,
            default_profile_id,
            default_controller_type,
            preferred_slot,
            follow_auto,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn claim_slot_with_conn(
        &self,
        client_id: &str,
        conn_id: Option<&str>,
        label: &str,
        default_profile_id: &str,
        default_controller_type: ControllerType,
        preferred_slot: Option<u8>,
        follow_auto: bool,
    ) -> Result<SlotSnapshot, String> {
        let now = Instant::now();
        let now_s = self.now_secs();

        // First reconnect existing client in place without replugging its ViGEm pad unnecessarily.
        for arc in self.seats.values() {
            let Ok(mut seat) = arc.lock() else { continue };
            if seat.client_id.as_deref() == Some(client_id) {
                seat.status = SlotStatus::Connected;
                seat.conn_id = conn_id.map(str::to_string);
                seat.client_label = Some(label.to_string());
                seat.last_seen_at = Some(now);
                seat.last_seq = -1;
                if seat.gamepad.is_none() {
                    let mut pad = self.factory.create(seat.controller_type);
                    self.attach_rumble(pad.as_mut(), client_id.to_string());
                    seat.gamepad = Some(pad);
                }
                return Ok(seat.snapshot());
            }
        }

        let target_arc = if let Some(pref) = preferred_slot {
            self.seat_arc(pref)?
        } else {
            self.seats
                .values()
                .find(|arc| {
                    arc.lock()
                        .map(|s| s.status == SlotStatus::Empty)
                        .unwrap_or(false)
                })
                .cloned()
                .ok_or_else(|| "All controller slots are occupied.".to_string())?
        };

        let mut seat = target_arc
            .lock()
            .map_err(|_| "Slot lock poisoned".to_string())?;
        if seat.status != SlotStatus::Empty {
            return Err(format!("Slot {} is already occupied.", seat.slot));
        }

        let mut pad = self.factory.create(default_controller_type);
        self.attach_rumble(pad.as_mut(), client_id.to_string());

        seat.status = SlotStatus::Connected;
        seat.client_id = Some(client_id.to_string());
        seat.conn_id = conn_id.map(str::to_string);
        seat.client_label = Some(label.to_string());
        seat.profile_id = default_profile_id.to_string();
        seat.controller_type = default_controller_type;
        seat.follow_auto = follow_auto;
        seat.gamepad = Some(pad);
        seat.active_buttons.clear();
        seat.last_seen_at = Some(now);
        seat.last_input_at = Some(now_s);
        seat.last_seq = -1;
        Ok(seat.snapshot())
    }

    pub fn apply_input(&self, slot: u8, client_id: &str, seq: i64, state: &InputSnapshot) -> bool {
        let Some(arc) = self.seats.get(&slot) else {
            return false;
        };
        let Ok(mut seat) = arc.lock() else {
            return false;
        };
        if seat.client_id.as_deref() != Some(client_id) || seq <= seat.last_seq {
            return false;
        }
        if seat.gamepad.is_none() {
            return false;
        }
        seat.last_seq = seq;
        seat.last_seen_at = Some(Instant::now());
        seat.last_input_at = Some(self.now_secs());
        seat.active_buttons = state.buttons.clone();
        if let Some(pad) = seat.gamepad.as_mut() {
            pad.apply_state(state);
        }
        true
    }

    pub fn touch(&self, slot: u8, client_id: &str) {
        if let Some(arc) = self.seats.get(&slot) {
            if let Ok(mut seat) = arc.lock() {
                if seat.client_id.as_deref() == Some(client_id) {
                    seat.last_seen_at = Some(Instant::now());
                }
            }
        }
    }

    /// Ignores stale WebSocket closes when a newer connection already owns the client's slot.
    pub fn mark_disconnected_if_conn(
        &self,
        slot: u8,
        client_id: &str,
        conn_id: Option<&str>,
    ) -> bool {
        let Some(arc) = self.seats.get(&slot) else {
            return false;
        };
        let Ok(mut seat) = arc.lock() else {
            return false;
        };
        if seat.client_id.as_deref() != Some(client_id) {
            return false;
        }
        if let (Some(incoming), Some(current)) = (conn_id, seat.conn_id.as_deref()) {
            if incoming != current {
                return false;
            }
        }
        if let Some(pad) = &mut seat.gamepad {
            pad.reset();
        }
        seat.active_buttons.clear();
        seat.status = SlotStatus::Reconnecting;
        seat.last_seen_at = Some(Instant::now());
        true
    }

    pub fn mark_disconnected(&self, slot: u8, client_id: &str) {
        let _ = self.mark_disconnected_if_conn(slot, client_id, None);
    }

    pub fn configure_slot(
        &self,
        slot: u8,
        profile_id: Option<&str>,
        controller_type: Option<ControllerType>,
        follow_auto: Option<bool>,
        color: Option<&str>,
    ) -> Result<SlotSnapshot, String> {
        let arc = self.seat_arc(slot)?;
        let mut seat = arc.lock().map_err(|_| "Slot lock poisoned".to_string())?;
        if let Some(pid) = profile_id {
            seat.profile_id = pid.to_string();
        }
        if let Some(fa) = follow_auto {
            seat.follow_auto = fa;
        }
        if let Some(col) = color {
            let trimmed = col.trim();
            if !trimmed.is_empty() {
                seat.color = trimmed.chars().take(16).collect();
            }
        }
        if let Some(ctype) = controller_type {
            if ctype != seat.controller_type {
                seat.controller_type = ctype;
                if seat.gamepad.is_some() {
                    let mut pad = self.factory.create(ctype);
                    if let Some(cid) = seat.client_id.clone() {
                        self.attach_rumble(pad.as_mut(), cid);
                    }
                    seat.gamepad = Some(pad);
                    seat.active_buttons.clear();
                }
            }
        }
        Ok(seat.snapshot())
    }

    /// Returns updated snapshots plus an optional `(slot_a, slot_b)` swap pair so the
    /// keyboard splitter can follow any seat moved out of P1.
    pub fn set_reserve_p1(&self, enabled: bool) -> Result<(Vec<SlotSnapshot>, Option<(u8, u8)>), String> {
        let first_arc = self.seat_arc(1)?;
        let (first_reserved, first_empty) = {
            let s = first_arc.lock().map_err(|_| "Slot lock poisoned".to_string())?;
            (s.reserved, s.status == SlotStatus::Empty)
        };

        let mut moved_pair = None;
        if enabled {
            if first_reserved {
                return Ok((self.snapshots(), None));
            }
            if !first_empty {
                let free_num = self
                    .seats
                    .iter()
                    .find(|(n, arc)| {
                        **n > 1
                            && arc
                                .lock()
                                .map(|s| s.status == SlotStatus::Empty)
                                .unwrap_or(false)
                    })
                    .map(|(n, _)| *n)
                    .ok_or_else(|| "No free slot available to move Player 1.".to_string())?;
                self.swap_slots(1, free_num)?;
                moved_pair = Some((1, free_num));
            }
            let mut first = first_arc.lock().map_err(|_| "Slot lock poisoned".to_string())?;
            first.status = SlotStatus::Connected;
            first.reserved = true;
            first.follow_auto = false;
            first.client_id = Some("__reserved_p1__".to_string());
            first.conn_id = None;
            first.client_label = Some("Reserved (Keyboard P1)".to_string());
            first.controller_type = ControllerType::Xbox360;
            first.profile_id = "xbox-standard".to_string();
            first.gamepad = Some(self.factory.create(ControllerType::Xbox360));
            first.last_seen_at = None;
            first.last_input_at = None;
        } else if first_reserved {
            let mut first = first_arc.lock().map_err(|_| "Slot lock poisoned".to_string())?;
            first.clear();
        }
        Ok((self.snapshots(), moved_pair))
    }

    pub fn sync_auto_profile(&self, profile_id: &str, controller_type: ControllerType) -> bool {
        let mut changed = false;
        for arc in self.seats.values() {
            let Ok(mut seat) = arc.lock() else { continue };
            if seat.status == SlotStatus::Empty || seat.reserved || !seat.follow_auto {
                continue;
            }
            if seat.profile_id != profile_id || seat.controller_type != controller_type {
                seat.profile_id = profile_id.to_string();
                if seat.controller_type != controller_type {
                    seat.controller_type = controller_type;
                    if seat.gamepad.is_some() {
                        let mut pad = self.factory.create(controller_type);
                        if let Some(cid) = seat.client_id.clone() {
                            self.attach_rumble(pad.as_mut(), cid);
                        }
                        seat.gamepad = Some(pad);
                        seat.active_buttons.clear();
                    }
                }
                changed = true;
            }
        }
        changed
    }

    pub fn swap_slots(&self, slot_a: u8, slot_b: u8) -> Result<Vec<SlotSnapshot>, String> {
        let (arc_a, arc_b) = self.lock_ordered_pair(slot_a, slot_b)?;
        if slot_a != slot_b {
            // Lock in ascending slot order to prevent deadlock under concurrent swaps.
            let (first, second) = if slot_a < slot_b {
                (arc_a, arc_b)
            } else {
                (arc_b, arc_a)
            };
            let mut a = first.lock().map_err(|_| "Slot lock poisoned".to_string())?;
            let mut b = second.lock().map_err(|_| "Slot lock poisoned".to_string())?;
            a.swap_fields(&mut b);
        }
        Ok(self.snapshots())
    }

    pub fn release_slot(&self, slot: u8) -> Result<SlotSnapshot, String> {
        let arc = self.seat_arc(slot)?;
        let mut seat = arc.lock().map_err(|_| "Slot lock poisoned".to_string())?;
        seat.clear();
        Ok(seat.snapshot())
    }

    pub fn get_slot_for_client(&self, client_id: &str) -> Option<u8> {
        for (slot, arc) in &self.seats {
            if let Ok(seat) = arc.lock() {
                if seat.client_id.as_deref() == Some(client_id) {
                    return Some(*slot);
                }
            }
        }
        None
    }

    pub fn sweep_expired(&self) -> Vec<u8> {
        let now = Instant::now();
        let mut expired = Vec::new();
        for (slot, arc) in &self.seats {
            let Ok(mut seat) = arc.lock() else { continue };
            if seat.status == SlotStatus::Empty || seat.reserved {
                continue;
            }
            // Local physical keyboard seats have no WebSocket heartbeat; keep them alive until unassigned.
            if seat
                .client_id
                .as_deref()
                .is_some_and(|id| id.starts_with("kbd-"))
            {
                continue;
            }
            if let Some(seen) = seat.last_seen_at {
                if now.duration_since(seen).as_secs_f64() > self.heartbeat_timeout_secs {
                    seat.clear();
                    expired.push(*slot);
                }
            }
        }
        expired
    }

    pub fn shutdown(&self) {
        for arc in self.seats.values() {
            if let Ok(mut seat) = arc.lock() {
                seat.clear();
            }
        }
    }
}
