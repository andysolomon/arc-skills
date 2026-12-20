# Add a note

A person presses a, types a note and presses Enter. The note goes to the top of the list and into the notes file.

## Sub-features

- `save` puts the note at the top of the list, chosen, and in the notes file.
- `erase` takes back the last character typed with Backspace.
- `refuse-blank` keeps the prompt open, says why, and stores nothing while the note is only spaces.
- `cancel` leaves the prompt with Escape and stores nothing.

## How to get to it (user POV)

- `a-key` Press a in the list, type, then Enter or Escape. Surface: `key list a`, `key add Enter`, `key add Escape`, `key add BSpace`.

## Driving it with tui

Preconditions:

- A new instance with no notes.

- **save via a-key.** Press a, type a note, press Enter. Run `tui key a`. Run `tui expect --line "New note:"`. Run `tui type "Buy milk"`. Run `tui key Enter`. Proof: the note is chosen at the top of the list, and it is in the notes file. Run `tui expect --line "> Buy milk"`. Run `tui expect --line "Jot: 1 note"`. Run `app file notes.json --includes "Buy milk"`.
- **erase via a-key.** Type one letter too many, take it back, then save. Run `tui key a`. Run `tui type "Buy milkk"`. Run `tui expect --line "New note: Buy milkk"`. Run `tui key BSpace`. Run `tui key Enter`. Proof: the note is saved without the extra letter. Run `tui expect --line "> Buy milk"`. Run `app file notes.json --includes '"Buy milk"'`.
- **refuse-blank via a-key.** Type three spaces and press Enter. Run `tui key a`. Run `tui type "   "`. Run `tui key Enter`. Proof: the prompt is still open and says why, and the list is still empty. Run `tui expect --line "A note needs some text."`. Run `tui expect --line "New note:"`. Run `tui expect --line "Jot: 0 notes"`. Run `app file notes.json --absent`.
- **cancel via a-key.** Type a note and press Escape. Run `tui key a`. Run `tui type "Buy milk"`. Run `tui key Escape`. Proof: the list is back, says nothing was added, and is still empty. Run `tui expect --line "Nothing added."`. Run `tui expect --line "Jot: 0 notes"`. Run `app file notes.json --absent`.

## Gotchas

- `tui type` sends each character as a key of its own, and Jot draws after each read, so a fast typist's keys can arrive together. Wait for the screen, not for a time.
- Jot writes the notes file only when a note is saved or deleted, so a new instance has no file at all.
