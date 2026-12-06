import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const source = 'https://models.dev/api.json';
const previous = existsSync('src/data/providerCatalog.json') ? JSON.parse(await readFile('src/data/providerCatalog.json', 'utf8')) : [];
const data = JSON.parse(process.argv[2] ? await readFile(process.argv[2], 'utf8') : await (await fetch(source)).text());
const known = {
  openai: 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta', openrouter: 'https://openrouter.ai/api/v1',
  opencode: 'https://opencode.ai/inference/openai/v1', deepseek: 'https://api.deepseek.com',
  groq: 'https://api.groq.com/openai/v1', cerebras: 'https://api.cerebras.ai/v1',
  mistral: 'https://api.mistral.ai/v1', xai: 'https://api.x.ai/v1',
  togetherai: 'https://api.together.xyz/v1', deepinfra: 'https://api.deepinfra.com/v1/openai',
  perplexity: 'https://api.perplexity.ai', venice: 'https://api.venice.ai/api/v1',
  vercel: 'https://ai-gateway.vercel.sh/v1', aihubmix: 'https://aihubmix.com/v1', cohere: 'https://api.cohere.com/v2',
};
const sdkProtocol = npm => npm === '@ai-sdk/anthropic' ? 'messages' : npm === '@ai-sdk/google' ? 'generate-content'
  : npm === '@ai-sdk/cohere' ? 'cohere' : npm === '@ai-sdk/amazon-bedrock' ? 'bedrock'
  : npm === '@ai-sdk/google-vertex' ? 'vertex' : npm === '@ai-sdk/azure' ? 'azure'
  : ['@ai-sdk/openai-compatible', '@ai-sdk/openai', '@ai-sdk/groq', '@ai-sdk/cerebras', '@ai-sdk/deepinfra', '@ai-sdk/mistral', '@ai-sdk/xai', '@ai-sdk/togetherai', '@ai-sdk/perplexity', '@openrouter/ai-sdk-provider', '@ai-sdk/gateway', '@aihubmix/ai-sdk-provider', 'venice-ai-sdk-provider'].includes(npm) ? 'chat-completions' : 'compatible-endpoint';
await mkdir('src/data', { recursive: true });
await mkdir('public/integrations/providers', { recursive: true });
const providers = Object.values(data).map(p => {
  const id = p.id === 'google' ? 'gemini' : p.id;
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(id) || id.includes('..')) throw new Error(`Invalid provider ID ${id}`);
  const protocol = id === 'opencode' ? 'opencode' : sdkProtocol(p.npm);
  let baseUrl = known[id] || p.api || '';
  if (!/^https?:\/\//.test(baseUrl) || /[${}<>]/.test(baseUrl)) baseUrl = '';
  if (protocol === 'compatible-endpoint') baseUrl = '';
  return {
    id, name: id === 'gemini' ? 'Google Gemini' : p.name, protocol, baseUrl,
    docsUrl: p.doc || source, keyEnv: p.env || [], icon: '',
    models: Object.values(p.models || {}).filter(m => !m.modalities?.output || m.modalities.output.includes('text')).map(m => ({ id: m.id, name: m.name || m.id })),
    logoSource: previous.find(item => item.id === id)?.logoSource || `https://models.dev/logos/${p.id}.svg`,
  };
});
if (!providers.some(p => p.id === 'ollama')) providers.push({ id: 'ollama', name: 'Ollama (local)', protocol: 'chat-completions', baseUrl: 'http://localhost:11434/v1', docsUrl: 'https://docs.ollama.com/api/openai-compatibility', keyEnv: [], icon: '', models: [], logoSource: 'https://models.dev/logos/ollama.svg' });
const lm = providers.find(p => p.id === 'lmstudio');
if (lm) { lm.baseUrl = 'http://localhost:1234/v1'; lm.keyEnv = []; lm.name = 'LM Studio (local)'; }
const failures = [];
const fallbackHash = createHash('sha256').update(await (await fetch('https://models.dev/logos/invalid-not-a-provider.svg')).text()).digest('hex');
const sameFallback = svg => createHash('sha256').update(svg).digest('hex') === fallbackHash;
const iconAliases = { 'alibaba-token-plan-cn': 'alibaba', 'cline-pass': 'cline', 'sap-ai-core': 'sap', 'ollama': 'ollama' };
let index = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (index < providers.length) {
    const p = providers[index++];
    const file = `public/integrations/providers/${p.id}.svg`;
    try {
      if (!existsSync(file) || sameFallback(await readFile(file, 'utf8'))) {
        const candidates = [p.logoSource, `https://raw.githubusercontent.com/lobehub/lobe-icons/master/packages/static-svg/icons/${iconAliases[p.id] || p.id}.svg`];
        let found = false;
        for (const url of candidates) {
          const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
          if (!response.ok) continue;
          let svg = await response.text();
          // Cortecs publishes its brand as an inline SVG in its site header.
          if (p.id === 'cortecs' && new URL(url).hostname === 'cortecs.ai') {
            const header = svg.match(/<header\b[\s\S]*?<\/header>/i)?.[0];
            const inline = header?.match(/<svg\b[\s\S]*?<\/svg>/i)?.[0];
            if (inline) svg = inline.includes('xmlns=') ? inline : inline.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
          }
          if (!/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/.test(svg) || sameFallback(svg) || svg.length > 200000 || /<script|<foreignObject|\son\w+\s*=|javascript:/i.test(svg)) continue;
          await writeFile(file, svg); p.logoSource = url; found = true; break;
        }
        if (!found) throw new Error('No verified SVG mark found');
      }
      p.icon = `/integrations/providers/${p.id}.svg`;
    } catch (error) { failures.push({ id: p.id, error: String(error) }); }
  }
}));
providers.sort((a, b) => a.name.localeCompare(b.name));
await writeFile('src/data/providerCatalog.json', JSON.stringify(providers, null, 2) + '\n');
// The frontend only needs the first model of each provider (as a placeholder in Ajustes); the
// full model lists live in the Rust binary's own copy and in the live /models calls. Shipping a
// trimmed core keeps ~500 KB of model names out of the JS bundle.
await writeFile('src/data/provider-core.json', JSON.stringify(providers.map(({ models, ...rest }) => ({ ...rest, models: models.slice(0, 1) })), null, 2) + '\n');
await writeFile('public/integrations/provider-sources.json', JSON.stringify({ source, retrieved: new Date().toISOString().slice(0, 10), logoSource: 'https://models.dev/logos/{provider}.svg', providers: providers.map(({id,docsUrl,logoSource}) => ({id,docsUrl,logoSource})), missingIcons: failures }, null, 2) + '\n');
console.log(JSON.stringify({ providers: providers.length, icons: providers.filter(p => p.icon).length, directEndpoints: providers.filter(p => p.baseUrl).length, failures }, null, 2));
