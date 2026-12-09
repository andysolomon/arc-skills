// What is particular to Notes. The commands are in app.mjs. `root`, `port`, `switches`, `url` and `dir` are this instance's.
const text = async (url) => { try { const r = await fetch(url); return r.ok ? await r.text() : ''; } catch { return ''; } };

export default {
  ports: ['api', 'web'], // a free port for each, every time
  url: ({ port }) => `http://127.0.0.1:${port.web}`,
  processes: ({ port, switches }) => [
    { name: 'api', command: ['npm', 'run', 'mock'], port: port.api, env: { ...switches, PORT: String(port.api) }, ready: `http://127.0.0.1:${port.api}/api/notes` },
    { name: 'web', command: ['npm', 'run', 'dev'], port: port.web, env: { WEB_PORT: String(port.web), API_URL: `http://127.0.0.1:${port.api}` }, ready: `http://127.0.0.1:${port.web}/` },
  ],
  ready: { role: 'heading', name: 'Notes' }, // a page is usable once this is on it
  // Is this Notes, with its API behind the page? Read-only. app already checks that the processes and ports are ours.
  async doctor({ url }) {
    const problems = [];
    if (!(await text(url)).includes('<title>Notes</title>')) problems.push(`${url} is not Notes`);
    try { if (!Array.isArray(JSON.parse(await text(`${url}/api/notes`)))) throw new Error(); } catch { problems.push('the API does not answer a list through the page'); }
    return problems;
  },
};
