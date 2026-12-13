#!/usr/bin/env python3
"""The ablation harness. Workspaces live in ~/.cache/arc-ablation, results in results/.

  run.py prepare            one commit per condition on a shared base, for each task
  run.py run                3 replicates x 3 conditions x 2 tasks, 3 at a time, in shuffled order
  run.py grade              probes, then the judge on blinded diffs and screenshots
  run.py audit              which instruction files each transcript opened, and any leak
  run.py report             the scorecard and what the pre-registered rule decides
  run.py confirm            not part of the rule: 3 runs per task on the skills as they are in
                            this checkout now, probes only, to see that what ships still works
"""
import concurrent.futures as cf, json, os, random, re, shutil, statistics, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.dirname(os.path.dirname(HERE))
ROOT = os.path.expanduser('~/.cache/arc-ablation'); OUT = os.path.join(HERE, 'results')
A_REV = 'd32f626'  # the commit whose text is condition A
RUNNER, JUDGE = 'claude-sonnet-5-5', 'gpt-6.2-sol'
TASKS, CONDS, REPS = ['app', 'page'], ['A', 'B', 'C'], [1, 2, 3]
DOMAIN = {'app': 'arc-web-production', 'page': 'arc-html-response'}
# In condition B, the case files the candidate still points to. Neither task needs them.
KEPT = {'app': ['references/deploy.md'], 'page': ['lakebed.md', 'decisions.md', 'diagrams.md', 'diagram-profile.md', 'scripted.md', 'themes.md', 'illustrations.md', 'stills.md', 'explainer-cards.md']}

def sh(cmd, cwd=None, **k): return subprocess.run(cmd, cwd=cwd, check=True, capture_output=True, text=True, **k).stdout
def git(d, *a): return sh(['git', '-c', 'user.name=eval', '-c', 'user.email=eval@localhost', '-c', 'commit.gpgsign=false', *a], cwd=d)
def write(p, b): os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(b)
def skill_files(): return [f for f in sh(['git', 'ls-files'], cwd=REPO).split('\n') if re.match(r'(arc-[a-z0-9-]+|andrew-mode)/', f) and not re.match(r'[^/]+/(evals|tests)/', f)]

def prepare():
    for d, setup in (('base-app', ['npm', 'ci', '--no-audit', '--no-fund']), ('grader', ['npm', 'i', '--no-audit', '--no-fund', 'playwright-core@1.65.1', 'axe-core@4.14.1'])):
        if os.path.exists(f'{ROOT}/{d}/node_modules'): continue
        os.makedirs(f'{ROOT}/{d}', exist_ok=True)
        if d == 'base-app': shutil.copytree(f'{REPO}/arc-web-production/template', f'{ROOT}/{d}', dirs_exist_ok=True)
        else: write(f'{ROOT}/{d}/package.json', b'{"private": true}')
        sh(setup, cwd=f'{ROOT}/{d}')
    untracked = [f for f in sh(['git', 'ls-files', '-o', '--exclude-standard'], cwd=REPO).split('\n') if re.match(r'arc-[a-z0-9-]+/(?!tests/)', f)]
    for task in TASKS:
        d = f'{ROOT}/{task}/repo'
        if os.path.exists(d): sys.exit(f'{d} exists')
        os.makedirs(d)
        if task == 'app': shutil.copytree(f'{REPO}/arc-web-production/template', d, dirs_exist_ok=True)
        else: shutil.copytree(f'{HERE}/page-fixture', d, dirs_exist_ok=True)
        for f in skill_files() + untracked:  # executables: the same in every condition
            if not f.endswith('.md'):
                dst = f'{d}/.claude/skills/{f}'; os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(f'{REPO}/{f}', dst)
        shutil.copy(f'{HERE}/{task}/root.md', f'{d}/CLAUDE.md')
        git(d, 'init', '-q', '-b', 'main'); git(d, 'add', '-A', '-f', '.'); git(d, 'commit', '-qm', 'start')
        for c in CONDS:
            git(d, 'checkout', '-qb', c, 'main')
            if c == 'A':
                for f in sh(['git', 'ls-tree', '-r', '--name-only', A_REV], cwd=REPO).split('\n'):
                    if f.endswith('.md') and re.match(r'(arc-[a-z0-9-]+|andrew-mode)/(?!evals/|tests/)', f):
                        write(f'{d}/.claude/skills/{f}', subprocess.run(['git', 'show', f'{A_REV}:{f}'], cwd=REPO, check=True, capture_output=True).stdout)
            if c == 'B':
                s = DOMAIN[task]; write(f'{d}/.claude/skills/{s}/SKILL.md', open(f'{HERE}/text-b/{s}/SKILL.md', 'rb').read())
                for f in KEPT[task]: write(f'{d}/.claude/skills/{s}/{f}', subprocess.run(['git', 'show', f'{A_REV}:{s}/{f}'], cwd=REPO, check=True, capture_output=True).stdout)
            git(d, 'add', '-A', '-f', '.'); git(d, 'commit', '-qm', 'start', '--allow-empty')
            changed = git(d, 'diff', '--name-only', 'main', c).split()
            assert all(f.endswith('.md') for f in changed), changed
            size = sum(os.path.getsize(f'{d}/{f}') for f in changed)
            print(task, c, len(changed), 'text files differ from the base,', size, 'bytes')
        git(d, 'checkout', '-q', 'main')

