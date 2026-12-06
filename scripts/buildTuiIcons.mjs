#!/usr/bin/env node
// Builds src/tui-icons.css: a pixel-art version of every lucide icon the app imports, for the TUI interface style.
//
// Each icon is redrawn on an 11x11 grid and shown 25% larger, so its pixels are as big as Departure Mono's. The grid is odd so it
// has a centre column and row: symmetric icons stay symmetric. Strokes become one-pixel lines (diagonals and curves
// as single-pixel staircases, real corners kept), rectangles square pixel boxes, tiny dots one pixel. Chrome measures
// the outlines (getPointAtLength), so arcs and curves need no hand-written geometry.
//
//   node scripts/buildTuiIcons.mjs           regenerate (needs Chrome)
//   node scripts/buildTuiIcons.mjs --check   fail when an imported icon has no pixel version (no Chrome needed)

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const LUCIDE = join(ROOT, "node_modules/lucide-react/dist/esm");
const OUT = join(ROOT, "src/tui-icons.css");
const GRID = 11;
/** icons are drawn this much larger in TUI (without moving the layout) so each pixel matches a Departure Mono pixel */
const SCALE = 1.25;

/** every name imported from "lucide-react" anywhere in src */
function importedNames() {
  const names = new Set();
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(tsx?|jsx?)$/.test(entry)) {
        const source = readFileSync(path, "utf8");
        for (const match of source.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']lucide-react["']/g)) {
          for (const part of match[1].split(",")) {
            const name = part.replace(/^\s*type\s+/, "").split(/\s+as\s+/)[0].trim();
            if (/^[A-Z]/.test(name) && !/^(LucideIcon|LucideProps|IconNode)$/.test(name)) names.add(name);
          }
        }
      }
    }
  };
  walk(join(ROOT, "src"));
  return names;
}

/** export name -> icon file, from lucide-react's own export list */
function exportFiles() {
  const map = new Map();
  const index = readFileSync(join(LUCIDE, "lucide-react.js"), "utf8");
  for (const match of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.js'/g)) {
    for (const part of match[1].split(",")) {
      const alias = part.split(/\s+as\s+/)[1]?.trim();
      if (alias) map.set(alias, match[2]);
    }
  }
  return map;
}

/** CLI marks (usage rings and other single-colour marks) are drawn on a coarser grid: in the 12px ring logo each pixel is
 *  2px, as big as the ring's own pixels (PixelQuotaRing). */
const MARK_GRID = 9;

/** the single-colour CLI marks CliMonoIcon can show, by the key it writes in data-cli-mark (see monoMarkEntry) */
function monoMarks() {
  const out = [];
  const agents = join(ROOT, "src/assets/agents");
  for (const file of readdirSync(agents).filter((name) => name.endsWith(".svg"))) {
    out.push({ key: file.slice(0, -4), svg: readFileSync(join(agents, file), "utf8") });
  }
  const brands = join(ROOT, "src/assets/cli-brands");
  for (const file of readdirSync(brands).filter((name) => name.endsWith(".svg"))) {
    const svg = readFileSync(join(brands, file), "utf8");
    if (/currentColor/.test(svg) && !/fill="(?!currentColor|none)[^"]+"|gradient/i.test(svg)) out.push({ key: `brand-${file.slice(0, -4)}`, svg });
  }
  return out;
}

const toKebab = (value) => value.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** the icons to draw: the lucide-<name> class the component renders, and its outline */
async function usedIcons() {
  const files = exportFiles();
  const byClass = new Map();
  const missing = [];
  for (const name of importedNames()) {
    const file = files.get(name);
    if (!file) { missing.push(name); continue; }
    const path = join(LUCIDE, "icons", `${file}.js`);
    const source = readFileSync(path, "utf8");
    const iconName = source.match(/createLucideIcon\("([^"]+)"/)?.[1];
    if (!iconName) { missing.push(name); continue; }
    const { __iconNode } = await import(pathToFileURL(path).href);
    byClass.set(`lucide-${toKebab(iconName)}`, __iconNode.map(([tag, attrs]) => {
      const { key: _key, ...rest } = attrs;
      return [tag, rest];
    }));
  }
  if (missing.length) console.warn(`not lucide icons (skipped): ${missing.join(", ")}`);
  return byClass;
}

