// Reads pages that render their text with JavaScript, such as help.salesforce.com articles.
// Run it in a preview tab on the same host as the URLs, because it loads each URL in a hidden
// same-origin iframe and reads the iframe's text once it stops changing.
// Paste the whole file as the preview_evaluate expression after editing CONFIG.
// It returns at once. Poll window.__sfpages for progress. At the end it downloads one JSON file:
// { "<url>": "<page text>", ... }. It always ends with finished true and running false, and on an
// error it still saves the pages it has, sets failed true and puts the message in lastError.
(() => {
	const CONFIG = {
		urls: [
			'https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5',
		],
		minChars: 1500, // text shorter than this after maxWaitS counts as empty
		maxWaitS: 30,
		delayMs: 2500,
		prefix: 'sfpages',
	};

	if (window.__sfpages && window.__sfpages.running) return 'already running';
	const state = window.__sfpages = { running: true, done: 0, total: CONFIG.urls.length, empty: [], failed: false, lastError: null, finished: false };
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const out = {};

	(async () => {
		try {
			for (const url of CONFIG.urls) {
				const frame = document.createElement('iframe');
				frame.style.cssText = 'width:1200px;height:900px;position:fixed;left:-5000px;top:0';
				frame.src = url;
				document.body.appendChild(frame);
				let text = '';
				let prev = -1;
				let stable = 0;
				for (let i = 0; i < CONFIG.maxWaitS; i++) {
					await sleep(1000);
					try { text = frame.contentDocument.body.innerText || ''; } catch (e) { text = ''; }
					if (text.length > CONFIG.minChars && text.length === prev) {
						if (++stable >= 2) break;
					} else stable = 0;
					prev = text.length;
				}
				out[url] = text;
				if (text.length < CONFIG.minChars) state.empty.push(url);
				frame.remove();
				state.done++;
				await sleep(CONFIG.delayMs);
			}
		} catch (e) {
			state.failed = true;
			state.lastError = String((e && e.message) || e);
		} finally {
			try {
				const a = document.createElement('a');
				a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
				a.download = `${CONFIG.prefix}.json`;
				document.body.appendChild(a);
				a.click();
			} catch (e) { state.failed = true; state.lastError = `save failed: ${e}`; }
			state.finished = true;
			state.running = false;
		}
	})();
	return `started ${CONFIG.urls.length}`;
})()
