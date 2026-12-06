import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { instantMotion } from "../../lib/instantMotion";

/**
 * The chat's navigation rail (it replaces the native scrollbar): a column of short dashes on the right edge, one per
 * message the user wrote, every 8px. Dashes already passed are brighter than those ahead, and the current one is
 * longer. The rail fades in when the pointer comes near; on it, the dashes grow like a fisheye around the pointer and
 * a glass card previews the message and the start of its answer. Clicking a dash brings that message to the top,
 * and the current mark glides there.
 *
 * Messages are found by `[data-chat-msg]` inside the scroll box; the user's carry `data-chat-user` (their text) and
 * `data-chat-reply` (the start of the answer).
 */

interface Dash {
  id: string;
  /** where its section starts, in px down the conversation */
  start: number;
  text: string;
  reply: string;
}

const STEP = 8;
const NEAR = 80;
const GLIDE_MS = 450;

const reduced = () => instantMotion();
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** how long each dash is: at rest, or while the pointer is on the rail (fisheye around the hovered one) */
function dashLength(i: number, current: number, hover: number | null, active: boolean): number {
  if (!active) return i === current ? 8 : 4;
  if (hover !== null) {
    const d = Math.abs(i - hover);
    if (d === 0) return 16;
    if (d === 1) return 12;
    if (d === 2) return 10;
  }
  return i === current ? 12 : 8;
}

/** the middle of a dash, in px from the top of the rail (the list may be scrolled) */
function railTopFor(list: HTMLDivElement | null, i: number): number {
  const el = list?.children[i] as HTMLElement | undefined;
  if (!list || !el) return 0;
  return list.offsetTop + el.offsetTop - list.scrollTop + el.offsetHeight / 2;
}

