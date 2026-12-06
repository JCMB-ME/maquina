import { bind, play, unlock, type SoundName } from "cuelume";
import { useSettingsStore } from "../store/useSettingsStore";
import { useViewStore } from "../store/useViewStore";
import { playNotificationSound } from "./notify";

let started = false;
let taskAudio: AudioContext | null = null;
const inBots = () => useViewStore.getState().view === "bots";

function taskContext(): AudioContext | null {
  try {
    if (!taskAudio || taskAudio.state === "closed") taskAudio = new AudioContext();
    return taskAudio;
  } catch {
    return null;
  }
}

/** Prepare audio during a gesture, so a later background completion can sound. */
function prepareSounds() {
  if (!inBots()) return;
  const settings = useSettingsStore.getState();
  if (settings.actionSounds || settings.chatTypingSound) void unlock();
  if (settings.agentNotificationSound) {
    const context = taskContext();
    if (context?.state === "suspended") void context.resume().catch(() => {});
  }
}

export function playActionSound(sound: SoundName = "tap") {
  if (!inBots() || !useSettingsStore.getState().actionSounds) return;
  try { play(sound); } catch { /* An unavailable audio device must not fail an action. */ }
}

/** Plays the completion notification sound when a bot or task finishes. */
export function playCompletionSound() {
  if (!useSettingsStore.getState().agentNotificationSound) return;
  // Detached workspace windows receive the same team events; the main window owns task cues.
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("workspace")) return;
  playNotificationSound("done");
}

const CONTROLS = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], [role="combobox"], input[type="checkbox"], input[type="radio"]';

function actionClick(event: Pick<MouseEvent, "target">) {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest(CONTROLS);
  if (!control || control.matches(':disabled, [aria-disabled="true"]') || control.closest('[inert], [data-app-sound="none"]')) return;
  const role = control.getAttribute("role");
  const cue: SoundName = role === "switch" || control.matches('input[type="checkbox"]') ? "toggle"
    : ["tab", "option", "menuitem", "combobox"].includes(role ?? "") || control.matches('input[type="radio"]') ? "select"
    : control.hasAttribute("aria-expanded") ? (control.getAttribute("aria-expanded") === "true" ? "close" : "open")
    : control.matches("a[href]") ? "navigate" : "tap";
  playActionSound(cue);
}

/** React capture stays inside Bots, including its menus and dialogs rendered through portals. */
export const botSoundHandlers = {
  onPointerDownCapture: prepareSounds,
  onKeyDownCapture: prepareSounds,
  onClickCapture: actionClick,
  onChangeCapture: (event: { target: EventTarget | null }) => {
    if (event.target instanceof HTMLSelectElement && !event.target.disabled) playActionSound("select");
  },
};

/** Typing attributes are only enabled by message composers while the Bots section is active. */
export function startAppSounds() {
  if (started || typeof document === "undefined") return;
  started = true;
  bind();
}
