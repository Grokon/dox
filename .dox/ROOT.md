---
type: DOX Root
title: DOX
description: Claude Code plugin and method that keeps agent-facing docs in .dox/, each doc owning repo paths
---
# Purpose

DOX keeps the docs an AI coding agent needs in one folder, `.dox/`. Each doc owns paths by glob; hooks tell Claude which docs own a file it reads or edits and remind it to update them after a contract change. This repository holds the method (README) and the Claude Code plugin in `plugin/`. It documents itself with its own method.

# Invariants

- TypeScript, no dependencies, no build step. Node 22.18+ runs the `.ts` files directly.
- `plugin/lib/core.ts` stays pure (no I/O, no imports): it runs under Node and inside Claude Code's hooks module.
- The docs folder is always `.dox/`; there is no change log (git is the history).
- The doc format is a profile of Open Knowledge Format v0.3; `index.md` is generated, never hand-edited.

# Working Style

- Run all tests with `npm test` (`node --test tests/*.test.ts`).
- Only `plugin/` is shipped to users; `tests/` is not.

# DOX Protocol

This repository keeps its agent-facing docs in `.dox/`. Each Area doc owns the paths listed in its `x-dox-paths`.

1. Before changing a file, read every DOX doc named as owning it, general → specific. For a task that spans areas, consult the index below.
2. After a change that alters an area's purpose, contracts, commands, inputs/outputs or structure, update its owning doc in the same task. Trivial changes may leave docs unchanged.
3. The more specific doc controls local detail; nothing overrides the Invariants above.
4. Change files with the Edit and Write tools, not shell redirection, so the docs tree can track the change.
5. Doc format and closeout steps: skill `dox`. The index is generated — never edit `.dox/index.md` by hand.

@index.md
