#!/usr/bin/env bash
# Lint an HTML response page against this skill's static page contract and the
# skill's motion rules. The contract is what Postplan 0.0.4 required. Publishing
# uses postplan@0.0.6, whose checker allows more; this script does not.
# Local and offline; run `postplan check` before upload.
#
# Usage: lint.sh [--scripted] <file.html> [more.html ...]
# Exit:  0 when no FAIL, 1 on any FAIL, 2 on bad usage.
#
# --scripted checks a page on level 1's scripted rung instead: one plain inline
# <script> is allowed, with no network, no storage, no eval and no animation
# API, so the page still keeps nothing and sends nothing.

set -u

MAX_BYTES=$((512 * 1024))
THEMES="$(cd "$(dirname "$0")" && pwd)/../themes"
Q="[\"']?"   # optional attribute quote

SCRIPTED=0
if [ "${1:-}" = "--scripted" ]; then SCRIPTED=1; shift; fi

if [ $# -eq 0 ]; then
  echo "usage: $(basename "$0") [--scripted] <file.html> [more.html ...]" >&2
  exit 2
fi

# Line numbers (first 5, comma separated) matching an ERE, case-insensitive.
doc_lines() { grep -Eni -- "$1" "$2" | cut -d: -f1 | head -5 | paste -sd, -; }

# Same, but only inside <style>...</style> blocks, so prose that mentions a
# CSS feature does not trip a CSS rule. Pattern must be lowercase.
css_lines() {
  awk -v re="$1" '
    /<style/ { s = 1 }
    s && tolower($0) ~ re { print NR }
    /<\/style>/ { s = 0 }
  ' "$2" | head -5 | paste -sd, -
}

# Same, but only the text between <script> and </script>, even when a script
# shares its line with prose. Pattern must be lowercase.
script_lines() {
  awk -v re="$1" '
    {
      l = tolower($0); hit = 0
      while (l != "") {
        if (!s) {
          i = index(l, "<script"); if (!i) break
          l = substr(l, i); j = index(l, ">"); if (!j) { l = ""; s = 1; break }
          l = substr(l, j + 1); s = 1
        }
        k = index(l, "</script")
        seg = k ? substr(l, 1, k - 1) : l
        if (seg ~ re) hit = 1
        if (!k) break
        s = 0; l = substr(l, k + 8)
      }
      if (hit) print NR
    }
  ' "$2" | head -5 | paste -sd, -
}

# Same, but only visible prose outside <style>, <script>, <svg>, <pre>, <code> and HTML tags.
# Pattern must be lowercase.
prose_lines() {
  awk -v re="$1" '
    {
      l = tolower($0)
      if (!in_skip) {
        if (l ~ /<(style|script|svg|pre)[[:space:]>]/) {
          if (l !~ /<\/(style|script|svg|pre)>/) { in_skip = 1; next }
          gsub(/<(style|script|svg|pre)[^>]*>.*<\/(style|script|svg|pre)>/, "", l)
        }
      } else {
        if (l ~ /<\/(style|script|svg|pre)>/) { in_skip = 0; sub(/.*<\/(style|script|svg|pre)>/, "", l) }
        else next
      }
      gsub(/<code[^>]*>[^<]*<\/code>/, "", l)
      gsub(/<[^>]+>/, " ", l)
      if (l ~ re) print NR
    }
  ' "$2" | head -5 | paste -sd, -
}

# SVGs (first 5, by line of the opening tag) that are not aria-hidden and lack
# a <title> or a <desc>. Screen readers otherwise announce a blank image.
svg_unnamed() {
  awk '
    /<svg/ { open = NR; hidden = ($0 ~ /aria-hidden="true"/); t = 0; d = 0 }
    open && /<title/ { t = 1 }
    open && /<desc/  { d = 1 }
    /<\/svg>/ { if (open && !hidden && !(t && d)) print open; open = 0 }
  ' "$1" | head -5 | paste -sd, -
}

lint_file() {
  local file=$1 fails=0 warns=0 bytes at

  echo "$file"
  if [ ! -f "$file" ]; then
    echo "  FAIL no such file"
    return 1
  fi

  fail() { echo "  FAIL $1"; fails=$((fails + 1)); }
  warn() { echo "  WARN $1"; warns=$((warns + 1)); }

  bytes=$(wc -c < "$file" | tr -d ' ')
  [ "$bytes" -gt "$MAX_BYTES" ] && fail "size: $bytes bytes, budget is $MAX_BYTES (512 KiB)"

  if [ "$SCRIPTED" -eq 0 ]; then
    # JavaScript in any form (Postplan rejects <script src>; CSP blocks the rest).
    at=$(doc_lines '<script' "$file");                                 [ -n "$at" ] && fail "<script> at line $at; draw it in SVG/CSS, or build a scripted page and lint it with --scripted"
  else
    # The scripted rung: one plain inline script that keeps nothing and sends nothing.
    n=$(grep -Eoi '<script' "$file" | wc -l | tr -d ' ')
    [ "$n" -eq 0 ] && warn "no <script>; a page without one is a static page, lint it without --scripted"
    [ "$n" -gt 1 ] && fail "$n <script> tags; a scripted page has one"
    at=$(doc_lines '<script[[:space:]][^>]*src[[:space:]]*=' "$file");   [ -n "$at" ] && fail "<script src> at line $at; inline the script (Postplan rejects src, and pages load nothing)"
    at=$(doc_lines '<script[[:space:]]' "$file");                        [ -n "$at" ] && fail "<script> with attributes at line $at; use a plain <script>"
    at=$(script_lines 'fetch[[:space:]]*\\(|xmlhttprequest|websocket|eventsource|sendbeacon|import[[:space:]]*\\(|rtcpeerconnection' "$file")
    [ -n "$at" ] && fail "network call at line $at; a scripted page sends nothing (that is a level 2 app)"
    at=$(script_lines 'localstorage|sessionstorage|indexeddb|document\\.cookie|caches\\.' "$file")
    [ -n "$at" ] && fail "storage at line $at; a scripted page keeps nothing (that is a level 2 app)"
    at=$(script_lines 'eval[[:space:]]*\\(|new[[:space:]]+function|innerhtml|outerhtml|insertadjacenthtml|document\\.write' "$file")
    [ -n "$at" ] && fail "code or markup from a string at line $at; build nodes with createElement and textContent"
    at=$(script_lines 'window\\.(open|top|parent|opener)|postmessage' "$file")
    [ -n "$at" ] && fail "reaches outside its frame at line $at; a scripted page talks to nothing"
    at=$(script_lines '\\.animate[[:space:]]*\\(' "$file")
    [ -n "$at" ] && fail "animate() at line $at; motion stays CSS on a page, so toggle a class or attribute"
    grep -Eqi '<[a-z][^>]*[[:space:]]hidden([[:space:]>=]|$)' "$file" || warn "nothing starts hidden; controls the script wires up should start hidden, so the page reads without the script"
  fi
  at=$(doc_lines '<[a-z][^>]*[[:space:]]on[a-z]+[[:space:]]*=' "$file"); [ -n "$at" ] && fail "on*= handler at line $at"
  at=$(doc_lines "(href|src)=$Q[[:space:]]*javascript:" "$file");      [ -n "$at" ] && fail "javascript: URL at line $at"

  # Blocked tags and external resources.
  # A theme (themes.md) may load web fonts: exactly the `/* link: ... */` tags its
  # themes/<name>.css lists. postplan@0.0.6 serves style-src https:, so they load there.
  theme=$(awk '/<style/{s=1} s && match($0, /\/\*[[:space:]]*theme:[[:space:]]*[a-z][a-z0-9-]*/){t=substr($0,RSTART,RLENGTH); sub(/.*theme:[[:space:]]*/,"",t); print t; exit} /<\/style>/{s=0}' "$file")
  allowed=
  if [ -n "$theme" ]; then
    if [ -f "$THEMES/$theme.css" ]; then
      allowed=$(sed -n 's|^/\* link: \(<link [^>]*>\) \*/$|\1|p' "$THEMES/$theme.css")
    else
      fail "theme \"$theme\" has no themes/$theme.css"
    fi
  fi
  at=$(ALLOWED="$allowed" awk '
    BEGIN { n = split(ENVIRON["ALLOWED"], a, "\n"); for (i = 1; i <= n; i++) if (a[i] != "") ok[a[i]] = 1 }
    { l = $0
      while (match(tolower(l), /<link[[:space:]>\/]/)) {
        l = substr(l, RSTART); e = index(l, ">"); tag = e ? substr(l, 1, e) : l
        if (!(tag in ok)) { print NR; break }
        l = e ? substr(l, e + 1) : ""
      } }' "$file" | head -5 | paste -sd, -)
  if [ -n "$at" ]; then
    if [ -n "$allowed" ]; then fail "<link> at line $at is not one of the $theme theme's font links; apply-theme.ts adds them"
    else fail "<link> is blocked, line $at; inline the CSS"; fi
  elif [ -n "$allowed" ] && ! grep -qF "$(printf '%s\n' "$allowed" | tail -1)" "$file"; then
    warn "$theme theme without its font links; readers see the fallback fonts"
  fi
  at=$(doc_lines '<(form|iframe|embed|object|applet|base)[[:space:]>/]' "$file"); [ -n "$at" ] && fail "blocked tag at line $at"
  at=$(doc_lines "http-equiv=${Q}refresh" "$file");                     [ -n "$at" ] && fail "meta refresh at line $at"
  at=$(doc_lines "(href|src)=${Q}file:" "$file");                       [ -n "$at" ] && fail "file: URL at line $at"
  at=$(grep -Eino "<img[^>]*src=$Q[^\"' >]+" "$file" | grep -Eiv "src=$Q(https:|data:)" | cut -d: -f1 | head -5 | paste -sd, -)
  [ -n "$at" ] && fail "image not from https: or data: at line $at; local images do not load"
  at=$(css_lines '@import' "$file");                                    [ -n "$at" ] && fail "@import at line $at; external CSS does not load"
  at=$(css_lines '@font-face' "$file");                                 [ -n "$at" ] && fail "@font-face at line $at; use system font stacks"

  # Privacy: Postplan pages are public to anyone with the link.
  at=$(doc_lines '(/home/|/Users/|/tmp/|/private/var/)' "$file");      [ -n "$at" ] && fail "local path at line $at; use repo-relative paths"
  at=$(grep -En -- '[a-zA-Z][a-zA-Z0-9+.-]*://[^[:space:]:@/"'\''<>`]*:[^[:space:]:@/"'\''<>`]+@|-----BEGIN ([A-Z ]+ )?PRIVATE KEY-----|sk-ant-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abeprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|whsec_[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.' "$file" | cut -d: -f1 | head -5 | paste -sd, -)
  [ -n "$at" ] && fail "possible secret or credential at line $at; redact keys, tokens and password URLs"

  # Motion rules.
  # An animation in use (not `animation:none`) needs a reduced-motion guard somewhere.
  # Unused @keyframes left over from the template are harmless.
  if [ -n "$(css_lines 'animation(-name)?[[:space:]]*:[[:space:]]*[^n;}]' "$file")" ] && [ -z "$(css_lines 'prefers-reduced-motion' "$file")" ]; then
    fail "animation without a prefers-reduced-motion guard"
  fi
  at=$(css_lines 'animation-timeline' "$file");                         [ -n "$at" ] && fail "scroll-driven animation at line $at; content stays hidden in T3's frame"

  # Diagrams and charts.
  # A CSS bar chart is a picture to a screen reader, so it needs a name like an <svg> does.
  at=$(grep -Eno '<[a-z]+[^>]*class="(bars|[^"]* bars)( [^"]*)?"[^>]*>' "$file" | grep -Ev 'role="img"[^>]*aria-label|aria-label[^>]*role="img"' | cut -d: -f1 | head -5 | paste -sd, -)
  [ -n "$at" ] && fail "bar chart at line $at needs role=\"img\" and an aria-label that says what it shows"
  at=$(svg_unnamed "$file");                                           [ -n "$at" ] && fail "<svg> at line $at needs a <title> and a <desc> (or aria-hidden=\"true\" if decorative)"

  # Motion taste (warnings): list exact properties, and never ease-in on UI
  # (it starts slow, delaying the moment the reader is watching).
  at=$(css_lines 'transition(-property)?[[:space:]]*:([^;}]*[ ,])?[[:space:]]*all([ ;,}]|$)' "$file"); [ -n "$at" ] && warn "transition: all at line $at; list the exact properties"
  at=$(css_lines 'ease-in([^-]|$)' "$file");                          [ -n "$at" ] && warn "ease-in at line $at; use ease-out (or the template's --ease)"

  # Links, dates and leftovers the prose used to ask for.
  at=$(grep -Enio '<a[^>]*href="https?://[^>]*>' "$file" | grep -Eiv 'target="_blank"[^>]*rel="[^"]*noopener|rel="[^"]*noopener[^>]*target="_blank"' | cut -d: -f1 | head -5 | paste -sd, -)
  [ -n "$at" ] && fail "external link without target=\"_blank\" rel=\"noopener noreferrer\" at line $at"
  grep -Eqi '<title>Two To Four Words</title>' "$file" && warn "the template's placeholder title is still there"
  at=$(doc_lines '[0-9]+ (minutes?|hours?|days?|weeks?|months?) ago' "$file"); [ -n "$at" ] && warn "relative date at line $at; write the absolute date, the page outlives today"

  # House style and metadata.
  grep -Eqi '<title>[^<]+</title>' "$file"     || warn "no <title>"
  grep -Eqi "name=${Q}viewport" "$file"        || warn "no viewport meta"
  at=$(grep -n '—' "$file" | cut -d: -f1 | head -5 | paste -sd, -); [ -n "$at" ] && warn "em dash at line $at; house style avoids them"
  at=$(prose_lines '(^|[^a-z])(utiliz(e|es|ed|ing)|prior to|in order to|leverag(e|es|ed|ing)|commenc(e|es|ed)|facilitat(e|es|ed)|it is important to note)([^a-z]|$)' "$file")
  [ -n "$at" ] && warn "wordy filler at line $at; prefer plain words (use, before, to, start)"

  if [ "$fails" -eq 0 ]; then
    echo "  PASS ($warns warning(s), $bytes bytes)"
    return 0
  fi
  return 1
}

failed=0
for f in "$@"; do
  lint_file "$f" || failed=1
done
exit "$failed"
