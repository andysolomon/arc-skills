#!/usr/bin/env python3
"""Unpacks JSON batches downloaded by fetch-dev-docs.js and fetch-rendered-pages.js into a doc cache.

usage: python3 -I unpack.py <cache-dir> <batch-file> [<batch-file> ...]

Pass the exact files the browser saved: the downloads[].path entries that preview_open and
preview_navigate return. Developer pages ("/docs/platform/<set>/<path>.md") go to
<cache-dir>/<set>/<path>.md, and llms indexes to <cache-dir>/llms-<name>.txt. Rendered pages
("https://<host>/...") go to <cache-dir>/<host>/<name>.txt, with <cache-dir>/<host>/INDEX.tsv
mapping file, URL and size. A key that would write outside <cache-dir> is skipped and reported.
"""
import json
import os
import re
import sys

DEV_KEY = re.compile(r'/docs/(?:platform/)?((?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.(?:md|txt))')
HOST = re.compile(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.salesforce\.com')

args = sys.argv[1:]
if len(args) < 2:
	sys.exit(__doc__)
cache = os.path.realpath(args[0])
batches = args[1:]


def inside_cache(rel):
	"""Returns the absolute output path for rel, or None if it resolves outside the cache."""
	out = os.path.realpath(os.path.join(cache, rel))
	return out if out.startswith(cache + os.sep) else None


dev = rendered = 0
skipped = []
index_rows = {}
for f in batches:
	try:
		with open(f) as h:
			data = json.load(h)
	except (OSError, ValueError) as e:
		sys.exit(f'{f}: not a readable JSON batch ({e})')
	if not isinstance(data, dict):
		sys.exit(f'{f}: not a JSON object of page texts')
	for key, text in data.items():
		if not isinstance(text, str):
			continue
		m = DEV_KEY.fullmatch(key)
		if m and '..' not in m.group(1).split('/'):
			out = inside_cache(m.group(1))
			kind = 'dev'
		elif key.startswith('https://') and HOST.fullmatch(key.split('/')[2]):
			host = key.split('/')[2]
			q = re.search(r'[?&]id=([^&]+)', key)
			stem = q.group(1) if q else key.split('/', 3)[-1]
			name = re.sub(r'[^A-Za-z0-9._-]', '_', stem).lstrip('.')[:150] + '.txt'
			cut = text.find('Did this article solve your issue')
			text = text[:cut] if cut > 0 else text
			out = inside_cache(os.path.join(host, name))
			kind = 'rendered'
		else:
			out = None
		if not out:
			skipped.append(key[:200])
			continue
		os.makedirs(os.path.dirname(out), exist_ok=True)
		with open(out, 'w') as h:
			h.write(text)
		if kind == 'dev':
			dev += 1
		else:
			index_rows.setdefault(host, {})[name] = (key, len(text))
			rendered += 1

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
if skipped:
	print(f'{len(skipped)} keys skipped because they are not Salesforce doc paths or would leave the cache:')
	for key in skipped:
		print(f'  {key}')
