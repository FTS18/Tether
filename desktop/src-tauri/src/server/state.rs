use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::{broadcast, mpsc, Mutex};
use tracing::{info, warn};

use crate::auto_controls::lookup::AutoLookupCache;
use crate::auto_controls::watcher::HudPromptWatcher;
use crate::config::{discover_lan_ipv4, Settings};
use crate::discovery::spawn_discovery_service;
use crate::remote::{spawn_remote_bridge, RemoteStatus};
use crate::domain::{
    ControlContext, ControllerType, ForegroundWindowInfo, PromptPulseItem, ResolvedProfile,
};
use crate::drivers::GamepadDriverFactory;
use crate::kbd_splitter::KeyboardSplitterManager;
use crate::resolver::ProfileResolver;
use crate::server::routes_webrtc::SignalingRooms;
use crate::slots::SlotManager;
use crate::store::ProfileStore;
use crate::streaming::audio::AudioLoopbackManager;
use crate::streaming::stream_mgr::StreamManager;
use crate::window_watch::read_foreground_window;

pub type WsSender = mpsc::UnboundedSender<String>;

#[derive(Default)]
struct HubInner {
    hosts: HashMap<String, WsSender>,
    clients: HashMap<String, (String, WsSender)>,
    remote_host: Option<WsSender>,
}

pub struct BroadcastHub {
    inner: Mutex<HubInner>,
}

impl BroadcastHub {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HubInner::default()),
        }
    }

    pub async fn register_host(&self, id: String, tx: WsSender) {
        self.inner.lock().await.hosts.insert(id, tx);
    }

    pub async fn unregister_host(&self, id: &str) {
        self.inner.lock().await.hosts.remove(id);
    }

    pub async fn set_remote_host_tx(&self, tx: Option<WsSender>) {
        self.inner.lock().await.remote_host = tx;
    }

    pub async fn register_client(&self, client_id: String, conn_id: String, tx: WsSender) -> Option<WsSender> {
        let mut inner = self.inner.lock().await;
        inner
            .clients
            .insert(client_id, (conn_id, tx))
            .map(|(_, prev)| prev)
    }

    pub async fn unregister_client(&self, client_id: &str, conn_id: &str) {
        let mut inner = self.inner.lock().await;
        if let Some((cur_conn, _)) = inner.clients.get(client_id) {
            if cur_conn == conn_id {
                inner.clients.remove(client_id);
            }
        }
    }

    pub fn has_clients_blocking(&self) -> bool {
        self.inner
            .try_lock()
            .map(|g| !g.clients.is_empty())
            .unwrap_or(true)
    }

    pub async fn broadcast_hosts(&self, payload: &Value) {
        let msg = payload.to_string();
        let mut inner = self.inner.lock().await;
        inner.hosts.retain(|_, tx| tx.send(msg.clone()).is_ok());
        if let Some(remote_tx) = &inner.remote_host {
            if remote_tx.send(msg).is_err() {
                inner.remote_host = None;
            }
        }
    }

    pub async fn broadcast_clients(&self, payload: &Value) {
        let msg = payload.to_string();
        let mut inner = self.inner.lock().await;
        inner.clients.retain(|_, (_, tx)| tx.send(msg.clone()).is_ok());
    }

    pub async fn send_to_client(&self, client_id: &str, payload: &Value) {
        let msg = payload.to_string();
        let inner = self.inner.lock().await;
        if let Some((_, tx)) = inner.clients.get(client_id) {
            let _ = tx.send(msg);
        }
    }
}

struct SessionState {
    auto_mode: bool,
    context_mode: ControlContext,
    manual_profile_id: Option<String>,
    manual_controller_type: Option<ControllerType>,
    last_window: ForegroundWindowInfo,
    active_resolved: ResolvedProfile,
    join_pin: String,
    active_lookups: HashSet<String>,
}

pub struct AppState {
    pub settings: Settings,
    pub build_id: String,
    pub lan_ips: RwLock<Vec<String>>,
    pub driver_factory: Arc<GamepadDriverFactory>,
    pub profile_store: Arc<ProfileStore>,
    pub lookup_cache: Arc<AutoLookupCache>,
    pub resolver: Arc<ProfileResolver>,
    pub slot_manager: Arc<SlotManager>,
    pub kbd_splitter: Arc<KeyboardSplitterManager>,
    pub stream_manager: Arc<StreamManager>,
    pub audio_manager: Arc<AudioLoopbackManager>,
    pub prompt_watcher: Arc<HudPromptWatcher>,
    pub hub: Arc<BroadcastHub>,
    pub signaling: Arc<SignalingRooms>,
    pub http_client: reqwest::Client,
    room_code: String,
    remote_status: RwLock<RemoteStatus>,
    remote_enabled_tx: tokio::sync::watch::Sender<bool>,
    session: RwLock<SessionState>,
    stop_tx: broadcast::Sender<()>,
}

