import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Archive, ArrowRightLeft, BellRing, ChevronDown, ChevronUp, Clock3, FileDiff, FolderOpen, Palette, PanelLeft, Pin, PinOff, Plus, Search, ShieldCheck, Terminal, Trash2, X } from "lucide-react";
import { useWorkspaceStore } from "../../store/useWorkspaceStore";
import { useWorkspacesApartFromPlaces } from "../../store/workspacePlaces";
import { useTerminalViewStore } from "../../store/useTerminalViewStore";
import { useTerminalAgentStore, AGENT_STATUS_RANK, rollupAgentStatus, type TerminalAgentStatus } from "../../store/useTerminalAgentStore";
import { useSettingsStore } from "../../store/useSettingsStore";
import { useTerminalCommandsStore } from "../../store/useTerminalCommandsStore";
import { workspaceKind } from "../../lib/workspaceKinds";
import { layoutBounds } from "../../lib/terminalLayout";
import { terminalAgentDuration } from "../../lib/terminalAgent";
import { t } from "../../lib/i18n";
import { workspaceIconColor, workspaceIconForeground } from "../../lib/workspaceIconColor";
import { isCustomWorkspaceIcon } from "../../lib/customWorkspaceIcons";
import { WorkspaceIconColorPopover } from "./WorkspaceIconColorPopover";
import { Button, Modal, TextInput } from "../ui/kit";
import { DirectoryPickerModal } from "../layout/DirectoryPickerModal";
import { EditNameIconPopover, TabContextMenu, TabMenuItem, renderWorkspaceIcon } from "../layout/workspaceIcons";
import { CLI_CATALOG } from "../../lib/cliTools";
import { AGENT_MOODS, CliAgentIcon, hasCliAgentMark, isClaudeCode } from "../ui/CliToolIcon";
import { revealNextAgentNeedingAttention, revealTerminalPane } from "../../lib/terminalFocus";
import { openTurnReview } from "./TerminalTurns";
import { openPanePilot } from "./pilot/TerminalPilotLayer";
import { requestHandoff } from "../../lib/agentPilot/engine";
import { instantMotion } from "../../lib/instantMotion";
import "./terminalNavigator.css";

const COLLAPSED_KEY = "maquina_terminal_navigation_collapsed_v1";
/** How long the panel takes to narrow (matches the width transition in terminalNavigator.css). */
const NAV_FOLD_MS = 240;
const AGENT_ICONS: Record<string, string> = {
  ...Object.fromEntries(CLI_CATALOG.filter(tool => tool.icon).map(tool => [tool.command, tool.icon])),
};
const STATUS_SECTION_LABELS: Record<TerminalAgentStatus, string> = {
  blocked: "Te necesita",
  done: "Listo",
  working: "Trabajando",
  idle: "En terminal",
};
const loadCollapsed = () => { try { return localStorage.getItem(COLLAPSED_KEY) === "true"; } catch { return false; } };

function AgentStatusBadge({ status, compact = false }: { status: TerminalAgentStatus; compact?: boolean }) {
  if (status === "working") {
    return (
      <svg
        className="terminal-nav-agent-spinner"
        width={12}
        height={12}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        aria-label={t("Trabajando")}
      >
        <circle cx="12" cy="12" r="9.4" strokeOpacity="0.24" />
        <path d="M12 2.6a9.4 9.4 0 0 1 9.4 9.4" />
      </svg>
    );
  }
  if (status === "blocked") {
    return compact ? (
      <span className="terminal-nav-agent-blocked is-compact" title={t("Te necesita")} aria-label={t("Te necesita")}>!</span>
    ) : (
      <span className="terminal-nav-agent-blocked" title={t("Te necesita")} aria-label={t("Te necesita")}>{t("Te necesita")}</span>
    );
  }
  if (status === "done") {
    return <span className="terminal-nav-agent-state is-done" title={t("Terminó")} aria-label={t("Terminó")} />;
  }
  return <span className="terminal-nav-agent-state is-idle" aria-label={t("En terminal")} />;
}