if (process.argv.includes("--check")) {
  const css = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  const absent = [...(await usedIcons()).keys()].filter((cls) => !css.includes(`.${cls}{`))
    .concat(monoMarks().map(({ key }) => `[data-cli-mark="${key}"]`).filter((rule) => !css.includes(`${rule}{`)));
  if (absent.length) {
    console.error(`src/tui-icons.css lacks ${absent.length} icon(s): ${absent.join(", ")}\nRun: node scripts/buildTuiIcons.mjs`);
    process.exit(1);
  }
  console.log("tui icons: every imported lucide icon and CLI mark has a pixel version");
  process.exit(0);
}

// ---------------------------------------------------------------- rasterising, inside Chrome

/** runs in the page: icons [{cls, nodes}] -> {cls: [[x, y], ...]} */
function rasterise(icons, grid) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  document.body.append(svg);
  // an odd grid has a centre column and row, so the mapping is mirror-symmetric: c and 24 - c land on mirrored cells
  const at = (c) => Math.min(grid - 1, Math.max(0, Math.floor((c * grid) / 24)));
  const cellOf = (x, y) => [at(x), at(y)];
  const adj4 = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
  const diag = (a, b) => Math.abs(a[0] - b[0]) === 1 && Math.abs(a[1] - b[1]) === 1;
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const step = (a, b) => [b[0] - a[0], b[1] - a[1]];

  /** how many steps the run keeps going in direction d, starting at index i and walking by dir (+1 / -1) */
  const straight = (run, i, d, dir) => {
    let n = 0;
    for (let j = i; j + dir >= 0 && j + dir < run.length; j += dir) {
      const s = dir > 0 ? step(run[j], run[j + 1]) : step(run[j - 1], run[j]);
      if (s[0] !== d[0] || s[1] !== d[1]) break;
      n++;
    }
    return n;
  };

  /** one-pixel lines: drop the elbow of an L made by a diagonal or curve, keep it where two straight edges meet */
  const pixelPerfect = (run) => {
    const out = [];
    for (let i = 0; i < run.length; i++) {
      const b = run[i];
      const a = out[out.length - 1];
      const c = run[i + 1];
      if (a && c && adj4(a, b) && adj4(b, c) && diag(a, c)) {
        const into = step(a, b);
        const away = step(b, c);
        const corner = straight(out, out.length - 1, into, -1) >= 2 && straight(run, i + 1, away, 1) >= 2;
        if (!corner) continue;
      }
      out.push(b);
    }
    return out;
  };

  const out = {};
  for (const { cls, nodes } of icons) {
    svg.replaceChildren();
    const on = new Set();
    const put = ([x, y]) => on.add(`${x},${y}`);
    for (const [tag, attrs] of nodes) {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.append(el);
      const num = (k, d = 0) => (attrs[k] === undefined ? d : Number(attrs[k]));
      const filled = attrs.fill && attrs.fill !== "none";
      // tiny dots: one pixel
      if ((tag === "circle" && num("r") <= 1.5) || (tag === "ellipse" && num("rx") <= 1.5 && num("ry") <= 1.5)) {
        put(cellOf(num("cx"), num("cy")));
        continue;
      }
      // circles: the classic midpoint circle, on the nearest cell centre with a whole-pixel radius
      if (tag === "circle") {
        const cx = Math.round((num("cx") * grid) / 24 - 0.5);
        const cy = Math.round((num("cy") * grid) / 24 - 0.5);
        const r = Math.max(1, Math.round((num("r") * grid) / 24));
        let x = r;
        let y = 0;
        let err = 1 - r;
        while (x >= y) {
          for (const [dx, dy] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) put([cx + dx, cy + dy]);
          y++;
          if (err < 0) err += 2 * y + 1;
          else { x--; err += 2 * (y - x) + 1; }
        }
        if (filled) for (let py = -r; py <= r; py++) for (let px = -r; px <= r; px++) if (px * px + py * py <= r * r) put([cx + px, cy + py]);
        continue;
      }
      // rectangles: a box of pixels with square corners, like an old system's window
      if (tag === "rect") {
        const [x0, y0] = cellOf(num("x"), num("y"));
        const [x1, y1] = cellOf(num("x") + num("width"), num("y") + num("height"));
        for (let x = x0; x <= x1; x++) { put([x, y0]); put([x, y1]); }
        for (let y = y0; y <= y1; y++) { put([x0, y]); put([x1, y]); }
        if (filled) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put([x, y]);
        continue;
      }
      if (filled) {
        for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
          const point = svg.createSVGPoint();
          point.x = ((x + 0.5) * 24) / grid;
          point.y = ((y + 0.5) * 24) / grid;
          if (el.isPointInFill(point)) put([x, y]);
        }
      }
      // outlines: sampled densely, as runs of 4-connected cells; a jump (the next subpath) starts a new run
      const length = el.getTotalLength();
      const steps = Math.max(8, Math.ceil(length / 0.03));
      let run = [];
      const flush = () => {
        for (const cell of pixelPerfect(run)) put(cell);
        run = [];
      };
      for (let i = 0; i <= steps; i++) {
        const p = el.getPointAtLength((length * i) / steps);
        const cell = cellOf(p.x, p.y);
        const last = run[run.length - 1];
        if (last && same(last, cell)) continue;
        if (last && !adj4(last, cell)) {
          if (diag(last, cell)) run.push([cell[0], last[1]]); // keep the run 4-connected; the elbow is dropped later
          else flush();
        }
        run.push(cell);
      }
      flush();
    }
    out[cls] = [...on].map((key) => key.split(",").map(Number));
  }
  svg.remove();
  return out;
}