impl AppState {
    pub fn new(settings: Settings, index_html_bytes: &[u8]) -> Arc<Self> {
        let mut hasher = Sha256::new();
        hasher.update(index_html_bytes);
        let build_id = hex::encode(hasher.finalize())[..10].to_string();

        let lan_ips = discover_lan_ipv4();
        let driver_factory = Arc::new(GamepadDriverFactory::new(settings.driver_mode));
        let profile_store = Arc::new(ProfileStore::new(&settings.data_dir));
        let lookup_cache = Arc::new(AutoLookupCache::new(
            &settings.data_dir,
            settings.auto_lookup_timeout_secs,
        ));
        let resolver = Arc::new(ProfileResolver::new(
            Arc::clone(&profile_store),
            Arc::clone(&lookup_cache),
        ));
        let slot_manager = Arc::new(SlotManager::new(
            Arc::clone(&driver_factory),
            settings.max_players,
            settings.heartbeat_timeout_secs,
        ));
        let kbd_splitter = KeyboardSplitterManager::new(Arc::clone(&slot_manager));
        let stream_manager = StreamManager::new(settings.clone());
        let audio_manager = AudioLoopbackManager::new(settings.audio_enabled);
        let prompt_watcher = Arc::new(HudPromptWatcher::new(settings.clone()));
        let hub = Arc::new(BroadcastHub::new());
        let initial_window = ForegroundWindowInfo::default();
        let initial_resolved =
            resolver.resolve(&initial_window, None, None, ControlContext::Gameplay);
        let (stop_tx, _) = broadcast::channel(8);
        let http_client = reqwest::Client::builder()
            .connect_timeout(Duration::from_millis(80))
            .timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_default();

        let raw_code = uuid::Uuid::new_v4().simple().to_string().to_uppercase();
        let room_code = format!("{}-{}", &raw_code[..4], &raw_code[4..8]);
        let (remote_enabled_tx, _) = tokio::sync::watch::channel(settings.remote_enabled);

        Arc::new(Self {
            build_id,
            lan_ips: RwLock::new(lan_ips),
            http_client,
            signaling: Arc::new(SignalingRooms::default()),
            room_code,
            remote_status: RwLock::new(RemoteStatus {
                enabled: settings.remote_enabled,
                signaling_url: settings.signaling_url.clone(),
                ..RemoteStatus::default()
            }),
            remote_enabled_tx,
            session: RwLock::new(SessionState {
                auto_mode: true,
                context_mode: ControlContext::Gameplay,
                manual_profile_id: None,
                manual_controller_type: None,
                last_window: initial_window,
                active_resolved: initial_resolved,
                join_pin: settings.join_pin.clone(),
                active_lookups: HashSet::new(),
            }),
            settings,
            driver_factory,
            profile_store,
            lookup_cache,
            resolver,
            slot_manager,
            kbd_splitter,
            stream_manager,
            audio_manager,
            prompt_watcher,
            hub,
            stop_tx,
        })
    }

    pub fn current_build_id(&self) -> String {
        if let Some(dir) = crate::server::resolve_disk_dist_dir() {
            if let Ok(bytes) = std::fs::read(dir.join("index.html")) {
                let mut hasher = Sha256::new();
                hasher.update(&bytes);
                return hex::encode(hasher.finalize())[..10].to_string();
            }
        }
        self.build_id.clone()
    }

    pub fn primary_lan_ip(&self) -> String {
        self.lan_ips
            .read()
            .ok()
            .and_then(|v| v.first().cloned())
            .unwrap_or_else(|| "127.0.0.1".to_string())
    }

    pub fn room_code(&self) -> String {
        self.room_code.clone()
    }

    pub fn pair_url(&self) -> String {
        format!("https://{}:{}/play", self.primary_lan_ip(), self.settings.port)
    }

    pub fn pair_deep_link(&self) -> String {
        format!(
            "tether://pair?host={}&port={}&scheme=https",
            self.primary_lan_ip(),
            self.settings.port
        )
    }

    pub fn verify_pin(&self, pin: Option<&str>) -> bool {
        let current = self
            .session
            .read()
            .map(|s| s.join_pin.clone())
            .unwrap_or_default();
        if current.is_empty() {
            return true;
        }
        pin.unwrap_or("").trim() == current
    }

    pub fn set_join_pin(&self, pin: &str) {
        if let Ok(mut s) = self.session.write() {
            s.join_pin = pin.trim().chars().take(12).collect();
        }
    }

    pub fn set_context_mode(&self, mode: ControlContext) {
        if let Ok(mut s) = self.session.write() {
            s.context_mode = mode;
        }
    }

