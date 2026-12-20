# Delete a note

A person chooses a note with the arrow keys, presses d, and answers y to delete it or n to keep it.

## Sub-features

- `remove` deletes the chosen note, and only that one, from the list and the notes file.
- `keep` leaves every note where it was when the answer is n or Escape.
- `nothing` says there is nothing to delete when the list is empty.

## How to get to it (user POV)

- `d-key` Press d in the list, then y, n or Escape. Surface: `key list d`, `key delete y`, `key delete n`, `key delete Escape`.

## Driving it with tui

Preconditions:

- A new instance. Each path adds the notes it needs with a, as a person would.

- **remove via d-key.** Add two notes, choose the older one, delete it. Run `tui key a`. Run `tui type "Buy milk"`. Run `tui key Enter`. Run `tui key a`. Run `tui type "Call the bank"`. Run `tui key Enter`. Run `tui expect --line "> Call the bank"`. Run `tui key Down`. Run `tui key d`. Run `tui expect --line 'Delete "Buy milk"? y/n'`. Run `tui key y`. Proof: only the note that was not chosen is left, in the list and in the file. Run `tui expect --line 'Deleted "Buy milk".'`. Run `tui expect --line "> Call the bank"`. Run `tui expect --line "Jot: 1 note"`. Run `app file notes.json --includes "Call the bank"`.
- **keep via d-key.** Add a note, press d, answer n. Run `tui key a`. Run `tui type "Buy milk"`. Run `tui key Enter`. Run `tui key d`. Run `tui expect --line 'Delete "Buy milk"? y/n'`. Run `tui key n`. Proof: the note is still there, on screen and in the file. Run `tui expect --line "Kept it."`. Run `tui expect --line "> Buy milk"`. Run `app file notes.json --includes "Buy milk"`.
- **nothing via d-key.** Press d with no notes. Run `tui expect --line "Jot: 0 notes"`. Run `tui key d`. Proof: Jot says so and stays on the list. Run `tui expect --line "Nothing to delete."`. Run `tui expect --line "a add  d delete  Up/Down choose  q quit"`.

## Gotchas

- `Deleted "Buy milk".` holds the deleted note's text, so `--shows "Buy milk" --absent` fails after a delete that worked. Check whole lines.