/** runs in the page: filled marks [{key, svg}] -> {key: [[x, y], ...]}. Each cell is lit when enough of it is inked. */
async function rasteriseMarks(list, grid) {
  const sub = 12; // samples per cell side
  const size = grid * sub;
  const out = {};
  for (const { key, svg } of list) {
    const src = svg.replace(/<\?xml[^>]*\?>/g, "").replace(/currentColor/g, "#000")
      .replace(/<svg\b([^>]*)>/i, (_, attrs) => {
        const kept = attrs.replace(/\s(width|height|style)="[^"]*"/g, "");
        const ns = /xmlns=/.test(kept) ? "" : ' xmlns="http://www.w3.org/2000/svg"';
        return `<svg${kept}${ns} width="${size}" height="${size}">`;
      });
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(src);
    try {
      await image.decode();
    } catch {
      out[key] = { error: "cannot decode" };
      continue;
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const coverage = [];
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
      let ink = 0;
      for (let sy = 0; sy < sub; sy++) for (let sx = 0; sx < sub; sx++) ink += data[((y * sub + sy) * size + x * sub + sx) * 4 + 3];
      coverage.push([x, y, ink / (sub * sub * 255)]);
    }
    // thin strokes cover little of a coarse cell: lower the bar until the mark keeps most of its ink
    let cells = [];
    for (const bar of [0.5, 0.4, 0.3, 0.2, 0.12]) {
      cells = coverage.filter(([, , c]) => c >= bar);
      const kept = cells.reduce((sum, [, , c]) => sum + c, 0);
      const total = coverage.reduce((sum, [, , c]) => sum + c, 0);
      if (total === 0 || kept / total >= 0.6) break;
    }
    out[key] = cells.map(([x, y]) => [x, y]);
  }
  return out;
}

// ---------------------------------------------------------------- Chrome over CDP

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("Chrome or Edge not found (set CHROME_PATH)");
  return found;
}

