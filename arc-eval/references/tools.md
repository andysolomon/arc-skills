# Tools

Read this when you write a side. `run.sh` gets the request as `$PROMPT` and the model as `$MODEL`, starts in the work folder, and prints the tool's log. `tally.mjs` knows the logs below. Any other command works too: it gets pass or fail, its output is the reply, and its cost is `unknown` until someone adds an adapter to `ADAPTERS` in [../scripts/tally.mjs](../scripts/tally.mjs), with a saved log in `tests/logs/`.

| Tool | `run.sh` | `needs` |
|---|---|---|
| Claude Code | `claude -p "$PROMPT" --model "$MODEL" --output-format stream-json --verbose --permission-mode bypassPermissions --strict-mcp-config --no-session-persistence --settings '{"disableAllHooks":true}'` | `rw ~/.claude`, `env CLAUDE_CONFIG_DIR=~/.claude` |
| Codex | `codex exec --json --ephemeral --skip-git-repo-check --disable hooks --dangerously-bypass-approvals-and-sandbox -m "$MODEL" "$PROMPT"` | `rw ~/.codex` |
| Pi | `pi -p --mode json --no-session --no-extensions --no-mcp --model "$MODEL" "$PROMPT"` | `rw ~/.pi` |

- **Permissions are off, so the sandbox is what protects the machine.** It has the network and the tool's login. Leave out hooks and live MCP servers unless they are on trial. In Codex that takes `-c mcp_servers.<name>.enabled=false` for each server.
- **Mount a login folder `rw`, and never copy it.** A tool that renews its login in a copy logs the user out.
- **Mount what links point to.** `~/.claude/skills` or an `AGENTS.md` is often a link into another folder. A link to a folder that isn't mounted is a skill or a rule that is quietly missing.
- **To put a side's own version in the user's place,** use the second path: `ro AGENTS.md ~/.config/AGENTS.md`. Then ask each side, in a cheap run, which instructions it has.
- **A runtime in the home folder,** such as Node from a version manager, goes in the eval's own `needs`, so that checks have it too.
- **Set the effort** in `run.sh` when a tool has one, and name it in the result.
- **The first run of a side fills the provider's cache,** and later ones read it, so a single run can cost several times the next. Compare means, or ranges without the first.

Prices are in [../scripts/prices.json](../scripts/prices.json) with the date they were checked. Check them again when that is over a month ago. They are list prices, so on a subscription they are a measure of use and not a bill.

Without Linux there is no sandbox yet. Run the eval on a Linux machine, or with `--no-sandbox` in a virtual machine or an account you can throw away, and say so in the result.