export const ChatTimeline: React.FC<{ scrollRef: React.RefObject<HTMLDivElement | null>; version: unknown }> = ({ scrollRef, version }) => {
  const railRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [dashes, setDashes] = useState<Dash[]>([]);
  const [scrollable, setScrollable] = useState(false);
  const [current, setCurrent] = useState(0);
  /** the shown mark while it glides after a jump (a fractional index) */
  const [shown, setShown] = useState<number | null>(null);
  const [near, setNear] = useState(false);
  const [onRail, setOnRail] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [focusIdx, setFocusIdx] = useState<number | null>(null);
  const [cardOpen, setCardOpen] = useState(true);
  /** a jump keeps its dash current until the user scrolls by themselves */
  const pinned = useRef<number | null>(null);
  const touchOnly = typeof window !== "undefined" && !!window.matchMedia?.("(hover: none)").matches;

  const measure = useCallback(() => {
    const box = scrollRef.current;
    if (!box) return;
    const boxTop = box.getBoundingClientRect().top;
    const next: Dash[] = [];
    box.querySelectorAll<HTMLElement>("[data-chat-user]").forEach((el) => {
      const text = el.dataset.chatUser ?? "";
      if (!text.trim()) return;
      next.push({ id: el.dataset.chatMsg ?? "", start: el.getBoundingClientRect().top - boxTop + box.scrollTop, text, reply: el.dataset.chatReply ?? "" });
    });
    setDashes(next);
    setScrollable(box.scrollHeight > box.clientHeight + 4);
  }, [scrollRef]);

  /** which dash the reading point is in: the top of the view at the top, the bottom of the content at the bottom */
  const readCurrent = useCallback(() => {
    const box = scrollRef.current;
    if (!box || pinned.current !== null) return;
    const max = box.scrollHeight - box.clientHeight;
    const frac = max > 0 ? box.scrollTop / max : 0;
    const point = box.scrollTop + box.clientHeight * frac;
    let idx = 0;
    dashes.forEach((d, i) => {
      if (d.start <= point + 1) idx = i;
    });
    setCurrent(idx);
  }, [scrollRef, dashes]);

  useLayoutEffect(() => {
    measure();
    const box = scrollRef.current;
    if (!box) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    return () => ro.disconnect();
  }, [measure, scrollRef, version]);

  useEffect(() => {
    readCurrent();
    const box = scrollRef.current;
    if (!box) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(readCurrent);
    };
    // the user scrolling by themselves releases a dash a jump pinned
    const release = () => {
      pinned.current = null;
    };
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]");
      if (!typing && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) release();
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("wheel", release, { passive: true });
    box.addEventListener("touchmove", release, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("wheel", release);
      box.removeEventListener("touchmove", release);
      window.removeEventListener("keydown", onKey);
    };
  }, [scrollRef, readCurrent]);

  // the dashes show when the pointer comes within 80px of the rail (inside the chat)
  useEffect(() => {
    if (touchOnly) return;
    const pane = scrollRef.current?.parentElement;
    if (!pane) return;
    const move = (e: PointerEvent) => {
      const r = railRef.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
      const dy = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      setNear(dx <= NEAR && dy <= NEAR);
    };
    const leave = () => setNear(false);
    pane.addEventListener("pointermove", move);
    pane.addEventListener("pointerleave", leave);
    return () => {
      pane.removeEventListener("pointermove", move);
      pane.removeEventListener("pointerleave", leave);
    };
  }, [scrollRef, touchOnly, scrollable]);

  const mark = shown !== null ? Math.round(shown) : current;

  // keep the current dash in view when the list is longer than the rail
  useEffect(() => {
    const list = listRef.current;
    const el = list?.children[mark] as HTMLElement | undefined;
    if (!list || !el) return;
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop;
    else if (el.offsetTop + STEP > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + STEP - list.clientHeight;
  }, [mark]);

  const jump = (i: number) => {
    const box = scrollRef.current;
    const d = dashes[i];
    if (!box || !d) return;
    const instant = reduced();
    const from = shown ?? current;
    pinned.current = i;
    setCurrent(i);
    box.scrollTo({ top: Math.max(0, d.start - 12), behavior: instant ? "auto" : "smooth" });
    if (instant || from === i) {
      setShown(null);
      return;
    }
    // the mark glides through the dashes in between
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / GLIDE_MS);
      setShown(from + (i - from) * easeInOutCubic(t));
      if (t < 1) requestAnimationFrame(tick);
      else setShown(null);
    };
    requestAnimationFrame(tick);
  };

  if (!scrollable || dashes.length < 2) return null;

  const active = onRail || focusIdx !== null;
  // always on screen (a little faint at rest, as in the user's OpenBot); coming near brings it to full strength
  const cardIdx = cardOpen ? (hover ?? focusIdx) : null;
  const card = cardIdx !== null ? dashes[cardIdx] : null;

  return (
    <div
      ref={railRef}
      role="navigation"
      aria-label="En este chat"
      className={`chat-rail ${touchOnly || near || active ? "is-near" : ""}`}
      onPointerLeave={() => {
        setOnRail(false);
        setHover(null);
      }}
    >
      <div ref={listRef} className="chat-rail-list no-scrollbar" onPointerEnter={() => setOnRail(true)}>
        {dashes.map((d, i) => {
          const len = dashLength(i, mark, hover, active);
          const tone = i === hover && active ? "is-hovered" : i === mark ? "is-current" : i < mark ? "is-passed" : "is-ahead";
          return (
            <button
              key={d.id}
              type="button"
              data-no-press=""
              aria-label={d.text}
              aria-current={i === mark ? "location" : undefined}
              onPointerEnter={() => {
                setOnRail(true);
                setHover(i);
                setCardOpen(true);
              }}
              onFocus={() => {
                setFocusIdx(i);
                setCardOpen(true);
              }}
              onBlur={() => setFocusIdx((f) => (f === i ? null : f))}
              onKeyDown={(e) => {
                if (e.key === "Escape") setCardOpen(false);
              }}
              onClick={() => jump(i)}
              className="chat-rail-hit"
            >
              <span className={`chat-rail-dash ${tone}`} style={{ width: len }} />
            </button>
          );
        })}
      </div>
      {card && cardIdx !== null && (
        <div key={card.id} aria-hidden className="chat-rail-card" style={{ top: railTopFor(listRef.current, cardIdx) }}>
          <p className="chat-rail-card-title">{card.text}</p>
          {card.reply && <p className="chat-rail-card-reply">{card.reply}</p>}
        </div>
      )}
    </div>
  );
};
