#!/usr/bin/env bash
# Builds the example film from its Mermaid sources with a made-up recording, then lints the
# project HyperFrames would render. Proves the pinned packages, the arc-diagram modules the
# probe reads, and every curated diagram type still work together. No voice, browser or render.
# Needs Node 24, ffmpeg, and the network for npm ci.
#
#   bash arc-diagram-content/tests/test-film.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
npm ci --no-audit --no-fund
(cd ../arc-diagram && npm ci --no-audit --no-fund)
film="$(mktemp -d)/order"
trap 'rm -rf "$(dirname "$film")"' EXIT
mkdir -p "$film" && cp -R example/order/storyboard.json example/order/charts "$film/"
node scripts/film.mjs charts "$film"

# Every type the skill says it films: each edge's ends are nodes, and all of it has a place.
for mmd in ../arc-diagram/examples/*.mmd; do
  (cd ../arc-diagram && node --input-type=module - "$PWD/examples/$(basename "$mmd")" arc light < ../arc-diagram-content/scripts/lib/chart-probe.mjs) > "$film/probe.json"
  node -e '
    const c = JSON.parse(require("fs").readFileSync(process.argv[1]));
    const bad = c.edges.filter((e) => !c.nodes[e.from] || !c.nodes[e.to] || !c.arrows[e.i]);
    if (!c.edges.length || bad.length) { console.log(process.argv[2], c.kind, "edges without a place:", JSON.stringify(bad)); process.exit(1); }
    require("fs").appendFileSync(process.argv[3], c.type + "\n");
    console.log("probed", c.kind, Object.keys(c.nodes).length, "nodes", c.edges.length, "edges");' "$film/probe.json" "$mmd" "$film/types"
done
# A type added to arc-diagram's registry must be filmed here too, so it can't arrive unnoticed.
(cd ../arc-diagram && node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const { CURATED_RENDERERS } = await import(`${process.cwd()}/src/diagrams/registry.ts`);
  const probed = new Set(readFileSync(process.argv[1], "utf8").split("\n"));
  // A renderer can be registered under more than one of the names Mermaid has for its type.
  const tried = new Set([...probed].map((t) => CURATED_RENDERERS.get(t)));
  const left = [...CURATED_RENDERERS].filter(([, r]) => !tried.has(r)).map(([t]) => t);
  if (left.length) { console.log("curated types no film was tried with:", left.join(", "), "- add an example to arc-diagram/examples and teach scripts/lib/chart-probe.mjs the type"); process.exit(1); }' "$film/types")

# A recording with a tone for each word, and the words where the tones are.
node --input-type=module - "$film" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const { parseSay } = await import(`${process.cwd()}/scripts/lib/storyboard.mjs`);
const film = process.argv[2], heard = [], rate = 24000; let t = 0.3;
for (const s of JSON.parse(readFileSync(`${film}/storyboard.json`)).scenes) { for (const text of parseSay(s.say).words) { heard.push({ text, start: t, end: t + 0.3 }); t += 0.36; } t += 0.6; }
const pcm = Buffer.alloc(Math.ceil(t * rate) * 2);
for (const w of heard) for (let i = Math.round(w.start * rate); i < w.end * rate; i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 20)), i * 2);
const head = Buffer.alloc(44); head.write("RIFF", 0); head.writeUInt32LE(36 + pcm.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(pcm.length, 40);
writeFileSync(`${film}/.work/voice.wav`, Buffer.concat([head, pcm])); writeFileSync(`${film}/.work/voice.json`, JSON.stringify({ heard }));
JS
node scripts/film.mjs build "$film" | tee "$film/build.log"
if grep -q warning "$film/build.log"; then echo "the example should build without warnings"; exit 1; fi
(cd "$film/.work/hf" && HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 "$OLDPWD/node_modules/.bin/hyperframes" lint --json > lint.json) || { cat "$film/.work/hf/lint.json"; exit 1; }
echo "PASS the example film builds and lints"
