# Retry a note

When a note cannot be saved, the person sees that it was not saved and can retry it. A retry never stores the note twice.

## Sub-features

- `not-saved` marks the note "not saved" and says what to do.
- `resend` sends the note again and stores it once.
- `lost-reply` stores the note once when the API saved it but the reply was lost.

## How to get to it (user POV)

- `add-form` Add a note while the API is refusing saves or losing replies. Surface: `form Add a note`.
- `retry-button` Choose Retry on a note marked "not saved". Surface: `button Retry`.

## Driving it with app

Preconditions:

- Each path starts an instance with the failure it needs.

- **not-saved via add-form.** Add a note while every save is refused. Run `app start FAIL_SAVES=1`. Run `app open`. Run `app aria-fill --accessible-name Note --text "Keep me"`. Run `app aria-click --accessible-name Add`. Proof: the row reads "not saved" and says what to do, the tab counts it, and nothing is stored. Run `app expect --role listitem --has-text "not saved"`. Run `app expect --role button --accessible-name "Retry Keep me" --state enabled`. Run `app expect --text "Couldn't save this note. Check your connection and retry."`. Run `app expect --title "(1) Notes"`. Run `app http GET /api/notes --json []`. Run `app errors --allow "POST /api/notes -> 5"`.
- **lost-reply via add-form.** Add a note whose first reply is lost. Run `app start FAIL_FIRST_SAVE=1`. Run `app open`. Run `app aria-fill --accessible-name Note --text "Only once"`. Run `app aria-click --accessible-name Add`. Proof: the list settles on one ordinary row, and the API holds one note. Run `app expect --role listitem --texts '["Only once"]' --timeout 15000`. Run `app http GET /api/notes --length 1 --includes "Only once"`. Run `app errors --allow "POST /api/notes -> 502"`.
- **resend via retry-button.** Add a note while the API is down, bring the API back, then choose Retry. Run `app open`. Run `app expect --role status --has-text "Up to date"`. Run `app stop api`. Run `app aria-fill --accessible-name Note --text "Second try"`. Run `app aria-click --accessible-name Add`. Run `app expect --role listitem --has-text "not saved"`. Run `app start api`. Run `app aria-click --accessible-name "Retry Second try"`. Proof: the list settles on one ordinary row, and the API holds one note. Run `app expect --role listitem --texts '["Second try"]' --timeout 15000`. Run `app http GET /api/notes --length 1 --includes "Second try"`. Run `app errors --allow "/api/notes -> 502"`.

## Gotchas

- The app tries a save four times before it says "not saved", so the mark takes about two seconds to appear.
