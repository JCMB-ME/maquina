import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { PanelRight } from "lucide-react";
import { t } from "../../lib/i18n";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useWorkbenchLayout } from "../../store/useWorkbenchLayout";
import "./terminalSidebarDock.css";

export function TerminalSidebarDock({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  const wallpaperUrl = useSettingsStore((s) => s.wallpaperUrl);
  const terminalOpacity = useSettingsStore((s) => s.terminalOpacity);
  const width = useWorkbenchLayout((s) => s.width);
  const wide = useWorkbenchLayout((s) => s.wide);
  const endResize = useRef<(() => void) | null>(null);
  useEffect(() => () => endResize.current?.(), [open]);

  // the left edge drags the panel wider or narrower
  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || endResize.current) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const dock = handle.parentElement!;
    const right = dock.getBoundingClientRect().right;
    const limit = (dock.parentElement?.getBoundingClientRect().width ?? window.innerWidth) * 0.8;
    handle.setPointerCapture(event.pointerId);
    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = "col-resize";
    dock.setAttribute("data-resizing", "");
    const move = (e: PointerEvent) => {
      if (useWorkbenchLayout.getState().wide) useWorkbenchLayout.getState().setWide(false);
      useWorkbenchLayout.getState().setWidth(Math.min(limit, right - e.clientX));
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", end);
      document.body.style.cursor = previousCursor;
      dock.removeAttribute("data-resizing");
      endResize.current = null;
    };
    endResize.current = end;
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", end);
  };

  const style: CSSProperties = {
    ...(wallpaperUrl ? {
      "--nav-bg": `color-mix(in srgb, var(--card) ${Math.round(terminalOpacity * 100)}%, transparent)`,
      "--node-alpha": `${Math.round(terminalOpacity * 100)}%`,
    } : {}),
    "--wb-width": wide ? "68%" : `${width}px`,
  } as CSSProperties;

  return <aside className={`terminal-sidebar-dock${open ? "" : " is-collapsed"}${wide ? " is-wide" : ""}`} aria-label={t("Explorador y editor")}
    data-widget-glass={wallpaperUrl ? "true" : undefined}
    style={style}>
    {open && <div className="terminal-sidebar-resize" role="separator" aria-orientation="vertical" aria-label={t("Cambiar el ancho del panel")} tabIndex={0}
      onPointerDown={startResize}
      onDoubleClick={() => useWorkbenchLayout.getState().setWide(!wide)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") useWorkbenchLayout.getState().setWidth(width + 24);
        if (e.key === "ArrowRight") useWorkbenchLayout.getState().setWidth(width - 24);
      }} />}
    <header className="terminal-nav-header">
      <button type="button" className="terminal-nav-icon" title={t("Explorador y editor")} aria-label={t("Explorador y editor")} aria-controls="terminal-sidebar-content" aria-expanded={open} onClick={onToggle}><PanelRight size={17} /></button>
      <span className="terminal-sidebar-heading" aria-hidden="true">{t("Explorador y editor")}</span>
    </header>
    <div id="terminal-sidebar-content" className="terminal-sidebar-content" inert={!open}>{children}</div>
  </aside>;
}
