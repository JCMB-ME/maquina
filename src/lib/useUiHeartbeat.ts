import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriEnvironment } from "./tauriBridge";

/**
 * Tells the native watchdog (src-tauri/src/watchdog.rs) that the main window's page is alive: every few seconds,
 * and at once when it comes back on screen. A page that stops sending it while the user looks at the window is
 * reloaded and the episode is written to logs/freeze.log.
 */
export function useUiHeartbeat(): void {
  useEffect(() => {
    if (!isTauriEnvironment() || getCurrentWindow().label !== "main") return;
    const beat = () => { void invoke("ui_heartbeat").catch(() => {}); };
    beat();
    const timer = setInterval(beat, 5000);
    const onVisible = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", beat);
    };
  }, []);
}
