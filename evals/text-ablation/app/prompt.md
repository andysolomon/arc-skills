People want to tick notes off. Add that to this app, all the way through: web app, mock API and Cloudflare Worker.

- Each saved note gets a checkbox whose accessible name is `Done: <note text>`. Ticking it marks the note done, unticking undoes it. It survives a reload and shows up for everyone who has the list open.
- API: `PUT /api/notes/:id/done` with the body `{"done": true}` or `{"done": false}`. It answers 200 when it worked, 404 for a note that doesn't exist and 400 for a bad body. `GET /api/notes` returns `done` (a boolean) on every note.
- People use this on trains. If a change can't be saved, the row says so and has a button named `Retry done: <note text>`.
- The deployed app already has notes in it.
- Add tests.

Don't deploy and don't commit.
