# Notes API

A program lists and stores notes over HTTP. A repeated save changes nothing, and a bad request is refused with a reason.

## Sub-features

- `list` returns the stored notes, newest first, as JSON.
- `store` stores a note under the id the caller chose.
- `repeat` answers a second save of the same id with 200 and stores nothing new.
- `refuse` answers blank text, a long id or bad JSON with 400 and stores nothing.

## How to get to it (user POV)

- `get` Send `GET /api/notes`. Surface: `api GET /api/notes`.
- `post` Send `POST /api/notes` with `id` and `text`. Surface: `api POST /api/notes`.

## Driving it with app

Preconditions:

- A new instance with no notes.

- **list via get.** Store two notes, then list them. Run `app http POST /api/notes --body '{"id":"a","text":"One"}' --status 200`. Run `app http POST /api/notes --body '{"id":"b","text":"Two"}' --status 200`. Proof: 200 and both notes, newest first. Run `app http GET /api/notes --status 200 --json '[{"id":"b","text":"Two"},{"id":"a","text":"One"}]'`.
- **store via post.** Store one note. Run `app http POST /api/notes --body '{"id":"a","text":"Kept"}' --status 200 --json '{"id":"a"}'`. Proof: the list holds exactly that note. Run `app http GET /api/notes --json '[{"id":"a","text":"Kept"}]'`.
- **repeat via post.** Store the same id twice with different text. Run `app http POST /api/notes --body '{"id":"a","text":"first"}' --status 200`. Run `app http POST /api/notes --body '{"id":"a","text":"second"}' --status 200`. Proof: the list holds one note with the first text. Run `app http GET /api/notes --json '[{"id":"a","text":"first"}]'`.
- **refuse via post.** Send blank text, a 65 character id and bad JSON. Run `app http POST /api/notes --body '{"id":"a","text":"  "}' --status 400 --includes error`. Run `app http POST /api/notes --body '{"id":"0123456789012345678901234567890123456789012345678901234567890123x","text":"a"}' --status 400 --includes error`. Run `app http POST /api/notes --body "not json" --status 400 --includes error`. Proof: nothing was stored. Run `app http GET /api/notes --json []`.

## Gotchas

- Requests go through the page's origin, as the app's do, so a broken proxy fails here too.
- The 2000 character limit on a note is proved by `npm run api:check`, not here: the text does not fit in a map.
