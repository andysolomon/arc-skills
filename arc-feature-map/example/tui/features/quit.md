# Quit

A person leaves Jot, with q or with Ctrl-C, and gets the terminal back with nothing lost.

## Sub-features

- `quit` says goodbye and ends Jot with exit code 0.

## How to get to it (user POV)

- `q-key` Press q in the list. Surface: `key list q`.
- `ctrl-c` Press Ctrl-C in the list. Surface: `key list C-c`.

## Driving it with tui

Preconditions:

- A new instance with no notes.

- **quit via q-key.** Press q. Run `tui expect --line "Jot: 0 notes"`. Run `tui key q`. Proof: Jot has ended with exit code 0, and its last screen says goodbye. Run `tui expect --exited 0`. Run `tui expect --line "Bye."`.
- **quit via ctrl-c.** Press Ctrl-C. Run `tui expect --line "Jot: 0 notes"`. Run `tui key C-c`. Proof: Jot has ended with exit code 0, and its last screen says goodbye. Run `tui expect --exited 0`. Run `tui expect --line "Bye."`.

## Gotchas

- Jot reads the keyboard raw, so Ctrl-C is a key it handles, not a signal that kills it. Exit code 0, not 130, is what proves that.
