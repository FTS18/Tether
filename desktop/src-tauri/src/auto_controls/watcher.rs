use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::broadcast;

use crate::auto_controls::ocr::analyze_image;
use crate::auto_controls::parser::extract_live_prompts;
use crate::config::Settings;
use crate::domain::PromptPulseItem;
use crate::streaming::capture::capture_screen_png;

pub struct HudPromptWatcher {
    settings: Settings,
    enabled: AtomicBool,
    stop_tx: broadcast::Sender<()>,
}

impl HudPromptWatcher {
    pub fn new(settings: Settings) -> Self {
        let enabled = settings.prompt_watcher_enabled;
        let (stop_tx, _) = broadcast::channel(4);
        Self {
            settings,
            enabled: AtomicBool::new(enabled),
            stop_tx,
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }

    pub fn shutdown(&self) {
        self.enabled.store(false, Ordering::Relaxed);
        let _ = self.stop_tx.send(());
    }

    pub fn spawn(
        self: &Arc<Self>,
        has_clients: Arc<dyn Fn() -> bool + Send + Sync>,
        on_prompts: Arc<dyn Fn(Vec<PromptPulseItem>) + Send + Sync>,
    ) {
        let watcher = Arc::clone(self);
        let mut stop_rx = self.stop_tx.subscribe();
        tokio::spawn(async move {
            let mut last_sig = String::new();
            let interval = Duration::from_millis(watcher.settings.prompt_watcher_interval_ms);
            loop {
                if watcher.is_enabled() && watcher.settings.ocr_enabled && has_clients() {
                    if let Some(png) = capture_screen_png(
                        watcher.settings.stream_output_index,
                        Some(960),
                        Some(0.42),
                    )
                    .await
                    {
                        let ocr = analyze_image(&png, &watcher.settings, false).await;
                        let _ = tokio::fs::remove_file(&png).await;
                        let prompts = if ocr.error.is_none() {
                            extract_live_prompts(&ocr.lines)
                        } else {
                            Vec::new()
                        };
                        let sig = prompts
                            .iter()
                            .map(|p| format!("{}:{}", p.key, p.label))
                            .collect::<Vec<_>>()
                            .join("|");
                        if sig != last_sig {
                            last_sig = sig;
                            on_prompts(prompts);
                        }
                    }
                }
                tokio::select! {
                    _ = stop_rx.recv() => break,
                    _ = tokio::time::sleep(interval) => {}
                }
            }
        });
    }
}
