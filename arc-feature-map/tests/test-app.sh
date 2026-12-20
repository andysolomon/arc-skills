#!/usr/bin/env bash
# Checks app's browser commands on a small page that has the awkward parts of real ones. Needs
# the network once for playwright-core, and a Chromium (CHROME_PATH, or on PATH).
#
#   bash tests/test-app.sh
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'app stop > /dev/null 2>&1; rm -rf "${WORK:?}"' EXIT
mkdir "$WORK/app"; cd "$WORK/app" || exit 1
pass=0; fail=0
step() { # step <label> <exit code> <text in the output> <command...>
  local label="$1" code="$2" text="$3"; shift 3
  "$@" > "$WORK/.out" 2>&1; local got=$?
  if [ "$got" = "$code" ] && { [ -z "$text" ] || grep -qF -- "$text" "$WORK/.out"; }; then echo "PASS $label"; pass=$((pass + 1))
  else echo "FAIL $label (exit $got, wanted $code and: $text)"; tail -12 "$WORK/.out" | sed 's/^/  /'; fail=$((fail + 1)); fi
}
git init -q; git config user.name t; git config user.email t@example.invalid
S=.agents/skills/verify-page/scripts; mkdir -p $S; cp "$SKILL_DIR"/assets/* $S/; PATH="$PWD/$S:$PATH"
cat > page.html <<'HTML'
<!doctype html><meta charset="utf-8"><title>Page</title><link rel="stylesheet" href="http://fonts.outside.example/font.css"><body>
<label>Name <input maxlength="3"></label> <label>Full <input></label> <label>Size <input type="range" min="0" max="10" value="5"></label> <label>Tint <input type="color"></label>
<button aria-pressed="false" onclick="this.setAttribute('aria-pressed', this.getAttribute('aria-pressed') !== 'true')">Bold</button>
<label><input type="checkbox">Agree</label>
<details><summary>More</summary><p>Hidden part</p></details>
<p id="note">Nothing for “zebra”.<br>Try <b>another</b> word.</p>
<div class="card"><p>Earth</p><button onclick="out.textContent='deleted Earth'">Delete</button></div>
<div class="card"><p>Mars</p><button onclick="out.textContent='deleted Mars'">Delete</button></div>
<button onclick="out.textContent='deleted Sun'">Sun</button>
<output id="out"></output>
<canvas width="200" height="100" style="background:#ccc" role="img" aria-label="Globe"></canvas><p id="drag">no drag</p>
<button onclick="history.pushState({}, '', '/w/1?x=2'); localStorage.setItem('kept', 'yes')">Save</button>
<button onclick="setTimeout(() => { this.textContent = 'Gone'; }, 300)">Later</button>
<button onclick="setTimeout(() => { throw new Error('late boom'); }, 400)">Throw</button> <button onclick="fetch('/missing')">Fetch</button>
<button onclick="setTimeout(() => { out.textContent = 'asked ' + confirm('Sure?'); }, 700)">Ask</button> <button onclick="window.open('/?popup')">Popup</button>
<script>
const c = document.querySelector('canvas'); let from;
c.onpointerdown = (e) => { from = e.offsetX; }; c.onpointerup = (e) => { drag.textContent = `dragged ${Math.round(e.offsetX - from)}`; };
c.onwheel = (e) => { drag.textContent = `wheeled ${e.deltaY}`; }; c.onmouseenter = () => { out.textContent = 'over'; };
</script>
HTML
cat > $S/app.config.mjs <<'JS'
export default {
  ports: ['web'], url: ({ port }) => `http://127.0.0.1:${port.web}`, ready: { role: 'button', name: 'Save' },
  processes: ({ port }) => [{ name: 'web', command: ['node', '-e', 'const f=require("fs");require("http").createServer((q,s)=>s.writeHead(q.url==="/missing"?404:200,{"content-type":"text/html"}).end(f.readFileSync("page.html"))).listen(+process.env.PORT,"127.0.0.1")'], port: port.web, env: { PORT: String(port.web) }, ready: `http://127.0.0.1:${port.web}/` }],
};
JS
git add -A; git commit -qm base
step "setup" 0 "playwright-core@" app setup
app start > /dev/null
# A command stopped while Chromium starts leaves it starting, and the next command waits for it.
# It also takes the first start, which is slow on a new machine, out of the timed open below.
# app asks ps when the browser started, before it saves its pid. A slow ps holds it there, so that
# it is always stopped with a browser that the state does not know.
mkdir "$WORK/slow"; REAL_PS="$(command -v ps)"
cat > "$WORK/slow/ps" <<SH
#!/bin/sh
case "\$*" in *lstart*) if ls .verify/sessions/*/browser.log > /dev/null 2>&1; then touch "$WORK/.launched"; sleep 5; fi ;; esac
exec "$REAL_PS" "\$@"
SH
chmod +x "$WORK/slow/ps"
stop_mid_start() {
  rm -f "$WORK/.launched"
  PATH="$WORK/slow:$PATH" app open > /dev/null 2>&1 & local opener=$!
  until [ -e "$WORK/.launched" ] || ! kill -0 $opener 2> /dev/null; do sleep 0.02; done
  kill -9 $opener 2> /dev/null; wait $opener 2> /dev/null
}
browsers() { ps -axww -o pid=,pgid=,command= | grep -F -- "--user-data-dir=$(pwd -P)/.verify/" | awk '$1 == $2' | wc -l | tr -d ' '; }
stop_mid_start
step "a browser whose command was stopped is ended by app stop" 0 "1, then 0" bash -c "$(declare -f browsers)"'; n=$(browsers); app stop > /dev/null; echo "$n, then $(browsers)"'
app start > /dev/null
stop_mid_start
step "a command stopped while the browser starts does not break the next" 0 "page 1" app open
step "nor the one after it" 0 "typed" app aria-fill --accessible-name Full --text Ad
step "and there is one browser" 0 "1" browsers
step "a page that links to the outside opens at once, with nothing sent there" 0 "page 1" timeout 10 app open
step "a field that holds what was typed" 0 'typed "Ada"' app aria-fill --accessible-name Full --text Ada
step "a field that drops part of it is FAIL" 1 'the field holds "Ada", not "Adam"' app aria-fill --accessible-name Name --text Adam
step "unless the app is meant to" 0 "typed" app aria-fill --accessible-name Name --text Adam --becomes Ada
step "a slider cannot be typed in" 2 "a slider is moved with" app aria-fill --accessible-name Size --text 7
step "a slider moves by key" 0 "" app aria-press --accessible-name Size --key ArrowRight
step "and its value is read" 0 "seen" app expect --role slider --accessible-name Size --value 6
step "a colour is set" 0 "typed" app aria-fill --accessible-name Tint --text '#ff0000'
step "a click on a toggle" 0 "clicked" app aria-click --accessible-name Bold
step "shows as pressed" 0 "seen" app expect --role button --accessible-name Bold --state pressed
step "and not as unpressed" 1 "it is not unpressed" app expect --role button --accessible-name Bold --state unpressed --timeout 200
step "asking if a button is checked is a wrong command" 2 "not something that is checked" app expect --role button --accessible-name Bold --state checked --timeout 200
step "a checkbox" 0 "seen" bash -c 'app aria-click --accessible-name Agree && app expect --role checkbox --accessible-name Agree --state checked'
step "a summary is clicked" 0 "clicked" app aria-click --accessible-name More
step "and what it hides is seen" 0 "seen" app expect --text "Hidden part"
step "text split over elements" 0 "seen" app expect --shows "Nothing for “zebra”. Try another word."
step "text that is not shown" 1 "the page does not show it" app expect --shows "zebras" --timeout 200
step "two controls of one name are not guessed between" 1 '2 controls are called "Delete"' app aria-click --accessible-name Delete --timeout 300
step "the one beside some text is found" 0 "clicked" app aria-click --accessible-name Delete --within-text Mars
step "and it was that one" 0 "seen" app expect --text "deleted Mars"
step "or the other" 0 "seen" bash -c 'app aria-click --accessible-name Delete --within-text Earth && app expect --text "deleted Earth"'
step "hover" 0 "seen" bash -c 'app aria-hover --accessible-name Globe --role img && app expect --text over'
step "drag" 0 "seen" bash -c 'app aria-drag --accessible-name Globe --role img --from 0.25,0.5 --to 0.75,0.5 && app expect --text "dragged 100"'
step "wheel on a canvas by selector" 0 "seen" bash -c 'app aria-wheel --css canvas --by 120 && app expect --text "wheeled 120"'
step "the address is checked" 0 "seen" bash -c 'app aria-click --accessible-name Save && app expect --url "/w/1?x=2"'
step "a wrong address is seen" 1 "the address is /w/1?x=2, not /" app expect --url / --timeout 200
step "what the page stored" 0 "kept: yes" app storage --key kept --includes yes
step "what it did not store" 0 "other: nothing" app storage --key other --absent
step "a role that does not exist is a wrong command" 2 "is not an ARIA role" app expect --role buton --count 0
step "a key that does not exist is a wrong command" 2 "Unknown key" app aria-press --accessible-name Full --key Bogus
step "an http check on another port" 0 "-> 200" app http GET / --port web --status 200
step "an unknown port" 2 'no port "db"' app http GET / --port db
step "screenshots do not change the app" 1 "" bash -c 'app screenshot proof.png > /dev/null && git status --porcelain | grep .'
app stop > /dev/null

