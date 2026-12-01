"""Print a plan page's readable text, one block per line, for diffing versions.

    python3 -I plan-text.py page.html > plan-v1.txt
"""
import html
import re
import sys

source = open(sys.argv[1], encoding="utf-8").read()
source = re.sub(r"<style.*?</style>", "", source, flags=re.S)
source = re.sub(r"<script.*?</script>", "", source, flags=re.S)
source = re.sub(r"<svg.*?</svg>", "[figure]", source, flags=re.S)
source = re.sub(r"<(br|/p|/h\d|/li|/tr|/div|/section)[^>]*>", "\n", source)
source = re.sub(r"<[^>]+>", " ", source)
source = html.unescape(source)
source = re.sub(r"[ \t]+", " ", source)
source = re.sub(r"\n\s*\n+", "\n", source)
print(source.strip())
