// Live check of the marketplace's remote MCP servers, with no account and no credential.
// It reads public metadata only: it never registers an OAuth client and never sends a key.
// Usage: node scripts/mcpCatalogSmoke.mjs [--only slug,slug] [--file candidates.json]
// A candidates file is a JSON array of { slug, url, auth: "none" | "link" }.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { integrations } from '../marketplace/integrations.mjs';

const project = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const argv = process.argv.slice(2);
const arg = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const only = arg('--only')?.split(',').filter(Boolean);
const fromCatalog = () => integrations.flatMap(item => item.apps.filter(app => app.server.transport === 'http').map(app => {
  const auth = app.server.auth || [];
  return { slug: item.slug, url: app.server.url, auth: auth.length === 0 ? 'none' : auth.some(a => a.kind === 'link') ? 'link' : auth[0].kind };
}));
let targets = arg('--file') ? JSON.parse(fs.readFileSync(arg('--file'), 'utf8')) : fromCatalog();
if (only) targets = targets.filter(t => only.includes(t.slug));

const TIMEOUT = 15000;
const initialize = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'maquina-catalog-check', version: '1.0.0' } } });
async function request(url, init = {}) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT), ...init });
  const text = await response.text().catch(() => '');
  return { status: response.status, headers: response.headers, text };
}
async function json(url) {
  try {
    const r = await request(url, { headers: { Accept: 'application/json' } });
    if (r.status !== 200) return null;
    const value = JSON.parse(r.text);
    return value && typeof value === 'object' ? value : null;
  } catch { return null; }
}
const publicHttps = value => { try { const u = new URL(value); return u.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|\[)/.test(u.hostname); } catch { return false; } };
function wellKnown(base, suffix) {
  const u = new URL(base); const tail = u.pathname.replace(/\/$/, '');
  return [`${u.origin}/.well-known/${suffix}${tail}`, ...(tail ? [`${u.origin}/.well-known/${suffix}`] : [])];
}
async function authServerMetadata(issuer) {
  const u = new URL(issuer); const tail = u.pathname.replace(/\/$/, '');
  const candidates = [`${u.origin}/.well-known/oauth-authorization-server${tail}`, `${u.origin}/.well-known/openid-configuration${tail}`];
  if (tail) candidates.push(`${u.origin}${tail}/.well-known/openid-configuration`, `${u.origin}/.well-known/oauth-authorization-server`);
  for (const url of candidates) { const meta = await json(url); if (meta?.authorization_endpoint && meta?.token_endpoint) return meta; }
  return null;
}
async function check(target) {
  const result = { slug: target.slug, url: target.url, auth: target.auth };
  if (target.auth !== 'none' && target.auth !== 'link') return { ...result, ok: true, skipped: true, reason: 'necesita una clave o el equipo del usuario' };
  let first;
  // One retry: some hosts drop the first connection when several checks start at once.
  for (let attempt = 0; attempt < 2 && !first; attempt++) {
    try {
      first = await request(target.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' }, body: initialize });
    } catch (error) { if (attempt) return { ...result, ok: false, reason: `sin respuesta: ${error.cause?.code || error.name}` }; }
  }
  result.status = first.status;
  if (target.auth === 'none') {
    const ok = first.status === 200 && /"result"/.test(first.text) && /"protocolVersion"/.test(first.text);
    return { ...result, ok, reason: ok ? 'initialize sin credenciales' : `initialize devolvió ${first.status}` };
  }
  if (first.status !== 401) return { ...result, ok: false, reason: `se esperaba 401 y llegó ${first.status}` };
  const challenge = first.headers.get('www-authenticate') || '';
  if (!/bearer/i.test(challenge)) result.note = 'sin reto Bearer';
  const hinted = challenge.match(/resource_metadata="?([^",\s]+)"?/i)?.[1];
  let resource = null;
  for (const url of [hinted, ...wellKnown(target.url, 'oauth-protected-resource')].filter(Boolean)) { resource = await json(url); if (resource) break; }
  const issuer = resource?.authorization_servers?.[0] || (resource ? null : new URL(target.url).origin);
  if (!issuer) return { ...result, ok: false, reason: 'los metadatos del recurso no nombran un servidor de autorización' };
  result.issuer = issuer; result.resourceMetadata = Boolean(resource);
  const meta = await authServerMetadata(issuer);
  if (!meta) return { ...result, ok: false, reason: 'sin metadatos del servidor de autorización' };
  const endpoints = [meta.authorization_endpoint, meta.token_endpoint, meta.registration_endpoint].filter(Boolean);
  if (!endpoints.every(publicHttps)) return { ...result, ok: false, reason: 'endpoints OAuth no públicos o sin https' };
  const pkce = (meta.code_challenge_methods_supported || []).includes('S256');
  const code = !meta.response_types_supported || meta.response_types_supported.includes('code');
  result.registration = Boolean(meta.registration_endpoint); result.cimd = meta.client_id_metadata_document_supported === true;
  if (!code) return { ...result, ok: false, reason: 'no admite response_type=code' };
  if (!pkce) result.note = [result.note, 'no anuncia S256'].filter(Boolean).join('; ');
  // Maquina's bridge registers itself through dynamic client registration. A server that only accepts a
  // client metadata document would need a hosted Maquina document, which the app does not publish.
  if (!result.registration) return { ...result, ok: false, reason: result.cimd ? 'solo acepta documento de cliente (CIMD), sin registro dinámico' : 'sin registro dinámico de clientes' };
  return { ...result, ok: true, reason: 'OAuth con registro dinámico' };
}

const results = [];
let index = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (index < targets.length) { const t = targets[index++]; results.push(await check(t)); }
}));
results.sort((a, b) => a.slug.localeCompare(b.slug));
const out = path.join(project, '.tmp', 'mcp-catalog-smoke.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(results, null, 2) + '\n');
const failed = results.filter(r => !r.ok);
for (const r of failed) console.log(`FALLA ${r.slug}: ${r.reason} (${r.url})`);
console.log(`${results.length - failed.length}/${results.length} servidores superan la comprobación. Informe: ${path.relative(project, out)}`);
process.exitCode = failed.length ? 1 : 0;