    pub fn context_mode(&self) -> ControlContext {
        self.session
            .read()
            .map(|s| s.context_mode)
            .unwrap_or(ControlContext::Gameplay)
    }

    pub fn set_active_override(
        &self,
        auto_mode: bool,
        profile_id: Option<String>,
        controller_type: Option<ControllerType>,
    ) {
        if let Ok(mut s) = self.session.write() {
            s.auto_mode = auto_mode;
            s.manual_profile_id = if auto_mode { None } else { profile_id };
            s.manual_controller_type = if auto_mode { None } else { controller_type };
        }
    }

    pub fn active_resolved(&self) -> ResolvedProfile {
        self.session
            .read()
            .map(|s| s.active_resolved.clone())
            .unwrap_or_else(|_| {
                self.resolver.resolve(
                    &ForegroundWindowInfo::default(),
                    None,
                    None,
                    ControlContext::Gameplay,
                )
            })
    }

    pub fn build_auto_meta(&self, use_active: bool) -> Value {
        let active = self.active_resolved();
        let ctx = self.context_mode();
        if use_active {
            json!({
                "source": active.source,
                "sourceLabel": active.source_label,
                "confidence": (active.confidence * 100.0).round() / 100.0,
                "contextMode": ctx,
                "pendingMacros": active.pending_macros,
                "watcherEnabled": self.prompt_watcher.is_enabled(),
            })
        } else {
            json!({
                "source": "manual",
                "sourceLabel": "Manual",
                "confidence": 1.0,
                "contextMode": ctx,
                "pendingMacros": [],
                "watcherEnabled": self.prompt_watcher.is_enabled(),
            })
        }
    }

    pub fn resolve_and_apply(&self, window: Option<ForegroundWindowInfo>) -> bool {
        let (next, changed) = {
            let Ok(mut s) = self.session.write() else {
                return false;
            };
            if let Some(w) = window {
                s.last_window = w;
            }
            let next = self.resolver.resolve(
                &s.last_window,
                if s.auto_mode { None } else { s.manual_profile_id.as_deref() },
                if s.auto_mode { None } else { s.manual_controller_type },
                s.context_mode,
            );
            let old_json = serde_json::to_string(&s.active_resolved).unwrap_or_default();
            let new_json = serde_json::to_string(&next).unwrap_or_default();
            let changed = old_json != new_json;
            s.active_resolved = next.clone();
            (next, changed)
        };
        let slots_changed = self
            .slot_manager
            .sync_auto_profile(&next.profile.id, next.controller_type);
        changed || slots_changed
    }

    pub fn set_remote_status(&self, status: RemoteStatus) {
        if let Ok(mut g) = self.remote_status.write() {
            *g = status;
        }
    }

    pub fn update_remote_error(&self, connected: bool, last_error: Option<String>) {
        if let Ok(mut g) = self.remote_status.write() {
            g.connected = connected;
            g.last_error = last_error;
        }
    }

    pub fn set_remote_enabled(&self, enabled: bool) {
        if let Ok(mut g) = self.remote_status.write() {
            g.enabled = enabled;
            if !enabled {
                g.connected = false;
                g.last_error = None;
            }
        }
        let _ = self.remote_enabled_tx.send(enabled);
    }

