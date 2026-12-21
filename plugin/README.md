# DOX

A self-maintaining docs tree for a repository. Agent-facing docs live in `.dox/`; each doc declares the paths it owns. Claude is told which docs own a file it reads or edits, and is reminded to update them after a change that alters a contract.

- `/dox:init` — set up the tree (proposes it and waits for confirmation).
- `/dox:check` — check its health and propose fixes.

Install:

```
/plugin install dox --marketplace Grokon/dox
```

Needs Node.js 22.18 or newer on `PATH`.

The method, everything the plugin does, what it writes and its limitations: <https://github.com/Grokon/dox>