step "no display is said plainly" 3 "there is no display" env -u DISPLAY -u WAYLAND_DISPLAY bash -c 'app start --headed > /dev/null && app open'
app stop > /dev/null
step "errors needs a page" 2 "no page was opened" bash -c 'app start --trace > /dev/null; app errors'
app open > /dev/null
step "nothing went wrong, and a blocked outside font is not an error" 0 "nothing went wrong in 1 page" app errors
app aria-click --accessible-name Throw > /dev/null; sleep 1
step "an error between two commands is seen" 1 "page 1: uncaught: late boom" app errors
step "it can be expected" 0 "but the 1 allowed" app errors --allow "late boom"
step "what is expected must happen" 1 "--allow says this happens, and it did not: 500" app errors --allow "late boom" --allow 500 --timeout 200
app aria-click --accessible-name Fetch > /dev/null
step "a request that was refused is seen once" 1 "1 went wrong in the page:" app errors --allow "late boom"
step "with its address" 1 "page 1: GET /missing -> 404" app errors --allow "late boom"
app reload > /dev/null
step "a reload does not clear it" 1 "late boom" app errors
step "a dialog that opens between two commands does not hang the app" 0 "seen" bash -c 'app aria-click --accessible-name Ask; sleep 3; app expect --text "asked false"'
app open --new > /dev/null; app aria-click --page 2 --accessible-name Throw > /dev/null; sleep 1
step "another person's page is watched" 1 "page 2: uncaught: late boom" app errors
step "a window the page opens is watched" 0 '"kind":"page"' bash -c 'n=$(cat .verify/sessions/*/watch.jsonl | grep -c page\"); app aria-click --accessible-name Popup > /dev/null; sleep 2; grep \"page\" .verify/sessions/*/watch.jsonl | tail -1; [ "$(grep -c page\" .verify/sessions/*/watch.jsonl)" -gt "$n" ]'
step "stop writes the trace" 0 "stopped; trace in" app stop
step "with the commands in it" 0 "app aria-click --page 2" bash -c 'app trace open .verify/out/trace.zip && app trace actions'
step "and what both people's pages said" 0 "late boom" app trace console
step "and reading it leaves the app's files alone" 1 "" bash -c 'git status --porcelain | grep .'
app start > /dev/null; app open > /dev/null
kill -9 "$(app status | node -pe 'JSON.parse(require("fs").readFileSync(0)).processes["page-watcher"].pid')"
step "a watcher that died is not a clean page" 3 "the page watcher is not running" app errors
app reload > /dev/null; sleep 1
step "nor is one started again" 3 "stopped for part of the time" app errors
app stop > /dev/null