    pub fn remote_status(&self) -> RemoteStatus {
        self.remote_status
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub async fn build_host_snapshot(&self) -> Value {
        let ips = self.lan_ips.read().map(|v| v.clone()).unwrap_or_default();
        let pin_enabled = self
            .session
            .read()
            .map(|s| !s.join_pin.is_empty())
            .unwrap_or(false);
        let remote = self.remote_status();
        json!({
            "type": "host_state",
            "buildId": self.current_build_id(),
            "port": self.settings.port,
            "scheme": "https",
            "lanIps": ips,
            "pairUrl": self.pair_url(),
            "deepLink": self.pair_deep_link(),
            "roomCode": if !remote.room_code.is_empty() { remote.room_code.clone() } else { self.room_code() },
            "remote": remote,
            "pinEnabled": pin_enabled,
            "driver": self.driver_factory.status(),
            "stream": self.stream_manager.status().await,
            "audio": self.audio_manager.status(),
            "activeProfile": self.active_resolved(),
            "slots": self.slot_manager.snapshots(),
            "profiles": self.profile_store.list_profiles(),
            "bindings": self.profile_store.list_bindings(),
        })
    }

    pub async fn notify_state_change(&self, include_clients: bool) {
        let snap = self.build_host_snapshot().await;
        self.hub.broadcast_hosts(&snap).await;
        if !include_clients {
            return;
        }
        let active = self.active_resolved();
        for slot in self.slot_manager.snapshots() {
            let Some(cid) = slot.client_id else {
                continue;
            };
            if slot.reserved {
                continue;
            }
            let Ok(profile) = self.profile_store.get_profile(&slot.profile_id) else {
                continue;
            };
            let use_active = slot.profile_id == active.profile.id;
            let payload = json!({
                "type": "profile_sync",
                "buildId": self.current_build_id(),
                "slot": slot.slot,
                "color": slot.color,
                "controllerType": slot.controller_type,
                "profile": profile,
                "buttonHints": if use_active { &active.button_hints } else { &profile.button_hints },
                "tips": if use_active { &active.tips } else { &profile.tips },
                "combos": if use_active { &active.combos } else { &profile.combos },
                "activeGame": {
                    "processName": active.process_name,
                    "windowTitle": active.window_title,
                },
                "autoMeta": self.build_auto_meta(use_active),
            });
            self.hub.send_to_client(&cid, &payload).await;
        }
    }

    pub fn start_background_tasks(self: &Arc<Self>) {
        let hub_rumble = Arc::clone(&self.hub);
        let rt_rumble = tokio::runtime::Handle::current();
        self.slot_manager.set_rumble_handler(Some(Arc::new(move |client_id, large, small| {
            let cid = client_id.to_string();
            let h = Arc::clone(&hub_rumble);
            let payload = json!({
                "type": "rumble",
                "large": (large * 1000.0).round() / 1000.0,
                "small": (small * 1000.0).round() / 1000.0,
            });
            rt_rumble.spawn(async move {
                h.send_to_client(&cid, &payload).await;
            });
        })));

        let watcher_self = Arc::clone(self);
        let mut stop_w = self.stop_tx.subscribe();
        tokio::spawn(async move {
            let interval = Duration::from_millis(watcher_self.settings.window_poll_interval_ms);
            loop {
                let win = tokio::task::spawn_blocking(read_foreground_window)
                    .await
                    .unwrap_or_default();
                if watcher_self.resolve_and_apply(Some(win.clone())) {
                    watcher_self.notify_state_change(true).await;
                }
                watcher_self.schedule_lookup(win);
                tokio::select! {
                    _ = stop_w.recv() => break,
                    _ = tokio::time::sleep(interval) => {}
                }
            }
        });

        let reaper_self = Arc::clone(self);
        let mut stop_r = self.stop_tx.subscribe();
        tokio::spawn(async move {
            loop {
                let expired = reaper_self.slot_manager.sweep_expired();
                if !expired.is_empty() {
                    info!("Released expired slots: {:?}", expired);
                    reaper_self.notify_state_change(false).await;
                }
                tokio::select! {
                    _ = stop_r.recv() => break,
                    _ = tokio::time::sleep(Duration::from_secs(2)) => {}
                }
            }
        });

        self.kbd_splitter.start_listener();
        spawn_discovery_service(Arc::clone(self), self.stop_tx.subscribe());
        spawn_remote_bridge(
            Arc::clone(self),
            self.stop_tx.subscribe(),
            self.remote_enabled_tx.subscribe(),
        );

        let hub_for_has = Arc::clone(&self.hub);
        let hub_for_send = Arc::clone(&self.hub);
        let rt_handle = tokio::runtime::Handle::current();
        self.prompt_watcher.spawn(
            Arc::new(move || hub_for_has.has_clients_blocking()),
            Arc::new(move |prompts: Vec<PromptPulseItem>| {
                let h = Arc::clone(&hub_for_send);
                rt_handle.spawn(async move {
                    h.broadcast_clients(&json!({ "type": "prompt_pulse", "prompts": prompts }))
                        .await;
                });
            }),
        );
    }

    fn schedule_lookup(self: &Arc<Self>, window: ForegroundWindowInfo) {
        if !self.settings.auto_lookup_enabled || !self.lookup_cache.should_lookup(&window.process_name)
        {
            return;
        }
        let key = window.process_name.to_lowercase();
        let inserted = self
            .session
            .write()
            .map(|mut s| s.active_lookups.insert(key.clone()))
            .unwrap_or(false);
        if !inserted {
            return;
        }
        let state = Arc::clone(self);
        tokio::spawn(async move {
            let res = state
                .lookup_cache
                .lookup_game(&window.process_name, &window.window_title, false)
                .await;
            if let Ok(mut s) = state.session.write() {
                s.active_lookups.remove(&key);
            }
            if let Some(entry) = res {
                if entry.found && state.resolve_and_apply(None) {
                    state.notify_state_change(true).await;
                }
            }
        });
    }

    pub async fn shutdown(&self) {
        let _ = self.stop_tx.send(());
        self.kbd_splitter.unlock_all();
        self.prompt_watcher.shutdown();
        self.audio_manager.shutdown();
        self.stream_manager.shutdown().await;
        self.slot_manager.shutdown();
        warn!("Tether core runtime shut down cleanly");
    }
}
