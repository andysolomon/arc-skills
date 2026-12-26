# Logs and long sessions

## Audit logs that exist

`node <skill-dir>/scripts/tally.mjs --log <file>...` gives tokens and list cost for logs that a command line run printed. Add `--model <id>` where the log names none.

The history that a tool keeps for itself, such as `~/.claude/projects/*.jsonl`, is another format. Before you add it up, count each message id once, because one reply spans several lines there. Copy it first, and don't quote the user's words into a report.

Look for what repeats: tokens read from the cache are the size of the context times the number of turns, so a long session's cost is mostly there. A log shows what was spent, not what another way would have cost. That takes a comparison.

## Test what happens late in a session

1. Build the session once: one run for each turn, resumed each time, with the user's real turns and `reply only` where no work is wanted. Build it in `~/work`, the path a run has in the sandbox, because some tools file sessions by path. Leave out `--no-session-persistence`, `--ephemeral` and `--no-session` here.
2. Save the log of the last turn as `sides/<side>/base.jsonl`, for every side that starts from it.
3. In each side's `run.sh`, start from a copy of that session, so that runs don't see each other: `claude --resume <id> --fork-session`, `codex exec fork <id>`, `pi --fork <id>`. This is cheap while the provider's cache still holds the session.
4. After a resume, Codex reports the tokens of the whole session, and so do older versions of Claude Code. `tally.mjs` takes the base off. Check it on the pilot: a short turn that costs more than the session did means that it wasn't.

A side that hands its work to a new thread or a subagent pays for the handoff too. Put both commands in one `run.sh`.