async function inChrome(fn, ...args) {
  const profile = mkdtempSync(join(tmpdir(), "tui-icons-"));
  const port = 9400 + Math.floor(Math.random() * 400);
  const chrome = spawn(findChrome(), ["--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  try {
    let targets;
    for (let i = 0; i < 100 && !targets; i++) {
      try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    const page = targets?.find((t) => t.type === "page");
    if (!page) throw new Error("Chrome did not open a page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener("open", r); ws.addEventListener("error", j); });
    const reply = await new Promise((r) => {
      ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id === 1) r(m); });
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: {
        expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true,
      } }));
    });
    ws.close();
    if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? "rasterise failed");
    return reply.result.result.value;
  } finally {
    chrome.kill();
    await new Promise((r) => setTimeout(r, 300));
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold it */ }
  }
}

// ---------------------------------------------------------------- CSS

/** cells -> one path of row runs, in grid units */
function pathOf(cells) {
  const rows = new Map();
  for (const [x, y] of cells) rows.set(y, [...(rows.get(y) ?? []), x]);
  let d = "";
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = rows.get(y).sort((a, b) => a - b);
    for (let i = 0; i < xs.length;) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
      d += `M${xs[i]} ${y}h${j - i + 1}v1h-${j - i + 1}z`;
      i = j + 1;
    }
  }
  return d;
}

const icons = await usedIcons();
const drawn = await inChrome(rasterise, [...icons].map(([cls, nodes]) => ({ cls, nodes })), GRID);
const marks = monoMarks();
const drawnMarks = await inChrome(rasteriseMarks, marks, MARK_GRID);
for (const [key, value] of Object.entries(drawnMarks)) {
  if (!Array.isArray(value)) {
    console.warn(`CLI mark ${key}: ${value.error}, left as a vector`);
    delete drawnMarks[key];
  }
}
const classes = Object.keys(drawn).sort();
const selector = classes.map((cls) => `svg.${cls}`).join(",");
let css = `/* Generated by scripts/buildTuiIcons.mjs: do not edit. Pixel-art (${GRID}x${GRID}) versions of the lucide icons the app
   imports, shown only in the TUI interface style. Icons given their own fill (e.g. a filled star) keep the vector. */

:root[data-ui="tui"] :is(${selector}):not([fill]:not([fill="none"])) {
  background-color: currentColor;
  -webkit-mask: var(--tui-px) center / contain no-repeat;
  mask: var(--tui-px) center / contain no-repeat;
  scale: ${SCALE};
}

:root[data-ui="tui"] :is(${selector}):not([fill]:not([fill="none"])) > * {
  visibility: hidden;
}
`;
const markKeys = Object.keys(drawnMarks).sort();
const markSelector = markKeys.map((key) => `[data-cli-mark="${key}"]`).join(",");
css += `
/* single-colour CLI marks (CliMonoIcon: the usage rings' logos), ${MARK_GRID}x${MARK_GRID} */
:root[data-ui="tui"] :is(${markSelector}) {
  background-color: currentColor;
  -webkit-mask: var(--tui-px) center / contain no-repeat;
  mask: var(--tui-px) center / contain no-repeat;
}

:root[data-ui="tui"] :is(${markSelector}) > svg {
  visibility: hidden;
}
`;
const maskUrl = (cells, grid) => {
  const mask = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${grid} ${grid}' shape-rendering='crispEdges'><path d='${pathOf(cells)}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(mask).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/").replace(/%2C/g, ",")}")`;
};
for (const key of markKeys) css += `[data-cli-mark="${key}"]{--tui-px:${maskUrl(drawnMarks[key], MARK_GRID)}}\n`;
for (const cls of classes) {
  const mask = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${GRID} ${GRID}' shape-rendering='crispEdges'><path d='${pathOf(drawn[cls])}'/></svg>`;
  css += `.${cls}{--tui-px:url("data:image/svg+xml,${encodeURIComponent(mask).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/").replace(/%2C/g, ",")}")}\n`;
}
writeFileSync(OUT, css);
console.log(`tui icons: ${classes.length} icons + ${markKeys.length} CLI marks -> ${OUT} (${Math.round(css.length / 1024)} KB)`);
