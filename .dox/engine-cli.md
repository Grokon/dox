---
type: DOX Area
title: Core library and CLI
description: Pure doc/glob/owner core, the Node docs-tree layer, and the dox CLI
x-dox-paths: ["plugin/lib/core.ts", "plugin/lib/dox.ts", "plugin/lib/cli.ts", "plugin/bin/**"]
---
# Purpose

`core.ts` is the pure core (frontmatter reader, glob matching, owners, index text, open questions). `dox.ts` is the Node layer: finding the DOX root, loading docs, index write, lint, `stale`, `uncovered`, and the CLI as `run(argv, cwd)`. `plugin/lib/cli.ts` only calls `run()` and sets stdout, stderr and the exit code. `plugin/bin/dox` is the sh shim put on Claude's PATH.

# Local Contracts

- `core.ts` has no I/O and no imports; the hooks module imports it too.
- Only `.dox/*.md` is scanned (no subfolders); `index.md` is skipped; every other `.md` needs a `type`.
- An area owns paths only if its type is `DOX Area`, it has no frontmatter errors and its status is not `deprecated`. A doc with any frontmatter error is skipped whole.
- A new `index.md` gets `okf_version: "0.3"`; an existing one keeps its frontmatter. Deprecated docs are not listed, only counted.
- CLI commands the skills rely on: `index`, `lint`, `owner`, `uncovered`, `open`, `stale`, `template`, `format`. `hook` is the entry for the command hooks.

# Work Guidance

- Glob and YAML rules are specified in `plugin/skills/dox/references/format.md`; keep code and that file in step.
- `plugin/lib/cli.ts` also hosts `dox hook`, the entry for the command hooks in [hooks](hooks.md).

# Verification

`npm test` (`tests/dox.test.ts`).