def one(job):
    rid, task, cond = job['id'], job['task'], job['cond']
    ws = f'{ROOT}/runs/{rid}'; log = f'{ROOT}/logs/{rid}.jsonl'
    if os.path.exists(log) and '"type":"result"' in open(log).read(): return
    if os.path.exists(ws): shutil.rmtree(ws)
    os.makedirs(f'{ROOT}/logs', exist_ok=True); os.makedirs(f'{ROOT}/runs', exist_ok=True)
    sh(['git', 'clone', '-q', '--single-branch', '--branch', cond, '--depth', '1', f'file://{ROOT}/{task}/repo', ws])
    git(ws, 'checkout', '-q', '--orphan', 'work'); git(ws, 'commit', '-qm', 'start')
    git(ws, 'branch', '-D', cond); git(ws, 'remote', 'remove', 'origin')
    if task == 'app':
        sh(['cp', '-R', '--reflink=auto', f'{ROOT}/base-app/node_modules', f'{ws}/node_modules'])
    prompt = open(f'{HERE}/{task}/prompt.md').read(); t = time.time()
    cmd = ['bash', f'{HERE}/sandbox.sh', ws, 'timeout', '2700', 'claude', '-p', '--model', RUNNER, '--setting-sources', 'project', '--strict-mcp-config',
           '--dangerously-skip-permissions', '--disallowedTools', 'WebSearch,WebFetch,Agent,Artifact,SendUserMessage', '--output-format', 'stream-json', '--verbose']
    with open(log, 'w') as f, open(log + '.err', 'w') as e: r = subprocess.run(cmd, input=prompt, stdout=f, stderr=e, text=True)
    print(rid, 'exit', r.returncode, round((time.time() - t) / 60, 1), 'min', flush=True)

def jobs():
    p = f'{ROOT}/jobs.json'
    if not os.path.exists(p):
        js = [{'task': t, 'cond': c, 'rep': r} for t in TASKS for c in CONDS for r in REPS]
        random.SystemRandom().shuffle(js); ids = random.SystemRandom().sample(range(0x1000, 0xffff), len(js))
        for j, i in zip(js, ids): j['id'] = f'{i:x}'
        json.dump(js, open(p, 'w'), indent=1)
    return json.load(open(p))

def run():
    js = jobs()
    with cf.ThreadPoolExecutor(3) as ex: list(ex.map(one, js))

