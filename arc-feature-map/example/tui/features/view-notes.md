# View notes

A person opens Jot and reads their notes, newest first, and moves between them with the arrow keys.

## Sub-features

- `empty` says how to add the first note when there are none.
- `reopen` shows the notes kept from the last time Jot ran.
- `choose` moves the marker down and up the list.

## How to get to it (user POV)

- `open` Start Jot. Surface: none, because the inventory lists keys, and starting Jot is running bin/jot.
- `arrow-keys` Press Down and Up in the list. Surface: `key list Up`, `key list Down`.

## Driving it with tui

Preconditions:

- A new instance with no notes.

- **empty via open.** Start Jot. Run `app start`. Proof: the screen says there are no notes and how to add one. Run `tui expect --line "Jot: 0 notes"`. Run `tui expect --line "No notes yet. Press a to add one."`.
- **reopen via open.** Add a note, close Jot, start it again. Run `tui key a`. Run `tui type "Buy milk"`. Run `tui key Enter`. Run `tui expect --line "> Buy milk"`. Run `app stop tui`. Run `app start tui`. Proof: the new Jot shows the note it read from the file. Run `tui expect --line "> Buy milk"`. Run `tui expect --line "Jot: 1 note"`.
- **choose via arrow-keys.** Add two notes, move down, then up. Run `tui key a`. Run `tui type "Buy milk"`. Run `tui key Enter`. Run `tui key a`. Run `tui type "Call the bank"`. Run `tui key Enter`. Run `tui key Down`. Run `tui expect --line "> Buy milk"`. Run `tui key Up`. Proof: the marker is back on the newest note, and the other is not marked. Run `tui expect --line "> Call the bank"`. Run `tui expect --line "Buy milk"`.

## Gotchas

- `app stop tui` ends the tmux server and Jot with it, and leaves the instance's folder, where the notes file is. `app start tui` starts a new Jot on the same file.
