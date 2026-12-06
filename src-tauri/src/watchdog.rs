//! Notices when Maquina stops responding, writes it down, and brings a hung window back.
//!
//! Two things can freeze the app: the native main thread (it runs the window, the menus and every synchronous
//! command) or the page inside the main window (its JavaScript). A background thread checks both:
//! - the main thread must run a tiny task every couple of seconds;
//! - the page must send `ui_heartbeat` every few seconds while it is on screen.
//!
//! When the user is looking at the window (it has the focus) and the page has not answered for a while, the page is
//! reloaded: the terminals live in the terminal host and the app's data is saved as it changes, so a reload loses
//! nothing but the frozen screen. Every episode goes to `logs/freeze.log` in the app's data folder, which is what
//! to read the next time someone says "it froze".

use parking_lot::Mutex;
use std::io::Write;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

/// The main thread is blocked when it has not run a check for this long.
const MAIN_THREAD_LIMIT: Duration = Duration::from_secs(10);
/// The page is hung when it has been on screen and focused, and silent, for this long. Pages that are hidden (a
/// locked screen, a minimized window) only run their timers about once a minute, so this only counts focused time.
const PAGE_LIMIT: Duration = Duration::from_secs(30);
/// After reloading, the page gets this long to load before it can be reloaded again.
const RELOAD_GRACE: Duration = Duration::from_secs(60);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[derive(Default)]
pub struct Watchdog {
    /// last time the main thread ran a check (ms since the epoch)
    main_beat: AtomicU64,
    /// last heartbeat from the page
    page_beat: AtomicU64,
    /// since when the main window has had the focus, 0 when it does not
    focused_since: AtomicU64,
    last_reload: AtomicU64,
    started: AtomicBool,
    log: Mutex<Option<std::path::PathBuf>>,
}

impl Watchdog {
    fn write(&self, line: &str) {
        let Some(path) = self.log.lock().clone() else { return };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        // a log that grew past 1 MB starts over, keeping the previous one aside
        if std::fs::metadata(&path).map(|m| m.len() > 1024 * 1024).unwrap_or(false) {
            let _ = std::fs::rename(&path, path.with_extension("old.log"));
        }
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            let _ = writeln!(file, "{} {line}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"));
        }
    }

    /// The page says it is alive.
    pub fn page_alive(&self) {
        self.page_beat.store(now_ms(), Ordering::SeqCst);
    }

    /// The main window gained or lost the focus (from the native window events, which do not depend on the page).
    pub fn focus_changed(&self, focused: bool) {
        let now = now_ms();
        if focused {
            // a page that was hidden has been throttled: give it a fresh start from the moment the user is back
            let _ = self.focused_since.compare_exchange(0, now, Ordering::SeqCst, Ordering::SeqCst);
            let beat = self.page_beat.load(Ordering::SeqCst);
            if beat < now {
                self.page_beat.store(beat.max(now.saturating_sub(5_000)), Ordering::SeqCst);
            }
        } else {
            self.focused_since.store(0, Ordering::SeqCst);
        }
    }
}

/// What to do about the page, given the times in ms. Pure, so the rules can be tested.
fn page_verdict(now: u64, page_beat: u64, focused_since: u64, last_reload: u64) -> bool {
    let limit = PAGE_LIMIT.as_millis() as u64;
    focused_since != 0
        && now.saturating_sub(focused_since) >= limit
        && now.saturating_sub(page_beat) >= limit
        && now.saturating_sub(last_reload) >= RELOAD_GRACE.as_millis() as u64
}

pub fn start(app: &AppHandle) {
    let dog = app.state::<Arc<Watchdog>>().inner().clone();
    if dog.started.swap(true, Ordering::SeqCst) {
        return;
    }
    *dog.log.lock() = app.path().app_data_dir().ok().map(|d| d.join("logs").join("freeze.log"));
    let now = now_ms();
    dog.main_beat.store(now, Ordering::SeqCst);
    dog.page_beat.store(now, Ordering::SeqCst);
    dog.last_reload.store(now, Ordering::SeqCst);
    dog.write(&format!("inicio de Maquina {}", env!("CARGO_PKG_VERSION")));

    let app = app.clone();
    std::thread::Builder::new()
        .name("maquina-watchdog".into())
        .spawn(move || {
            let mut main_blocked_since: Option<u64> = None;
            let mut page_silent_logged = false;
            loop {
                std::thread::sleep(Duration::from_secs(2));
                let probe = dog.clone();
                // the main thread proves it is alive by running this
                let _ = app.run_on_main_thread(move || probe.main_beat.store(now_ms(), Ordering::SeqCst));
                let now = now_ms();

                let main_beat = dog.main_beat.load(Ordering::SeqCst);
                if now.saturating_sub(main_beat) >= MAIN_THREAD_LIMIT.as_millis() as u64 {
                    if main_blocked_since.is_none() {
                        main_blocked_since = Some(main_beat);
                        dog.write("el hilo principal no responde (ventana congelada)");
                    }
                    continue; // nothing else can be done until it is free again
                }
                if let Some(since) = main_blocked_since.take() {
                    dog.write(&format!("el hilo principal volvió a responder tras {} s", now.saturating_sub(since) / 1000));
                }

                let page_beat = dog.page_beat.load(Ordering::SeqCst);
                let focused_since = dog.focused_since.load(Ordering::SeqCst);
                let last_reload = dog.last_reload.load(Ordering::SeqCst);
                if page_verdict(now, page_beat, focused_since, last_reload) {
                    dog.write(&format!("la página no responde desde hace {} s con la ventana en primer plano: se recarga", now.saturating_sub(page_beat) / 1000));
                    dog.last_reload.store(now, Ordering::SeqCst);
                    page_silent_logged = true;
                    if let Some(main) = app.get_webview_window("main") {
                        if let Err(error) = main.reload() {
                            dog.write(&format!("no se pudo recargar la página: {error}"));
                        }
                    }
                } else if page_silent_logged && now.saturating_sub(page_beat) < 10_000 {
                    page_silent_logged = false;
                    dog.write("la página vuelve a responder");
                }
            }
        })
        .ok();
}

/// The page's heartbeat; sent every few seconds by the main window while it is shown.
#[tauri::command]
pub async fn ui_heartbeat(state: tauri::State<'_, Arc<Watchdog>>) -> Result<(), String> {
    state.page_alive();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_is_reloaded_only_when_the_user_looks_at_it_and_it_stays_silent() {
        let s = 1_000u64;
        // focused for 40 s, silent for 40 s, no recent reload: reload
        assert!(page_verdict(100 * s, 60 * s, 60 * s, 0));
        // not focused (locked screen, another app in front): never, however long the silence
        assert!(!page_verdict(1000 * s, 0, 0, 0));
        // just came back: the hidden page gets the full limit to answer
        assert!(!page_verdict(100 * s, 10 * s, 90 * s, 0));
        // it answered recently
        assert!(!page_verdict(100 * s, 95 * s, 10 * s, 0));
        // reloaded a moment ago: give it time to load
        assert!(!page_verdict(100 * s, 10 * s, 10 * s, 70 * s));
    }

    #[test]
    fn focus_gives_a_throttled_page_a_fresh_start() {
        let dog = Watchdog::default();
        dog.page_beat.store(1, Ordering::SeqCst);
        dog.focus_changed(true);
        let since = dog.focused_since.load(Ordering::SeqCst);
        assert!(since > 0);
        assert!(dog.page_beat.load(Ordering::SeqCst) >= since - 5_000);
        dog.focus_changed(false);
        assert_eq!(dog.focused_since.load(Ordering::SeqCst), 0);
    }
}
