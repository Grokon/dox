---
type: DOX Area
title: Tests
description: node:test suites for the core, CLI and hooks logic
x-dox-paths: ["tests/**"]
---
# Purpose

`dox.test.ts` covers the core and CLI; `hooks.test.ts` covers the hook decisions; `helpers.ts` builds throwaway repos with a `.dox/` tree.

# Work Guidance

- Tests call `run(argv, cwd)` and the pure hook functions in-process; only one test starts the CLI as a process (the `plugin/bin/dox` shim); `helpers.ts` runs git to build repos.

# Verification

`npm test`
