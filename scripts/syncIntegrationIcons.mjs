// Download each marketplace integration's icon from the provider into public/integrations/apps/<slug>.<ext>.
// The catalog build uses the local copy when it exists, so the marketplace shows icons offline.
// Usage: node scripts/syncIntegrationIcons.mjs [--force] [--only slug,slug]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { integrations } from '../marketplace/integrations.mjs';

const project = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const dir = path.join(project, 'public/integrations/apps');
const argv = process.argv.slice(2);
const force = argv.includes('--force');
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const MAX = 3 * 1024 * 1024; // Raw download limit; raster icons are shrunk below.
fs.mkdirSync(dir, { recursive: true });

function kind(bytes, type) {
  const head = bytes.subarray(0, 16);
  if (head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpg';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (head.toString('latin1', 0, 3) === 'GIF') return 'gif';
  if (head[0] === 0 && head[1] === 0 && head[2] === 1 && head[3] === 0) return 'ico';
  const text = bytes.subarray(0, 2000).toString('utf8').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg\b/i.test(text) || (/svg/.test(type) && /<svg\b/i.test(text))) return 'svg';
  return null;
}
const safeSvg = svg => !/<script|<foreignObject|\son\w+\s*=|javascript:|<!doctype html/i.test(svg);
function candidates(item) {
  const site = item.websiteUrl || new URL(item.sourceUrl).origin;
  return [...new Set([item.iconUrl, `${new URL(site).origin}/apple-touch-icon.png`, `${new URL(site).origin}/favicon.ico`].filter(u => u && /^https:\/\//.test(u)))];
}
async function fetchIcon(url) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', Accept: 'image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon;q=0.9' } });
  if (!response.ok) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX) return null;
  const ext = kind(bytes, response.headers.get('content-type') || '');
  if (!ext || (ext === 'svg' && !safeSvg(bytes.toString('utf8')))) return null;
  return { bytes, ext };
}
const existing = slug => fs.readdirSync(dir).find(name => name.replace(/\.[a-z]+$/, '') === slug);
const failures = [];
let index = 0, saved = 0;
const items = integrations.filter(item => !only || only.includes(item.slug));
await Promise.all(Array.from({ length: 6 }, async () => {
  while (index < items.length) {
    const item = items[index++];
    if (!force && existing(item.slug)) continue;
    let icon = null;
    for (const url of candidates(item)) { try { icon = await fetchIcon(url); } catch { icon = null; } if (icon) break; }
    if (!icon) { failures.push(item.slug); continue; }
    const old = existing(item.slug); if (old) fs.rmSync(path.join(dir, old));
    fs.writeFileSync(path.join(dir, `${item.slug}.${icon.ext}`), icon.bytes); saved++;
  }
}));
// Raster icons are shrunk to 96 px PNG when Python with Pillow is available (the catalog shows them at 28-46 px).
const shrink = String.raw`
import sys, os
from PIL import Image
d = sys.argv[1]
for n in os.listdir(d):
    b, e = os.path.splitext(n)
    if e == '.svg': continue
    p = os.path.join(d, n)
    try:
        im = Image.open(p)
        if e == '.ico' and hasattr(im, 'ico'): im = im.ico.getimage(max(im.ico.sizes()))
        im = im.convert('RGBA')
        if max(im.size) > 96: im.thumbnail((96, 96), Image.LANCZOS)
        out = os.path.join(d, b + '.png')
        im.save(out, optimize=True)
        if out != p: os.remove(p)
    except Exception as err:
        print('No se pudo convertir', n, err)
`;
const python = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c', shrink, dir], { encoding: 'utf8' });
if (python.status !== 0) console.log('Python con Pillow no está disponible: los iconos se guardan sin reducir.');
else if (python.stdout.trim()) console.log(python.stdout.trim());
console.log(`Iconos guardados: ${saved}. Sin icono: ${failures.length ? failures.sort().join(', ') : 'ninguno'}`);
