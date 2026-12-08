# copilot-env-guard

A GitHub Copilot `PreToolUse` hook port of `claude-env-rejector`. The hook prevents accidental secret exfiltration through `.env` files.

| Tool | Behavior |
| --- | --- |
| `view` | A `.env` or `.env.*` file, or a symlink to one, is denied. The deny reason carries the redacted file, so the agent still sees key names. |
| `edit`, `create`, `apply_patch` | Denied on `.env` files and symlinks to them. |
| `bash`, `powershell` | Denied if the command names a `.env` file. Git commands may name `.env.example` only. A commit message that mentions `.env` runs unless `git status` shows a `.env` file staged, modified or untracked. A `gh` or `az` PR title or body that mentions `.env` runs. |
| `grep` | Denied if a path is a `.env` file or the glob targets `.env` files. |

If the guard fails, the hook denies the call.

## Redaction

Each line keeps its position. Key names are kept. A value is kept only if it is empty, a boolean or null word, or a number of at most 10 digits under a non-secret key. Comments and other lines are replaced by markers. `view_range` applies after the whole file is redacted.

## Differences from the Claude mod

- Copilot hooks cannot change a tool result. The redacted content travels in the deny reason of the `view` call.
- `grep` over a directory can still return hits from `.env` files. The hook cannot filter results.
- MCP tools, hard links and commands that search a directory (`rg KEY .`) are not covered.
- The shell parser is POSIX only.

## Install

1. Install Node 24 or later.
2. Copy `hooks.example.json` to `~/.copilot/hooks/env-guard.json`. Fix the path.
3. Optional: write `~/.copilot/env-guard.json` with `{"enabled": false}` or `{"commitWrapper": "<regex>"}`. The regex marks a wrapper script that acts like `git commit`.

## Test

    node --test tests/commit.test.ts tests/redact.test.ts tests/guard.test.ts
