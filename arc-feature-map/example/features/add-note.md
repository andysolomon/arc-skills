# Add a note

A person types a note, adds it, and sees it at the top of the list. The note is stored once, and it is still there after a reload.

## Sub-features

- `save` stores the note, shows it in the list and empties the field.
- `refuse-blank` keeps Add disabled, and stores nothing, while the field holds only spaces.
- `saving` shows the note marked "saving" until the API answers.

## How to get to it (user POV)

- `add-button` Type in the Note field and choose Add. Surface: `form Add a note`, `textbox Note`, `button Add`.
- `enter-key` Type in the Note field and press Enter. Surface: `form Add a note`, `textbox Note`.

## Driving it with app

Preconditions:

- A new instance with no notes, unless the path starts one with a switch.

- **save via add-button.** Type a note, choose Add, then reload. Run `app open`. Run `app aria-fill --accessible-name Note --text "Buy milk"`. Run `app aria-click --accessible-name Add`. Run `app expect --role listitem --has-text "Buy milk"`. Run `app expect --role textbox --accessible-name Note --value ""`. Run `app http GET /api/notes --length 1`. Run `app reload`. Proof: the note is in the list after the reload, and the API holds that one note. Run `app expect --role listitem --texts '["Buy milk"]'`. Run `app http GET /api/notes --length 1 --includes '"text":"Buy milk"'`. Run `app errors`.
- **save via enter-key.** Type a note, press Enter, then reload. Run `app open`. Run `app aria-fill --accessible-name Note --text "Call the bank"`. Run `app expect --role button --accessible-name Add --state enabled`. Run `app aria-press --accessible-name Note --key Enter`. Run `app expect --role listitem --has-text "Call the bank"`. Run `app http GET /api/notes --length 1`. Run `app reload`. Proof: the note is in the list after the reload, and the API holds that one note. Run `app expect --role listitem --texts '["Call the bank"]'`. Run `app http GET /api/notes --length 1 --includes '"text":"Call the bank"'`.
- **refuse-blank via add-button.** Type three spaces. Run `app open`. Run `app expect --text "No notes yet. Add the first one above."`. Run `app aria-fill --accessible-name Note --text "   "`. Proof: Add stays disabled and nothing is stored. Run `app expect --role button --accessible-name Add --state disabled --stays 500`. Run `app http GET /api/notes --json []`.
- **refuse-blank via enter-key.** Type three spaces and press Enter. Run `app open`. Run `app expect --text "No notes yet. Add the first one above."`. Run `app aria-fill --accessible-name Note --text "   "`. Run `app aria-press --accessible-name Note --key Enter`. Proof: the list stays empty and nothing is stored. Run `app expect --role listitem --count 0 --stays 1000`. Run `app http GET /api/notes --json []`.
- **saving via add-button.** With a slow API, add a note. Run `app start DELAY_MS=4000`. Run `app open`. Run `app expect --role status --has-text "Up to date"`. Run `app aria-fill --accessible-name Note --text "Slow note"`. Run `app aria-click --accessible-name Add`. Proof: the row reads "saving" first, and the API holds the note afterwards. Run `app expect --role listitem --has-text saving`. Run `app http GET /api/notes --includes "Slow note"`.

## Gotchas

- Add is disabled for one frame after the text arrives, and Enter does nothing while it is. Wait for it to be enabled.
- The "saved" label lasts only until the next list load. Do not wait for it. Wait for the stored note.