export function TerminalNavigator() {
  const workspaces = useWorkspacesApartFromPlaces();
  const activeId = useWorkspaceStore(s => s.activeWorkspaceId);
  const detachedIds = useWorkspaceStore(s => s.detachedWorkspaceIds);
  const stations = useTerminalViewStore(s => s.stations);
  const activeStations = useTerminalViewStore(s => s.activeByWorkspace);
  const sessions = useTerminalAgentStore(s => s.sessions);
  const runningCommands = useTerminalCommandsStore(s => s.running);
  const defaultShell = useSettingsStore(s => s.terminalDefaultShell);
  const wallpaperUrl = useSettingsStore(s => s.wallpaperUrl);
  const terminalOpacity = useSettingsStore(s => s.terminalOpacity);
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recentFirst, setRecentFirst] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [picking, setPicking] = useState(false);
  const [context, setContext] = useState<{ id: string; x: number; y: number; rect: DOMRect } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [coloring, setColoring] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [draggedSpaceId, setDraggedSpaceId] = useState<string | null>(null);
  const isDraggingSpaceRef = useRef(false);
  const spacesListRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const detachedId = new URLSearchParams(window.location.search).get("workspace");
  const spaces = workspaces.filter(space => workspaceKind(space) === "terminal" && (detachedId ? space.id === detachedId : !detachedIds.includes(space.id)));
  const needle = query.trim().toLocaleLowerCase();
  const matches = (text: string) => !needle || text.toLocaleLowerCase().includes(needle);
  const visibleSpaces = spaces.filter(space => matches(`${space.name} ${space.rootPath}`));
  const agents = stations.filter(station => spaces.some(space => space.id === station.workspaceId)).flatMap(station =>
    layoutBounds(station.layout).panes.flatMap(({ pane }) => {
      const session = sessions[pane.node.id];
      const space = spaces.find(space => space.id === station.workspaceId)!;
      return session && matches(`${session.name} ${pane.node.title} ${space.name}`) ? [{ ...session, pane: pane.node, station, space }] : [];
    })
  ).sort((a, b) => (Number(!!b.pane.config.agentPinned) - Number(!!a.pane.config.agentPinned)) || (recentFirst
    ? (AGENT_STATUS_RANK[b.status] - AGENT_STATUS_RANK[a.status]) || (b.since - a.since)
    : a.space.name.localeCompare(b.space.name) || a.name.localeCompare(b.name)));
  const waiting = agents.filter((agent) => agent.status === "blocked" || agent.status === "done").length;
  const [agentMenu, setAgentMenu] = useState<{ paneId: string; stationId: string; x: number; y: number } | null>(null);

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  useEffect(() => { if (searchOpen && !collapsed) searchRef.current?.focus(); }, [searchOpen, collapsed]);
  // folding: the panel narrows with its full contents fading out, then switches to the icon-only layout
  const [folding, setFolding] = useState(false);
  const foldTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(foldTimer.current), []);
  const toggle = () => {
    const next = !(collapsed || folding);
    try { localStorage.setItem(COLLAPSED_KEY, String(next)); } catch { /* Keep the local choice if storage is unavailable. */ }
    window.clearTimeout(foldTimer.current);
    if (!next) { setFolding(false); setCollapsed(false); return; }
    setSearchOpen(false); setQuery("");
    if (instantMotion()) { setCollapsed(true); return; }
    setFolding(true);
    foldTimer.current = window.setTimeout(() => { setCollapsed(true); setFolding(false); }, NAV_FOLD_MS);
  };
  const openCreate = () => {
    setName(""); setPath(spaces.find(space => space.id === activeId)?.rootPath || ""); setCreating(true);
  };
  const selectSpace = (id: string) => useWorkspaceStore.getState().setActiveWorkspace(id);

  /** Moves a space to another one's place by id, so a drag never works on a stale order. */
  const moveSpace = (sourceId: string, targetId: string) => {
    const state = useWorkspaceStore.getState();
    if (sourceId === targetId) return;
    const from = state.workspaces.findIndex(space => space.id === sourceId);
    const to = state.workspaces.findIndex(space => space.id === targetId);
    if (from >= 0 && to >= 0) state.reorderWorkspaces(from, to);
  };
  const reorderVisibleSpaces = (fromIdx: number, toIdx: number) => {
    const source = visibleSpaces[fromIdx];
    const target = visibleSpaces[toIdx];
    if (source && target && fromIdx !== toIdx) moveSpace(source.id, target.id);
  };

  // Dragging a space: the row lifts and follows the pointer, a dashed slot marks where it will land
  // and the other rows slide out of the way instead of jumping.
  const dragRef = useRef<{ id: string; grabY: number; pointerY: number } | null>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const rowTops = useRef(new Map<string, number>());
  const spaceRow = (id: string) => spacesListRef.current?.querySelector<HTMLElement>(`[data-space-id="${CSS.escape(id)}"]`) ?? null;
  const placeDraggedRow = () => {
    const drag = dragRef.current;
    const list = spacesListRef.current;
    const row = drag && spaceRow(drag.id);
    if (!drag || !list || !row) return;
    const listTop = list.getBoundingClientRect().top - list.scrollTop;
    // bounded by the rows' own space (offsetTop ignores transforms): a moved row never makes the list
    // taller or wider, so no scrollbars appear and the auto-scroll cannot run away
    let first = Infinity, last = 0;
    for (const item of list.querySelectorAll<HTMLElement>("[data-space-id]")) { first = Math.min(first, item.offsetTop); last = Math.max(last, item.offsetTop + item.offsetHeight); }
    const y = Math.max(first, Math.min(last - row.offsetHeight, drag.pointerY - listTop - drag.grabY));
    row.style.transform = `translateY(${y - row.offsetTop}px)`;
    const slot = slotRef.current;
    if (slot) { slot.style.top = `${row.offsetTop}px`; slot.style.height = `${row.offsetHeight}px`; }
  };
  const spaceOrder = visibleSpaces.map(space => space.id).join("|");
  useLayoutEffect(() => {
    const list = spacesListRef.current;
    if (!list) return;
    const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-space-id]"));
    const previous = rowTops.current;
    const sameSet = rows.length === previous.size && rows.every(row => previous.has(row.dataset.spaceId!));
    const animate = sameSet && !instantMotion();
    const next = new Map<string, number>();
    for (const row of rows) {
      const id = row.dataset.spaceId!;
      const top = row.offsetTop;
      next.set(id, top);
      const before = previous.get(id);
      if (animate && before !== undefined && before !== top && id !== dragRef.current?.id) {
        row.animate?.([{ transform: `translateY(${before - top}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    }
    rowTops.current = next;
    placeDraggedRow();
  }, [spaceOrder, collapsed, draggedSpaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSpaceMouseDown = (
    e: React.MouseEvent<HTMLElement>,
    spaceId: string,
  ) => {
    if (e.button !== 0 || renaming || coloring) return;
    const target = e.target as HTMLElement;
    if (target.closest(".terminal-nav-icon")) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const grabY = startY - e.currentTarget.getBoundingClientRect().top;
    let moved = false;
    let scrollFrame = 0;

    const step = (pointerY: number) => {
      const list = spacesListRef.current;
      const drag = dragRef.current;
      if (!list || !drag) return;
      drag.pointerY = pointerY;
      const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-space-id]"));
      const currentIdx = rows.findIndex(row => row.dataset.spaceId === spaceId);
      if (currentIdx < 0) return;
      // where it lands = how many other rows have their middle above the pointer (natural positions:
      // offsetTop ignores the slide animations, so the order never flickers)
      const listTop = list.getBoundingClientRect().top - list.scrollTop;
      const landing = rows.filter((row, i) => i !== currentIdx && listTop + row.offsetTop + row.offsetHeight / 2 < pointerY).length;
      if (landing !== currentIdx) moveSpace(spaceId, rows[landing].dataset.spaceId!);
      placeDraggedRow();
    };

    // near the top or bottom edge the list scrolls by itself while the row is held
    const autoScroll = () => {
      const list = spacesListRef.current;
      const drag = dragRef.current;
      if (!list || !drag) return;
      const rect = list.getBoundingClientRect();
      const edge = 28;
      const speed = drag.pointerY < rect.top + edge ? -(rect.top + edge - drag.pointerY) / 3 : drag.pointerY > rect.bottom - edge ? (drag.pointerY - rect.bottom + edge) / 3 : 0;
      const before = list.scrollTop;
      if (speed) list.scrollTop += speed;
      if (list.scrollTop !== before) step(drag.pointerY);
      scrollFrame = window.requestAnimationFrame(autoScroll);
    };

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!moved && (Math.abs(moveEvent.clientY - startY) > 4 || Math.abs(moveEvent.clientX - startX) > 4)) {
        moved = true;
        isDraggingSpaceRef.current = true;
        dragRef.current = { id: spaceId, grabY, pointerY: moveEvent.clientY };
        setDraggedSpaceId(spaceId);
        scrollFrame = window.requestAnimationFrame(autoScroll);
      }
      if (!moved) return;
      step(moveEvent.clientY);
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.cancelAnimationFrame(scrollFrame);
      if (!moved) { isDraggingSpaceRef.current = false; return; }
      // the row settles into its slot, then lands
      const row = spaceRow(spaceId);
      dragRef.current = null;
      row?.classList.add("is-dropping");
      if (row) row.style.transform = "";
      const reduce = instantMotion();
      window.setTimeout(() => {
        row?.classList.remove("is-dropping");
        isDraggingSpaceRef.current = false;
        setDraggedSpaceId(null);
      }, reduce ? 50 : 190);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  return <>
    <aside id="terminal-navigation" className={`terminal-navigator${collapsed ? " is-collapsed" : ""}${folding ? " is-folding" : ""}`} aria-label={t("Navegación de terminal")}
      data-widget-glass={wallpaperUrl ? "true" : undefined}
      style={wallpaperUrl ? {
        "--nav-bg": `color-mix(in srgb, var(--card) ${Math.round(terminalOpacity * 100)}%, transparent)`,
        "--node-alpha": `${Math.round(terminalOpacity * 100)}%`,
      } as CSSProperties : undefined}>
      <header className="terminal-nav-header">
        {!collapsed && <button type="button" className="terminal-nav-icon" title={t("Buscar espacios y agentes")} aria-label={t("Buscar espacios y agentes")} aria-expanded={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setQuery(""); }}><Search size={16} /></button>}
        <button type="button" className="terminal-nav-icon terminal-nav-toggle" title={t(collapsed ? "Expandir navegación" : "Plegar navegación")} aria-label={t(collapsed ? "Expandir navegación" : "Plegar navegación")} aria-expanded={!collapsed && !folding} onClick={toggle}><PanelLeft size={17} /></button>
      </header>
      {searchOpen && !collapsed && <div className="terminal-nav-search"><Search size={14} /><input ref={searchRef} aria-label={t("Buscar espacios y agentes")} placeholder={t("Buscar espacios y agentes")} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { setQuery(""); setSearchOpen(false); event.stopPropagation(); } }} /><button type="button" className="terminal-nav-icon" aria-label={t("Cerrar búsqueda")} onClick={() => { setSearchOpen(false); setQuery(""); }}><X size={13} /></button></div>}
      <section className="terminal-nav-spaces" aria-label={t("Espacios de terminal")}>
        <div className="terminal-nav-section-heading">{!collapsed && <span>{t("Espacios")}</span>}<button type="button" className="terminal-nav-icon" aria-label={t("Nuevo espacio")} title={t("Nuevo espacio")} onClick={openCreate}><Plus size={17} /></button></div>
        <nav ref={spacesListRef} className={`terminal-nav-list terminal-nav-space-list${draggedSpaceId ? " is-reordering" : ""}`} aria-label={t("Espacios de terminal")}>
          {draggedSpaceId && <div ref={slotRef} className="terminal-nav-drop-slot" aria-hidden="true" />}
          {visibleSpaces.map((space, idx) => {
            const isDragging = space.id === draggedSpaceId;
            const spacePaneIds = stations
              .filter(station => station.workspaceId === space.id)
              .flatMap(station => layoutBounds(station.layout).panes.map(({ pane }) => pane.node.id));
            const spaceStatus = rollupAgentStatus(spacePaneIds, sessions);
            // shell commands still running (a dev server, a build…) in panes that are not an agent
            const processes = spacePaneIds.filter(id => runningCommands[id] && !sessions[id]).length;
            const activity = [
              spaceStatus && spaceStatus !== "idle" ? t(STATUS_SECTION_LABELS[spaceStatus]) : "",
              processes ? t(processes === 1 ? "1 proceso en marcha" : "{count} procesos en marcha", { count: processes }) : "",
            ].filter(Boolean).join(" · ");
            return <button
              type="button"
              key={space.id}
              data-space-index={idx}
              data-space-id={space.id}
              className={`terminal-nav-row ${isDragging ? "is-dragging" : ""}`}
              aria-current={activeId === space.id ? "page" : undefined}
              title={collapsed ? `${space.name}${activity ? `\n${activity}` : ""}` : `${space.name}\n${space.rootPath} · ${t("Arrastra para reorganizar")}${activity ? `\n${activity}` : ""}`}
              onMouseDown={(e) => handleSpaceMouseDown(e, space.id)}
              onClick={() => {
                if (isDraggingSpaceRef.current) return;
                selectSpace(space.id);
              }}
              onContextMenu={event => {
                event.preventDefault();
                setContext({ id: space.id, x: event.clientX, y: event.clientY, rect: event.currentTarget.getBoundingClientRect() });
              }}
            >
              <span className="terminal-nav-space-avatar-wrap">
                <span className="terminal-nav-space-avatar" style={{ backgroundColor: workspaceIconColor(space.id, space.iconColor) ?? "transparent", color: workspaceIconForeground(workspaceIconColor(space.id, space.iconColor)) }}>{space.icon && space.icon !== "terminal" ? renderWorkspaceIcon(space.icon, isCustomWorkspaceIcon(space.icon) ? "w-full h-full" : "w-[22px] h-[22px]", "cover") : space.name.trim().charAt(0).toLocaleUpperCase() || "T"}</span>
                {collapsed && spaceStatus && spaceStatus !== "idle" && <span className={`terminal-nav-collapsed-dot is-${spaceStatus}`} aria-label={t(STATUS_SECTION_LABELS[spaceStatus])} />}
                {collapsed && processes > 0 && <span className="terminal-nav-process-dot is-corner" aria-label={t("Proceso en marcha")} />}
              </span>
              {!collapsed && <span className="terminal-nav-row-name">{space.name}</span>}
              {!collapsed && processes > 0 && <span className="terminal-nav-process-dot" title={activity} aria-label={t("Proceso en marcha")} />}
              {!collapsed && spaceStatus && spaceStatus !== "idle" && <AgentStatusBadge status={spaceStatus} compact />}
            </button>;
          })}
          {!collapsed && !visibleSpaces.length && <p className="terminal-nav-empty">{t(needle ? "Sin coincidencias" : "Crea un espacio para empezar")}</p>}
        </nav>
      </section>
      <section className="terminal-nav-agents" aria-label={t("Agentes")}>
        <div className="terminal-nav-section-heading">{!collapsed && <span>{t("Agentes")}</span>}{waiting > 0 && <button type="button" className="terminal-nav-attention" title={t("Ir al siguiente agente que te necesita")} aria-label={t("Ir al siguiente agente que te necesita")} onClick={() => revealNextAgentNeedingAttention(stations.find(station => station.id === activeStations[activeId])?.activePaneId)}><BellRing size={13} />{!collapsed && <span>{waiting}</span>}</button>}<button type="button" className="terminal-nav-icon" title={t(recentFirst ? "Ordenar por espacio" : "Ordenar por actividad reciente")} aria-label={t(recentFirst ? "Ordenar por espacio" : "Ordenar por actividad reciente")} aria-pressed={!recentFirst} onClick={() => setRecentFirst(!recentFirst)}><Clock3 size={17} /></button></div>
        <div className="terminal-nav-list">
          {agents.map((agent, index) => {
            const selected = activeId === agent.space.id && activeStations[agent.space.id] === agent.station.id && agent.station.activePaneId === agent.pane.id;
            const title = agent.pane.config.terminalCustomTitle && agent.pane.title !== "Terminal" ? agent.pane.title : agent.name;
            const prev = agents[index - 1];
            const pinned = !!agent.pane.config.agentPinned;
            const showPinnedGroup = !collapsed && pinned && index === 0;
            const showPriorityGroup = !collapsed && !pinned && recentFirst && (prev?.status !== agent.status || !!prev?.pane.config.agentPinned);
            const showSpaceGroup = !collapsed && !pinned && !recentFirst && (prev?.space.id !== agent.space.id || !!prev?.pane.config.agentPinned);
            return <Fragment key={agent.pane.id}>
              {showPinnedGroup && <div className="terminal-nav-group-label">{t("Fijados")} <span>{agents.filter(item => item.pane.config.agentPinned).length}</span></div>}
              {showPriorityGroup && (
                <div className={`terminal-nav-group-label is-${agent.status}`}>
                  {t(STATUS_SECTION_LABELS[agent.status])} <span>{agents.filter(item => item.status === agent.status && !item.pane.config.agentPinned).length}</span>
                </div>
              )}
              {showSpaceGroup && <div className="terminal-nav-group-label">{agent.space.name} <span>{agents.filter(item => item.space.id === agent.space.id && !item.pane.config.agentPinned).length}</span></div>}
              <button type="button" className={`terminal-nav-row terminal-nav-agent-row is-${agent.status}`} aria-current={selected ? "true" : undefined} title={`${title} · ${agent.name} · ${agent.space.name}${agent.station.parked ? ` · ${t("Aparcada")}` : ""}`} onClick={() => revealTerminalPane(agent.pane.id)}
              onContextMenu={(event) => { event.preventDefault(); setAgentMenu({ paneId: agent.pane.id, stationId: agent.station.id, x: event.clientX, y: event.clientY }); }}>
              <span className="terminal-nav-agent-icon-wrap">
                {hasCliAgentMark(agent.id) || AGENT_ICONS[agent.id] ? (
                  <CliAgentIcon
                    id={agent.id}
                    icon={AGENT_ICONS[agent.id]}
                    mood={AGENT_MOODS[agent.status]}
                    className={isClaudeCode(agent.id) ? "terminal-nav-agent-icon" : "h-[22px] w-[22px] terminal-nav-agent-icon"}
                  />
                ) : (
                  <Terminal size={22} className="terminal-nav-agent-icon" />
                )}
                {collapsed && agent.status !== "idle" && <span className={`terminal-nav-collapsed-dot is-${agent.status}`} />}
              </span>
              {!collapsed && <>
                <span className="terminal-nav-row-name">{title}</span>
                {pinned && <Pin size={11} className="terminal-nav-pin" aria-label={t("Fijado")} />}
                {agent.station.parked && <Archive size={11} className="terminal-nav-pin" aria-label={t("Aparcada")} />}
                <span className="terminal-nav-age">{terminalAgentDuration(agent.since, now)}</span>
                <AgentStatusBadge status={agent.status} compact={recentFirst} />
              </>}
            </button></Fragment>;
          })}
          {!collapsed && !agents.length && <p className="terminal-nav-empty">{t(needle ? "Sin coincidencias" : "Los agentes CLI aparecerán al abrirlos en una terminal.")}</p>}
        </div>
      </section>
    </aside>
    {creating && <Modal title={t("Nuevo espacio")} onClose={() => { setCreating(false); setPicking(false); }} onSubmit={event => {
      event.preventDefault();
      if (!name.trim() || !path.trim()) return;
      useWorkspaceStore.getState().createWorkspace(name.trim(), path.trim(), "terminal", { empty: true, kind: "terminal" });
      const id = useWorkspaceStore.getState().activeWorkspaceId;
      useTerminalViewStore.getState().add(id, { cwd: path.trim(), shell: defaultShell });
      setCreating(false);
    }} footer={<><Button onClick={() => setCreating(false)}>{t("Cancelar")}</Button><Button variant="primary" type="submit" disabled={!name.trim() || !path.trim()}>{t("Crear espacio")}</Button></>}>
      <label className="terminal-nav-field"><span>{t("Nombre del espacio")}</span><TextInput autoFocus value={name} onChange={event => setName(event.target.value)} placeholder={t("Nombre del espacio")} /></label>
      <label className="terminal-nav-field"><span>{t("Carpeta del proyecto")}</span><div className="flex gap-2"><TextInput value={path} onChange={event => setPath(event.target.value)} placeholder="D:\\proyecto" /><Button type="button" aria-label={t("Elegir carpeta")} onClick={() => setPicking(true)}><FolderOpen size={15} /></Button></div></label>
    </Modal>}
    <DirectoryPickerModal open={picking && creating} initialPath={path} onSelect={value => { setPath(value); setPicking(false); }} onClose={() => setPicking(false)} />
    {agentMenu && (() => {
      const station = stations.find(item => item.id === agentMenu.stationId);
      const pane = station && layoutBounds(station.layout).panes.find(({ pane }) => pane.node.id === agentMenu.paneId)?.pane.node;
      if (!station || !pane) return null;
      const pinned = !!pane.config.agentPinned;
      return <TabContextMenu x={agentMenu.x} y={agentMenu.y} onClose={() => setAgentMenu(null)}>
        <TabMenuItem icon={pinned ? <PinOff size={14} /> : <Pin size={14} />} label={t(pinned ? "Quitar de fijados" : "Fijar arriba")} onClick={() => { useTerminalViewStore.getState().updateConfig(pane.id, { agentPinned: pinned ? undefined : true }); setAgentMenu(null); }} />
        <TabMenuItem icon={<FileDiff size={14} />} label={t("Ver cambios del agente")} onClick={() => { openTurnReview(pane.id); setAgentMenu(null); }} />
        <TabMenuItem icon={<ShieldCheck size={14} />} label={t("Comprobar y revisar al terminar…")} onClick={() => { openPanePilot(pane.id); setAgentMenu(null); }} />
        <TabMenuItem icon={<ArrowRightLeft size={14} />} label={t("Pasar la tarea a otro agente…")} onClick={() => { requestHandoff(pane.id); setAgentMenu(null); }} />
        {!station.parked && <TabMenuItem icon={<Archive size={14} />} label={t("Aparcar pestaña")} onClick={() => { layoutBounds(station.layout).panes.forEach(({ pane }) => useTerminalAgentStore.getState().markSeen(pane.node.id)); useTerminalViewStore.getState().park(station.id); setAgentMenu(null); }} />}
      </TabContextMenu>;
    })()}
    {context && (() => {
      const targetSpace = spaces.find(space => space.id === context.id);
      const targetIdx = targetSpace ? visibleSpaces.indexOf(targetSpace) : -1;
      return <TabContextMenu x={context.x} y={context.y} onClose={() => setContext(null)}>
        <TabMenuItem icon={<Terminal size={14} />} label={t("Renombrar y cambiar icono")} onClick={() => { setRenaming({ id: context.id, rect: context.rect }); setContext(null); }} />
        <TabMenuItem icon={<Palette size={14} />} label={t("Color del icono")} onClick={() => { setColoring({ id: context.id, rect: context.rect }); setContext(null); }} />
        {visibleSpaces.length > 1 && targetIdx >= 0 && (
          <>
            <TabMenuItem
              icon={<ChevronUp className="w-3.5 h-3.5 text-neutral-400" />}
              label={t("Mover hacia arriba")}
              disabled={targetIdx <= 0}
              onClick={() => {
                if (targetIdx > 0) reorderVisibleSpaces(targetIdx, targetIdx - 1);
                setContext(null);
              }}
            />
            <TabMenuItem
              icon={<ChevronDown className="w-3.5 h-3.5 text-neutral-400" />}
              label={t("Mover hacia abajo")}
              disabled={targetIdx >= visibleSpaces.length - 1}
              onClick={() => {
                if (targetIdx < visibleSpaces.length - 1) reorderVisibleSpaces(targetIdx, targetIdx + 1);
                setContext(null);
              }}
            />
          </>
        )}
        <TabMenuItem danger icon={<Trash2 size={14} />} label={t("Eliminar espacio")} onClick={() => { const id = context.id; setContext(null); void useWorkspaceStore.getState().deleteWorkspace(id); }} />
      </TabContextMenu>;
    })()}
    {coloring && (() => {
      const space = spaces.find(space => space.id === coloring.id);
      return space ? <WorkspaceIconColorPopover key={space.id} workspace={space} anchor={coloring.rect} onSave={color => useWorkspaceStore.getState().updateWorkspaceIconColor(space.id, color)} onClose={() => setColoring(null)} /> : null;
    })()}
    {renaming && (() => {
      const space = spaces.find(space => space.id === renaming.id);
      return space ? <EditNameIconPopover anchor={renaming.rect} label={t("Nombre del espacio")} placeholder={t("Nombre del espacio")} name={space.name} icon={space.icon ?? "terminal"} onSave={(value, icon) => { useWorkspaceStore.getState().renameWorkspace(space.id, value); if (icon) useWorkspaceStore.getState().updateWorkspaceIcon(space.id, icon); }} onClose={() => setRenaming(null)} /> : null;
    })()}
  </>;
}
