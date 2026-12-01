#!/usr/bin/env python3
"""Unpacks JSON batches downloaded by fetch-dev-docs.js and fetch-rendered-pages.js into a doc cache.

usage: python3 -I unpack.py <downloads-dir> <cache-dir> [--since <unix-seconds>]

Developer pages ("/docs/platform/<set>/<path>.md") go to <cache-dir>/<set>/<path>.md, and llms
indexes to <cache-dir>/llms-<name>.txt. Rendered pages ("https://<host>/...") go to
<cache-dir>/<host>/<name>.txt, with <cache-dir>/<host>/INDEX.tsv mapping file, URL and size.
"""
import glob
import json
import os
import re
import sys

args = sys.argv[1:]
if len(args) < 2:
	sys.exit(__doc__)
downloads, cache = args[0], args[1]
since = float(args[args.index('--since') + 1]) if '--since' in args else 0

dev = rendered = 0
index_rows = {}
for f in sorted(glob.glob(os.path.join(downloads, '**', '*'), recursive=True), key=os.path.getmtime):
	if not os.path.isfile(f) or os.path.getmtime(f) < since:
		continue
	try:
		with open(f, 'rb') as h:
			if h.read(1) != b'{':
				continue
		data = json.load(open(f))
	except (OSError, ValueError):
		continue
	if not isinstance(data, dict):
		continue
	for key, text in data.items():
		if not isinstance(text, str):
			continue
		if key.startswith('/docs/'):
			rel = key[len('/docs/'):]
			rel = rel[len('platform/'):] if rel.startswith('platform/') else rel
			out = os.path.join(cache, rel)
			dev += 1
		elif key.startswith('https://'):
			host = key.split('/')[2]
			m = re.search(r'[?&]id=([^&]+)', key)
			stem = m.group(1) if m else key.split('/', 3)[-1]
			name = re.sub(r'[^A-Za-z0-9._-]', '_', stem)[:150] + '.txt'
			cut = text.find('Did this article solve your issue')
			text = text[:cut] if cut > 0 else text
			out = os.path.join(cache, host, name)
			index_rows.setdefault(host, {})[name] = (key, len(text))
			rendered += 1
		else:
			continue
		os.makedirs(os.path.dirname(out), exist_ok=True)
		with open(out, 'w') as h:
			h.write(text)

for host, rows in index_rows.items():
	path = os.path.join(cache, host, 'INDEX.tsv')
	existing = {}
	if os.path.exists(path):
		for line in open(path).read().splitlines()[1:]:
			parts = line.split('\t')
			if len(parts) == 3:
				existing[parts[0]] = (parts[1], parts[2])
	for name, (url, size) in rows.items():
		existing[name] = (url, str(size) if size >= 1500 else f'{size} (empty or blocked)')
	with open(path, 'w') as h:
		h.write('file\turl\tchars\n')
		for name in sorted(existing):
			h.write(f'{name}\t{existing[name][0]}\t{existing[name][1]}\n')

print(f'{dev} developer pages and {rendered} rendered pages written to {cache}')