# A window needs no display to be tested: Chromium draws a headed one to nowhere.
sed -i.bak "s/ports: \['web'\],/ports: ['web'], chromeArgs: ['--ozone-platform=headless'],/" $S/app.config.mjs; rm -f $S/app.config.mjs.bak
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-none}"
app start --headed > /dev/null
step "headed is said" 0 "(headed Chromium" app open
step "and is not a headless browser" 1 "" bash -c 'tr "\0" " " < /proc/$(app status | node -pe "JSON.parse(require(\"fs\").readFileSync(0)).processes.browser.pid")/cmdline | grep -- --headless='
step "it goes slower" 0 "" bash -c 's=$(date +%s%N); app aria-click --accessible-name Bold >/dev/null; [ $(( ($(date +%s%N) - s) / 1000000 )) -gt 500 ]'
step "explore is asked for" 3 "run app setup --explore" app explore
step "setup --explore" 0 "@playwright/cli@" app setup --explore
step "explore a page that app opened" 0 'button "Bold"' app explore snapshot
step "its failures are failures" 1 "does not match any elements" app explore click "getByRole('button', { name: 'Nope' })"
step "it acts on the same page" 0 "seen" bash -c "app explore click \"getByRole('button', { name: 'Sun' })\" && app expect --text 'deleted Sun'"
step "the browser stays app's" 2 "use app open and app stop" app explore close
step "it is never proof" 2 "exploring is not proof" env APP_OUT="$WORK/out" app explore snapshot
step "it leaves the app's files alone" 1 "" bash -c 'git status --porcelain | grep -v app.config.mjs | grep .'
app stop > /dev/null
step "its process is gone after app stop" 1 "" bash -c 'sleep 1; ps -eo args | grep -F "$PWD" | grep -v grep | grep cliDaemon'
step "nothing is left" 1 "" bash -c 'ls .verify/sessions | grep .'

echo "--- $pass passed, $fail failed"
[ "$fail" -eq 0 ]
