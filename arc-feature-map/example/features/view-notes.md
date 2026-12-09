# View notes

A person opens the page and sees their notes, newest first, and a status line that says whether the list is current.

## Sub-features

- `empty` says there are no notes yet.
- `newest-first` lists stored notes with the newest at the top.
- `other-device` shows a note added elsewhere without a reload.
- `unreachable` says the notes could not be loaded when the API was never reached.
- `stale` keeps the last list on screen and says it is reconnecting when the API goes away.

## How to get to it (user POV)

- `open-page` Open the app's address. Surface: `page /`, `region Notes list`, `status`.

## Driving it with app

Preconditions:

- A new instance with no notes. Notes stored over the API below stand in for notes added earlier.

- **empty via open-page.** Open the page with nothing stored. Run `app open`. Proof: the page says there are no notes, and that it is up to date. Run `app expect --text "No notes yet. Add the first one above."`. Run `app expect --role status --has-text "Up to date"`.
- **newest-first via open-page.** Store First, then Second, then open the page. Run `app http POST /api/notes --body '{"id":"a","text":"First"}' --status 200`. Run `app http POST /api/notes --body '{"id":"b","text":"Second"}' --status 200`. Run `app open`. Proof: the list reads Second, First. Run `app expect --role listitem --within-role region --within-name "Notes list" --texts '["Second","First"]'`.
- **other-device via open-page.** Open the page, then add a note as another person in another browser. Run `app open`. Run `app expect --role status --has-text "Up to date"`. Run `app open --new`. Run `app aria-fill --page 2 --accessible-name Note --text "From my phone"`. Run `app aria-click --page 2 --accessible-name Add`. Proof: the first page shows the note with no reload. Run `app expect --role listitem --texts '["From my phone"]' --timeout 15000`.
- **unreachable via open-page.** Stop the API, then open the page. Run `app stop api`. Run `app open`. Proof: the page says the notes could not be loaded. Run `app expect --text "Couldn't load notes. Retrying every few seconds."`. Run `app expect --role status --has-text Unreachable`. Run `app errors --allow "GET /api/notes -> 502"`.
- **stale via open-page.** Store a note, open the page, then stop the API. Run `app http POST /api/notes --body '{"id":"a","text":"Kept"}' --status 200`. Run `app open`. Run `app expect --role listitem --texts '["Kept"]'`. Run `app stop api`. Proof: the status says it is reconnecting, and the note is still listed. Run `app expect --role status --has-text "Reconnecting…" --timeout 15000`. Run `app expect --role listitem --texts '["Kept"]'`. Run `app errors --allow "GET /api/notes -> 502"`.

## Gotchas

- The list reloads every 5 seconds. A wait shorter than that reports a false failure for `other-device` and `stale`.
