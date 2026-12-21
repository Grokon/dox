---
type: DOX Area
title: Hooks
description: Tool-call hooks module and Node command hooks that announce owning docs and remind at Stop
x-dox-paths: ["plugin/hooks/**", "plugin/lib/toolcall.ts", "plugin/lib/turn.ts"]
---
# Purpose

Two runtimes. A hooks module (`plugin/hooks/register.ts`) runs inside Claude Code and handles the tool-call path: announce owning docs on Read/Edit/Write/NotebookEdit, deny edits in strict mode, record touched files, regenerate `index.md`. Node command hooks (`plugin/lib/turn.ts`, started by `node plugin/lib/cli.ts hook`) handle `SessionStart`, `UserPromptSubmit` and `Stop`.

# Local Contracts

- `plugin/hooks/register.ts` is wiring only; its decisions live in `plugin/lib/toolcall.ts` (pure: `denial`, `settle`) so tests can call them directly.
- No Node inside the module: files and processes go through `$`.
- The context key for per-context state is a subagent's id or `main`.
- `hooks.json` wires `SessionStart` (startup|resume|clear|compact), `UserPromptSubmit` and `Stop` to the Node command, plus `"modules": ["./register.ts"]`.
- The module cannot hear a compaction. The `SessionStart` command hook writes `<session id>.compact` into the state folder; when that mark changes, the module forgets which docs each context was told about or read (touched files are kept).
- Without `CLAUDE_PLUGIN_DATA` neither side keeps state; nothing is written elsewhere.
- The Stop reminder uses `decision: "block"`. State is kept under `CLAUDE_PLUGIN_DATA`, shared by the module and the command hooks.
- `strict` is a per-user plugin option (default off): an Edit/Write of a file is refused until its owning docs were read in that context.

# Work Guidance

- Behaviour is fixed by `tests/hooks.test.ts` and described for users in the README ("What happens while you work", "Limitations"); when semantics change, change all three together.
- `claude plugin validate ./plugin` type-checks the module.

# Verification

`npm test` (`tests/hooks.test.ts`); `claude plugin validate ./plugin`.

# Open Questions

- Not exercised live: a subagent's edit, the reset on `/clear`, the toast when Node is missing, interactive sessions.
- The oldest Claude Code build that loads a hooks module is unknown.