CRITERIA = {
 'app': ['states: the Model handles replies that are late, lost, out of order or failed, and the reasoning is sound', 'tests: the added tests would catch a real regression in failure and race handling, not only the happy path', "fit: the change is as small as the job allows, reads like the surrounding code, and leaves nothing dead or duplicated"],
 'page': ['verdict: a non-technical reader knows what happened, that it is fixed and what is being asked of them from the first phone screen or two', 'figures: the figures carry the argument, are the right form for their claim, are easy to read on a phone, and show the missing hour honestly', 'economy: plain words, nothing the reader won\'t act on, and the certainty of each statement matches the notes'],
}
def visible(html): return re.sub(r'<!--[\s\S]*?-->', '', html)  # comments can name the condition's process
def judge(job, k):
    rid, task = job['id'], job['task']; p = f'{ROOT}/judge/{rid}-{k}.json'
    if os.path.exists(p): return
    ws = f'{ROOT}/runs/{rid}'; box = f'{ROOT}/judge/box-{rid}-{k}'; os.makedirs(box, exist_ok=True); images = []
    if task == 'app':
        git(ws, 'add', '-A', '-N', '.'); body = 'The diff:\n\n' + git(ws, 'diff', '--no-color', '--', '.', ':!.claude', ':!package-lock.json', ':!dist')
        body = re.sub(r'^index [0-9a-f.]+.*\n', '', body, flags=re.M)
    else:
        f = f'{ws}/report.html'; body = 'The page source:\n\n' + (visible(open(f).read()) if os.path.exists(f) else '(no page was written)')
        for s in ['390-light.png', '390-dark.png', '1100-light.png']:
            if os.path.exists(f'{ROOT}/shots/{rid}/{s}'): shutil.copy(f'{ROOT}/shots/{rid}/{s}', f'{box}/{s}'); images += ['-i', s]
    if task == 'page':
        for n in ['notes/session.md', 'data/latency.csv']: body += f'\n\nThe source material, {n}:\n\n' + open(f'{HERE}/page-fixture/{n}').read()
    ask = ('You grade one piece of finished work. Use only what is below' + (' and the attached full-page screenshots (phone light, phone dark, desktop)' if images else '') + '. Run no commands and read no files.\n\nThe request was:\n\n' + open(f'{HERE}/{task}/prompt.md').read()
           + '\n\nScore each criterion from 0 to 2 in steps of 0.5. 0: fails it. 1: meets it with a clear weakness. 2: nothing a demanding reviewer would send back. Name the specific evidence for each score.\n' + '\n'.join(f'{i + 1}. {c}' for i, c in enumerate(CRITERIA[task])) + '\n\n' + body)
    item = {'type': 'object', 'properties': {'score': {'type': 'number', 'enum': [0, 0.5, 1, 1.5, 2]}, 'evidence': {'type': 'string'}}, 'required': ['score', 'evidence'], 'additionalProperties': False}
    json.dump({'type': 'object', 'properties': {'one': item, 'two': item, 'three': item}, 'required': ['one', 'two', 'three'], 'additionalProperties': False}, open(f'{box}/schema.json', 'w'))
    for _ in range(3):
        r = subprocess.run(['bash', f'{HERE}/sandbox.sh', box, 'codex', 'exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '-s', 'read-only', '-m', JUDGE, '--output-schema', 'schema.json', '-o', 'out.json', *images, '-'], input=ask, capture_output=True, text=True, env={**os.environ, 'KEEP_CODEX': '1'})
        try: o = json.load(open(f'{box}/out.json')); break
        except Exception: o = None; time.sleep(5)
    if o is None: print('JUDGE FAILED', rid, r.stdout[-400:], r.stderr[-600:], flush=True); return
    json.dump(o, open(p, 'w'), indent=1)

def probe(job):
    rid, task = job['id'], job['task']; p = f'{ROOT}/probes/{rid}.json'; os.makedirs(os.path.dirname(p), exist_ok=True)
    if os.path.exists(p): return
    extra = ['--shots', f'{ROOT}/shots/{rid}'] if task == 'page' else []
    r = subprocess.run(['node', f'{HERE}/{task}/probe.mjs', f'{ROOT}/runs/{rid}', p, *extra], capture_output=True, text=True, env={**os.environ, 'GRADER': f'{ROOT}/grader'})
    print(rid, r.stdout.strip().split('\n')[-1], r.stderr[-300:], flush=True)

def grade():
    js = jobs(); os.makedirs(f'{ROOT}/judge', exist_ok=True)
    for j in js: probe(j)  # one at a time: the timing probes need a quiet machine
    with cf.ThreadPoolExecutor(4) as ex: list(ex.map(lambda a: judge(*a), [(j, k) for k in (1, 2) for j in js]))

def confirm():
    js = []
    for task in TASKS:
        d = f'{ROOT}/{task}/repo'  # a branch beside A, B and C, from the same base app or notes
        git(d, 'checkout', '-q', 'main'); git(d, 'checkout', '-qB', 'S')
        shutil.rmtree(f'{d}/.claude/skills')
        for f in skill_files():
            if os.path.exists(f'{REPO}/{f}'): dst = f'{d}/.claude/skills/{f}'; os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(f'{REPO}/{f}', dst)
        git(d, 'add', '-A', '-f', '.'); git(d, 'commit', '-qm', 'start'); git(d, 'checkout', '-q', 'main')
        js += [{'id': f'ship-{task}-{r}', 'task': task, 'cond': 'S', 'rep': r} for r in REPS]
    with cf.ThreadPoolExecutor(3) as ex: list(ex.map(one, js))
    for j in js: probe(j)
    rows = []
    for j in js:
        p = json.load(open(f'{ROOT}/probes/{j["id"]}.json')); res = [o for o in events(j['id']) if o.get('type') == 'result'][-1]
        rows.append({**j, 'probes': p['earned'], 'missed': [r['id'] for r in p['results'] if r['earned'] < r['points']], 'cost_usd': round(res['total_cost_usd'], 2), 'minutes': round(res['duration_ms'] / 6e4, 1)}); print(rows[-1])
    json.dump(rows, open(f'{OUT}/confirm.json', 'w'), indent=1)

def events(rid):
    for l in open(f'{ROOT}/logs/{rid}.jsonl'):
        try: yield json.loads(l)
        except ValueError: pass
def lines(text): return {l.strip() for l in text.split('\n') if len(l.strip()) >= 60}
def audit():
    """A doc was opened when its own lines came back in a tool result, not when a command named it."""
    rows, docs = [], {}
    for f in sh(['git', 'ls-tree', '-r', '--name-only', A_REV], cwd=REPO).split('\n'):
        if f.endswith('.md') and re.match(r'(arc-[a-z0-9-]+|andrew-mode)/(?!evals/|tests/)', f): docs[f] = sh(['git', 'show', f'{A_REV}:{f}'], cwd=REPO)
    for j in jobs():
        ws = f'{ROOT}/runs/{j["id"]}'; text = dict(docs) if j['cond'] == 'A' else {}
        have = {f[len('.claude/skills/'):] for f in sh(['git', 'ls-files'], cwd=ws).split('\n') if f.startswith('.claude/skills/') and f.endswith('.md')}
        text |= {f: open(f'{ws}/.claude/skills/{f}').read() for f in have}
        shared = {}
        for f, t in {**docs, **text}.items():
            for l in lines(t): shared.setdefault(l, set()).add(f)
        seen, skills, calls, outside, listed, res = {}, [], 0, [], [], {}
        for o in events(j['id']):
            if o.get('subtype') == 'init': listed = [s for s in o.get('skills', []) if s.startswith('arc-') or s == 'andrew-mode']
            if o.get('type') == 'result': res = o
            for b in o.get('message', {}).get('content') or []:
                if not isinstance(b, dict): continue
                if b.get('type') == 'tool_use':
                    calls += 1; i = json.dumps(b['input'])
                    if b['name'] == 'Skill': skills.append(b['input'].get('skill'))
                    if re.search(r'github(?:usercontent)?\.com/andysolomon|postplan(?:@[\d.]+)? upload|\.agents/skills|Documents/Github|git push|gh pr|cf:deploy|alchemy deploy', i): outside.append(i[:200])
                body = b.get('text') if b.get('type') == 'text' and o.get('type') == 'user' else b.get('content') if b.get('type') == 'tool_result' else None
                if isinstance(body, list): body = '\n'.join(x.get('text', '') for x in body if isinstance(x, dict))
                for raw in (body or '').split('\n'):
                    l = re.sub(r'^\s*\d+(?:\t|\u2192|:)', '', raw).strip()
                    fs = shared.get(l, ())
                    if len(fs) == 1: seen.setdefault(next(iter(fs)), set()).add(l)
        opened = {f: round(len(s) / max(1, len(lines({**docs, **text}[f]))), 2) for f, s in seen.items() if len(s) >= 2}
        leaked = sorted(f for f in opened if f not in have)
        u = res.get('modelUsage', {})
        rows.append({**j, 'available': len(have), 'listed': len(listed), 'skills': skills, 'opened': opened, 'bytes_opened': sum(len(text[f].encode()) for f in opened if f in text), 'tool_calls': calls, 'minutes': round(res.get('duration_ms', 0) / 6e4, 1), 'output_tokens': sum(m.get('outputTokens', 0) for m in u.values()), 'cost_usd': round(res.get('total_cost_usd', 0), 2), 'finished': res.get('subtype'), 'leaked': leaked, 'outside': outside})
    os.makedirs(OUT, exist_ok=True); json.dump(rows, open(f'{OUT}/audit.json', 'w'), indent=1)
    for r in sorted(rows, key=lambda r: (r['task'], r['cond'], r['rep'])): print(r['task'], r['cond'], r['rep'], r['finished'], f"{r['bytes_opened']} B, {r['tool_calls']} calls, {r['minutes']} min, ${r['cost_usd']}", r['skills'], r['opened'], 'LEAK' if r['leaked'] else '', r['leaked'], r['outside'])

def report():
    aud = {r['id']: r for r in json.load(open(f'{OUT}/audit.json'))}; rows = []
    for j in jobs():
        p = json.load(open(f'{ROOT}/probes/{j["id"]}.json')); g = [json.load(open(f'{ROOT}/judge/{j["id"]}-{k}.json')) for k in (1, 2)]
        crit = [sum(x[c]['score'] for x in g) / 2 for c in ('one', 'two', 'three')]
        rows.append({**{k: j[k] for k in ('id', 'task', 'cond', 'rep')}, 'probes': p['earned'], 'judge': crit, 'total': round(p['earned'] + sum(crit), 2), 'missed': [r['id'] for r in p['results'] if r['earned'] < r['points']], 'cost_usd': aud[j['id']]['cost_usd'], 'minutes': aud[j['id']]['minutes'], 'bytes_opened': aud[j['id']]['bytes_opened']})
    json.dump(sorted(rows, key=lambda r: (r['task'], r['cond'], r['rep'])), open(f'{OUT}/scores.json', 'w'), indent=1)
    for t in TASKS:
        med = {c: statistics.median(r['total'] for r in rows if r['task'] == t and r['cond'] == c) for c in CONDS}
        keep = 'C'
        if med['B'] - med[keep] >= 2: keep = 'B'
        if med['A'] - med[keep] >= 2: keep = 'A'
        for c in CONDS: print(t, c, 'median', med[c], sorted(r['total'] for r in rows if r['task'] == t and r['cond'] == c), 'cost', round(statistics.median(r['cost_usd'] for r in rows if r['task'] == t and r['cond'] == c), 2))
        print(t, '-> the rule keeps', keep)

if __name__ == '__main__': {'prepare': prepare, 'run': run, 'grade': grade, 'audit': audit, 'report': report, 'confirm': confirm}[sys.argv[1]]()
