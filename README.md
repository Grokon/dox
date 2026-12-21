# DOX — a docs tree that keeps itself current

DOX is a way to keep the documentation an AI coding agent needs **next to the code and in step with it**, and a [Claude Code](https://claude.com/claude-code) plugin that does the routine part for you.

The idea in one paragraph: all agent-facing docs live in one folder, `.dox/`. Each doc says which paths of the repository it **owns**. When the agent opens a file, it is told which docs own that file and reads them before changing it. When it has changed files of an area, it is reminded to update that area's doc if the change altered a contract. The index of all docs is generated, never written by hand.

## Quick start

In Claude Code (2.1.275 or newer; needs Node.js 22.18+ on `PATH`):

```
/plugin install dox --marketplace Grokon/dox
```

Then run `/dox:init` in your repository. Details: [Install](#install).

## Contents

- [The method](#the-method) — usable without the plugin
- [The plugin](#the-plugin) — install, use, what it does and where
- [Limitations](#limitations)
- [Origin and credit](#origin-and-credit)
- [Planned improvements](#planned-improvements)

## The method

### The problem

An agent that edits a part of a codebase needs to know the local rules: what the module promises to others, which commands verify it, what must not be touched. A single large instruction file cannot hold that for every part of a repository, and files scattered through the tree go stale because nobody is reminded to update them.

### The docs tree

Everything lives in `.dox/` at the repository root, as plain Markdown with a small YAML header:

| Doc | What it holds |
|---|---|
| `ROOT.md` — exactly one | What the project is, invariants nothing may override, how to work here, and the short protocol below. It is loaded into every session |
| **Area** docs | One per part of the repository that has its own contracts or rules. An area lists the paths it owns as globs |
| **Topic** docs | Knowledge that belongs to no path: git workflow, releases, operations |
| `index.md` | Generated from the headers of the others: one line per doc |

An area doc looks like this:

```markdown
---
type: DOX Area
title: API auth
description: Auth layer of the HTTP API
x-dox-paths: ["src/api/auth/**"]
---
# Purpose
Login, sessions and token checks for the HTTP API.

# Local Contracts
- Session tokens expire after 24 h; clients rely on the `expires_at` field.

# Work Guidance
- Never log a token, not even at debug level.

# Verification
`npm test -- src/api/auth`

# Open Questions
- Should refresh tokens be rotated on every use?
```

There is no `parent` field. When several areas match a file — `src/**`, `src/api/**`, `src/api/auth/**` — all of them apply, from the most general to the most specific, and the more specific one controls local detail.

A part of the repository that already has its own documentation (a README, a sub-project's `AGENTS.md`) gets a **bridge** area: a short doc that points to that documentation with `x-dox-docs` and holds only the durable rules, never a copy.

### The protocol

1. **Before changing a file, read every doc that owns it**, general → specific.
2. **After a change that alters an area's purpose, contracts, commands, inputs/outputs or structure, update its doc in the same task.** Trivial changes leave docs alone.
3. The more specific doc controls local detail; nothing overrides the Root's invariants.
4. What is unknown goes into `# Open Questions` of the owning doc — not into a guess.
5. There is no change log. History is what git is for; a doc states what is true now.

### Writing the docs

- Write for the agent that will work in the area next: what it must know before touching code there.
- Record stable contracts, not a diary. When something stops being true, delete it.
- Keep a doc short enough to be read in full before every change in its area.
- `# Verification` names a check that really exists, or the section is left out.

The full format — every key, the YAML rules, the glob semantics — is in [`plugin/skills/dox/references/format.md`](plugin/skills/dox/references/format.md). The format is a profile of the [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format) v0.3, so a `.dox/` folder is a valid OKF bundle.

### Using it without the plugin

The docs are plain Markdown and work on their own:

- Put one line into the project's `CLAUDE.md`: `@.dox/ROOT.md`. `ROOT.md` ends with the line `@index.md`, so the root doc and the index are loaded into every session.
- The agent then follows the protocol from `ROOT.md` by itself, finding owners through the index.
- Keep the index current and check the tree with the CLI from this repository (Node 22.18 or newer, nothing to install):

```bash
node path/to/dox/plugin/lib/cli.ts index --write
```

```bash
node path/to/dox/plugin/lib/cli.ts lint
```

`lint` exits with 1 on errors, so it can gate CI.

What the plugin adds is the part people and agents forget: telling the agent *which* docs own the file in front of it, and reminding it after the change.

## The plugin

### Requirements

- Claude Code. Developed and tested on version 2.1.353, on Linux (WSL2). Part of the plugin is a hooks module that runs inside Claude Code; the oldest version that loads such modules has not been established.
- Node.js **22.18 or newer** on `PATH`. The plugin's scripts are TypeScript files that Node runs directly; there is no build step and no dependency to install. Tested on Node 26.
- git — optional. Without it, changes made through the shell are not noticed.

### Install

In Claude Code, one step (2.1.275 or newer):

```
/plugin install dox --marketplace Grokon/dox
```

On an older version, two steps:

```
/plugin marketplace add Grokon/dox
/plugin install dox@dox
```

From a terminal, for one project only:

```bash
claude plugin install dox --marketplace Grokon/dox --scope project
```

Every collaborator installs the plugin themself. Those who do not still get the docs and the index through the `CLAUDE.md` import.

### Start

Run `/dox:init` in the repository. Claude surveys the code and the existing documentation, proposes a tree — a Root, a handful of Areas, Topics where the material exists — and **waits for your confirmation** before writing anything. Then it writes `.dox/`, adds the `@.dox/ROOT.md` line to `CLAUDE.md` (creating the file if needed) and checks the result.

If `CLAUDE.md` already describes the repository — architecture, commands, conventions — `/dox:init` also offers to **move** that description into the tree, so that it is not kept in two places: what applies everywhere goes to `ROOT.md`, the rest to the areas and topics it belongs to. Sections that are not about the repository, such as personal preferences, stay. This is a separate question and the default is to leave the file untouched. When `AGENTS.md` is a symlink to the same file, think twice: other agents do not follow the import.

The root doc and the index load from the **next** session on. Review what was written and commit it.

Run on a repository that already has a tree, `/dox:init` proposes additions only.

### What happens while you work

| When | What the plugin does |
|---|---|
| Claude reads or edits a file | Adds a note to the tool's result: `DOX: src/api/auth/login.ts is owned by .dox/api.md → .dox/api-auth.md. Read them before changing this file.` Each doc is announced once per context, and again after a context compaction; a subagent is told separately |
| Claude edits a doc in `.dox/` | Regenerates `.dox/index.md` at once |
| Claude finishes a turn in which files of an area changed — through its edit tools, the shell, or a commit | Stops it once with the list of areas and files: update the doc if a contract changed, or say in one line that no update is needed. Each file is reminded once per session; a file whose doc was edited after it is not reminded |
| A session starts | Regenerates the index if it is out of date (after a merge or a manual edit) and reports, one line each: lint errors, the number of open questions |

The reminder at the end of a turn is the only place where the plugin spends a model turn.

### Commands

| Command | Does |
|---|---|
| `/dox:init` | Sets up the tree, or proposes additions to an existing one |
| `/dox:check` | Runs all checks, summarizes them and proposes fixes: lint, docs whose code changed after them, directories no area owns, open questions |

The skill `dox` — the format, the choice between Area, bridge and Topic, the writing rules, the closeout checklist — is loaded by Claude itself when it works on the docs.

While the plugin is enabled, Claude can also run the CLI as `dox`:

| | |
|---|---|
| `dox owner <path>` | Docs that own a path, general → specific |
| `dox lint [--fast] [--json]` | Check the tree; exit code 1 on errors |
| `dox index [--write] [--json]` | Print the index; `--write` updates `.dox/index.md` |
| `dox stale` | Areas whose files changed in commits made after the doc's last commit |
| `dox open` | All open questions |
| `dox uncovered [--depth N]` | Directories that no area owns |
| `dox template <root\|area\|topic>`, `dox format` | Print a doc template, the format reference |

Outside the plugin's own skills Claude Code asks for permission before running `dox`, like any other shell command. To skip the prompt, allow `Bash(dox *)` in your settings.

### Strict mode

By default the plugin only informs. With the option **Strict mode** switched on (in the plugin's settings), an `Edit` or `Write` is refused until Claude has read the docs that own the file — and again after a context compaction, when those docs have left the context. Reading is never refused.

### What the plugin writes, and where

- `.dox/index.md` in your repository — regenerated when docs change and at session start. It is a tracked file: after a merge that touched docs on both sides, resolve a conflict in it with `dox index --write`.
- Its own state, outside the repository, in the plugin's data folder (`~/.claude/plugins/data/…/state/`): per session, the list of files Claude changed, the files already reminded about, a git snapshot taken at each prompt (the `HEAD` commit, and the modification times and sizes of uncommitted files — no file contents), and a mark left at each context compaction. Files older than a week are removed.

It sends nothing anywhere.

## Limitations

- The note about owners arrives **with the result** of the read or edit. For an existing file that is before the change, because Claude reads a file before editing it. For a new file created in one step the note comes right after the write; only strict mode stops an edit beforehand.
- Changes made through the shell are noticed at the end of the turn, not when they happen, and only in a git repository.
- That detection is a heuristic: a file you change yourself *while* a turn is running is attributed to that turn. Pulls, branch switches and changes of more than 50 files in one turn are deliberately ignored.
- A file is reminded about once per session, even if it is changed again later in a way that matters.
- Without Node 22.18+ the session-start report and the end-of-turn reminder do not work; the owner notes still do.
- The hooks module depends on an API of Claude Code that may change between versions, and an organization's policy may restrict such modules. If it does not load, only the end-of-turn reminder (based on git) remains.
- Started from a subdirectory of the repository, Claude Code treats `@.dox/ROOT.md` as an import from outside the working directory and asks once whether to allow it. The files are the repository's own; allow it, or start Claude from the repository root. In non-interactive mode the import is skipped silently; the plugin then points Claude at the files.
- The `@.dox/ROOT.md` import is a Claude Code feature. Other agents that read the same instruction file (for example through an `AGENTS.md` symlink) see only that line and do not follow it — keep what they need in the file itself.
- One docs tree per checkout; nested `.dox/` folders are not merged.
- The whole index is always in context: about one line per doc.
- Windows without WSL has not been tested.

## Origin and credit

The protocol — read the docs on the way to the file, update the nearest owning doc after a meaningful change — comes from [agent0ai/dox](https://github.com/agent0ai/dox), a single `AGENTS.md` that makes an agent build and walk a hierarchy of `AGENTS.md` files. It works with any agent and needs no installation; if that is what you want, use it.

This project keeps that protocol and changes the mechanics:

| | agent0ai/dox | this project |
|---|---|---|
| Where docs live | An `AGENTS.md` in each directory | One folder, `.dox/` |
| How the agent finds the docs for a file | Walks the tree from the root, following each file's index | Docs declare owned paths as globs; the plugin matches the path and tells the agent |
| Index | Kept by the agent in each file | Generated from the docs' headers |
| Reminder to update | The instruction itself | A hook at the end of the turn |
| Needs | Nothing | Claude Code and Node for the plugin; nothing for the docs themselves |

## Development

```bash
npm test
```

runs the test suite (`node:test`, no dependencies).

To try a working copy: `claude --plugin-dir ./plugin`.

To release a change of the plugin, raise `version` in `plugin/.claude-plugin/plugin.json` in the same commit. Claude Code detects an update only by that field; users then get it with `/plugin marketplace update dox`.

The repository documents itself with its own method: see [`.dox/`](.dox/ROOT.md).

## Planned improvements

- **Subfolders in `.dox/` for large repositories.** Today all docs sit directly in `.dox/`; a name prefix (`api-auth.md`, `api-billing.md`) is the only grouping. That is deliberate while trees are small: ownership comes from globs alone, and a folder hierarchy would be a second structure people expect to mean something. Once a real repository reaches about 40 docs, subfolders will be added as pure grouping, with no effect on ownership. Flat trees will stay valid.
- **Section indexes loaded on demand.** The whole index is always in context, about one line per doc. With a hundred docs that is the larger cost, and subfolders alone do not remove it; the two changes belong together.

## License

[MIT](LICENSE)
