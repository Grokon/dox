---
type: DOX Area
title: Skills and templates
description: The dox, init and check skills, the doc templates and the format reference
x-dox-paths: ["plugin/skills/**"]
---
# Purpose

`dox` is auto-invoked for creating or changing `.dox/` files and holds the protocol and closeout. `init` (`/dox:init`) proposes and writes a tree. `check` (`/dox:check`) checks its health. `plugin/skills/dox/templates/` and `plugin/skills/dox/references/format.md` are printed by `dox template` and `dox format`.

# Local Contracts

- Skills name only CLI commands and flags that exist in [the CLI](engine-cli.md).
- `format.md` must match the code's glob and YAML handling; the `ROOT.md` template keeps the `# DOX Protocol` section and the final bare `@index.md` line.
- `init` never overwrites an existing doc and adds one import line to `CLAUDE.md`. It removes content from `CLAUDE.md` only when the user explicitly chose to move it into the tree, only on a new tree, and only after the docs are written and lint has no errors.

# Work Guidance

- Keep SKILL.md lean (under 2,000 words), imperative.
- Filled-in templates must pass `dox lint`.

# Open Questions

- `/dox:check` has not been exercised.
