---
type: DOX Area
title: Packaging and README
description: Marketplace and plugin manifests, package.json files, README, LICENSE
x-dox-paths: [".claude-plugin/**", "plugin/.claude-plugin/**", "plugin/package.json", "plugin/README.md", "plugin/LICENSE", "package.json", "README.md", "LICENSE"]
---
# Purpose

Distribution of the plugin from this GitHub repo: `.claude-plugin/marketplace.json` (marketplace `dox`, one plugin, source `./plugin`), `plugin/.claude-plugin/plugin.json` (name, version, `userConfig.strict`), the package files, and the public README that describes the method on its own terms.

# Local Contracts

- Marketplace and plugin are both named `dox` (installed as `dox@dox`).
- `plugin/package.json` has `"type": "module"` so Node loads `lib/*.ts` as ES modules; the root `package.json` only defines `npm test`.
- Requires Node 22.18+ on PATH; the README must state this and the plugin's limitations.

# Work Guidance

- Every change under `plugin/` that users should receive needs a new `version` in `plugin/.claude-plugin/plugin.json`, in the same commit. Claude Code detects an update only by that field: commits pushed without changing it never reach installed copies. Changes outside `plugin/` need no bump.
- GitHub Releases and tags are not used by Claude Code; they are optional.
- The README credits agent0ai/dox as the origin of the protocol.

# Verification

`claude plugin validate ./plugin --strict`.
