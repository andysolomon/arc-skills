# Sources and block rules

Read this at step 1 to find pages, and at step 5 when a fetch is blocked. Everything here was observed on 2026-12-01.

## The llms.txt indexes

`https://developer.salesforce.com/docs/llms.txt` lists one index per product, `https://developer.salesforce.com/docs/llms-<name>.txt`. Each product index links every page in its doc sets as Markdown. A link `https://developer.salesforce.com/docs/platform/<set>/<path>.md` is the page `https://developer.salesforce.com/docs/platform/<set>/<path>.html`. Cite the `.html` form.

| Index | Doc sets it holds, with page counts on 2026-12-01 |
|---|---|
| `llms-platform.txt` | `api-rest` 310 (REST API, including Event Monitoring log files), `platform-events` 241 (including Real-Time Event Monitoring objects), `api` 209 (SOAP API, including outbound messaging), `api-asynch` 128 (Bulk API 2.0), `api-streaming` 82, `change-data-capture` 80, `salesforce-large-data-volumes-bp` 34, `salesforce-app-limits-cheatsheet` 12, `sf-connect-dev-guide` 10, and UI sets |
| `llms-platform-apex.txt` | `apex-dev` 550 (Apex Developer Guide, including governor limits and callouts), `apex-ref` 2,343 (Apex Reference) |
| `llms-event-bus.txt` | `pub-sub-api` 49 |
| `llms-security.txt` | `named-credentials` 15, `restriction-rules`, `secure-coding`, `headless-identity-impl-guide` 45, `sf-connect-amazon-rds` |
| others | One index per product: `lwc`, `graphql-api`, `dataloader`, `connect-rest`, `data-cloud`, `metadata-coverage`, `salesforcedx`, and more. Read the top-level `llms.txt` for the list. |

To list the doc sets in an index with their page counts, evaluate this in the developer tab:

```js
(async () => { const t = await (await fetch('/docs/llms-platform.txt')).text(); const c = {}; for (const m of t.matchAll(/docs\/platform\/([^/]+)\//g)) c[m[1]] = (c[m[1]] || 0) + 1; return c; })()
```

## What isn't in the indexes

- **help.salesforce.com** holds Setup guides, OAuth flows, External Client Apps, Event Monitoring setup, Shield, and release notes. Its pages render with JavaScript. Use `fetch-rendered-pages.js` in a help.salesforce.com tab. Article URLs look like `https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_jwt_flow.htm&type=5`, and knowledge articles like `...?id=005461280&language=en_US&type=1`.
- **Old atlas guides** such as the Object Reference and the Metadata API Developer Guide may have no entry in the indexes. Their URLs look like `https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_eventlogfile.htm`. Run `fetch-rendered-pages.js` in the developer tab for these. Five Object Reference and Metadata API pages loaded this way on 2026-12-01, about 15 seconds each.
- **trailhead.salesforce.com** and **architect.salesforce.com** are other hosts. Open a tab on that host and run `fetch-rendered-pages.js` there.

## Pace and blocks

| Observation | Rule |
|---|---|
| curl and web-fetch got HTTP 403 with a page that says "Something went wrong" and gives a reference id. The site's home page returned 200. | Use the preview browser for any `/docs/` or help page. |
| 8 parallel fetches in the browser loaded 81 pages, then every request got 403, including normal page loads in that tab. | Fetch one page at a time. |
| The browser block lifted within 20 minutes. A check after 10 minutes still saw it. | When blocked, stop. Wait 15 minutes with a background sleep, then test one small fetch, such as `/docs/llms-event-bus.txt`. |
| One request every 2 seconds fetched 328 Markdown pages in about 12 minutes with no 403. | Keep `delayMs` at 2000 or more. |
| Rendered help articles took about 13 seconds each, with 2.5 seconds between them. 49 of 49 loaded. | Plan about 15 seconds per rendered page. |

## Harness limits that shape the scripts

- `preview_evaluate` times out after 15 seconds and returns at most 64 KB. The scripts start a loop in the page and return at once. Poll their state object.
- A `fetch` from the docs page to `http://127.0.0.1` failed, so a local receiver can't collect the pages.
- A link with a `download` attribute and a Blob URL saves a file. `preview_navigate` and `preview_open` list each download's `path`, under `~/.t3/userdata/server-browser/downloads/<profile>/<uuid>`. The file name is a UUID, not the name the script gave.
- A user taking control of the tab blocks `preview_evaluate`. A reload or navigation erases the page's variables, including pages not yet saved.
