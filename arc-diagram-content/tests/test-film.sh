#!/usr/bin/env bash
# Builds the example film from its Mermaid sources with a made-up recording, then lints the
# project HyperFrames would render. Proves the pinned packages and the parts.json arc-diagram
# writes still work together. arc-diagram's own tests check the parts of every diagram type.
# No voice, browser or render.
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
