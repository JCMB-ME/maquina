// Prebuilt pictures of every library bot (Open Bot Avatar engine) with its own colours, for pickers and lists.
// Run after adding a bot or changing how one looks:  node scripts/export-avatar-thumbs.mjs [id …]
import { mkdir, writeFile } from "node:fs/promises";
import { renderAvatarSvg } from "open-bot-avatar";
import { OBA_BOTS, OBA_DEFAULT_EYES } from "../src/lib/mascot/obaBots.ts";

const selected = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const bots = selected.length ? OBA_BOTS.filter((b) => selected.includes(b.id)) : OBA_BOTS;
const dir = new URL("../src/assets/avatar-thumbs/", import.meta.url);
await mkdir(dir, { recursive: true });
let count = 0;
for (const bot of bots) {
  // Pi Coding Agent uses its original SVG directly, preserving the supplied artwork.
  if (bot.id === "pi-coding-agent") continue;
  const svg = renderAvatarSvg(bot.def, {
    color: bot.color,
    eyeColor: bot.eyeLook?.color ?? OBA_DEFAULT_EYES,
    reducedMotion: true,
  });
  await writeFile(new URL(`${bot.id}.svg`, dir), svg);
  count++;
}
console.log(`${count} imágenes en src/assets/avatar-thumbs/`);
