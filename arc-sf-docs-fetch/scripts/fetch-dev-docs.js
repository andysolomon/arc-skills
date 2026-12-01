// Fetches developer.salesforce.com doc pages as Markdown from inside a preview tab on that host.
// Paste the whole file as the preview_evaluate expression after editing CONFIG.
// It starts a loop in the page and returns at once. Poll window.__sfdocs for progress.
// Every CONFIG.batchSize pages it downloads a JSON batch: { "/docs/...md": "<markdown>", ... }.
// It always ends with done true and running false. On an error it saves the pages it has,
// sets failed true and puts the message in lastError.
(() => {
	const CONFIG = {
		// llms-<name>.txt indexes to read page lists from. See references/sources.md.
		indexes: ['platform', 'platform-apex', 'event-bus', 'security'],
		// doc set -> regex tested against the page path after the set name. '.' takes the whole set.
		sets: {
			'pub-sub-api': '.',
			'platform-events': 'limit|alloc|retr|replay',
		},
		// extra page paths to fetch, such as '/docs/platform/api-rest/guide/event-log-file-hourly-diff.md'
		paths: [],
		batchSize: 60,
		delayMs: 2000,
		prefix: 'sfdocs',
	};

	if (window.__sfdocs && window.__sfdocs.running) return 'already running';
	const state = window.__sfdocs = { running: true, phase: 'index', picked: 0, fetched: 0, saved: 0, blocked: 0, lastError: null, failed: false, done: false };
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	let batch = {};
	const save = () => {
		if (!Object.keys(batch).length) return;
		const a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([JSON.stringify(batch)], { type: 'application/json' }));
		a.download = `${CONFIG.prefix}-${++state.saved}.json`;
		document.body.appendChild(a);
		a.click();
		batch = {};
	};

	(async () => {
		try {
			const rules = Object.fromEntries(Object.entries(CONFIG.sets).map(([k, v]) => [k, new RegExp(v, 'i')]));
			let pick = [...CONFIG.paths];
			if (Object.keys(rules).length) {
				let all = '';
				for (const name of CONFIG.indexes) {
					const path = `/docs/llms-${name}.txt`;
					const r = await fetch(path);
					const t = await r.text();
					if (r.status !== 200) throw new Error(`index failed: ${r.status} ${path}`);
					all += t + '\n';
					batch[path] = t;
					await sleep(CONFIG.delayMs);
				}
				const urls = [...all.matchAll(/\]\(https:\/\/developer\.salesforce\.com(\/docs\/platform\/[^)]+\.md)\)/g)].map((m) => m[1]);
				pick = pick.concat(urls.filter((p) => {
					const rest = p.replace('/docs/platform/', '');
					const set = rest.split('/')[0];
					return rules[set] && rules[set].test(rest.slice(set.length));
				}));
			}
			pick = [...new Set(pick)];
			state.picked = pick.length;
			state.phase = 'pages';
			for (const p of pick) {
				const r = await fetch(p);
				const t = await r.text();
				if (r.status === 200) {
					batch[p] = t;
					state.fetched++;
					if (Object.keys(batch).length >= CONFIG.batchSize) save();
				} else {
					state.blocked++;
					state.lastError = `${r.status} ${p}`;
					if (state.blocked >= 3) { state.phase = 'stopped: blocked'; break; }
					await sleep(60000);
				}
				await sleep(CONFIG.delayMs);
			}
		} catch (e) {
			state.failed = true;
			state.lastError = String((e && e.message) || e);
			state.phase = `failed in ${state.phase}`;
		} finally {
			try { save(); } catch (e) { state.failed = true; state.lastError = `save failed: ${e}`; }
			state.done = true;
			state.running = false;
		}
	})();
	return 'started';
})()
