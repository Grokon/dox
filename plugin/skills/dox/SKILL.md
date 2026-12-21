---
name: dox
description: This skill should be used when creating, editing, moving, renaming or deleting files in `.dox/`, when a DOX message says that files of an area changed or that a file is owned by a doc, when an edit is refused with "DOX strict mode: read … before editing", when a "DOX lint" error is reported, or when the user asks to "document this area", "add a DOX area", "add a DOX topic", "update the docs tree", "which doc owns this file", "retire this doc". Covers the DOX doc format, choosing between an Area, a bridge Area and a Topic, writing style, and the closeout checklist.
allowed-tools: Bash(dox *)
---

# DOX docs tree

A repository's agent-facing docs live in `.dox/`. Each **Area** doc lists in `x-dox-paths` the paths it owns; **Topic** docs own no paths; `ROOT.md` holds what applies everywhere; `index.md` is generated from the frontmatter of the others.

## Commands

| Command | Use |
|---|---|
| `dox template area` / `topic` / `root` | Print a doc template (the files in this skill's `templates/`) |
| `dox format` | Print the full format reference (this skill's `references/format.md`) |
| `dox owner <path>` | Docs that own a file, general → specific |
| `dox lint` | Check the tree; errors must be fixed, warnings reviewed |
| `dox index --write` | Regenerate `.dox/index.md` after docs changed outside Claude Code |
| `dox open` | List all Open Questions |
| `dox uncovered` | Directories that no area owns |
| `dox stale` | Areas whose files changed in commits made after the doc was last committed (a hint, not an error) |

## Choose the type

- Code or files with their own contracts, commands or rules → **Area**. Prefer few areas that match how the project is really divided; one area per directory is too many.
- The part already has its own documentation (README, `AGENTS.md` of a sub-project) → **bridge Area**: add `x-dox-docs` pointing at it and keep only durable rules and links in the DOX doc. Never copy that documentation.
- Cross-cutting knowledge without paths (git workflow, releases, operations) → **Topic**.
- Something true of the whole repository → a section of `ROOT.md`, not a new doc.

## Create or change a doc

1. Start a new doc from a template: run `dox template area` or `dox template topic` and write the filled-in result directly into `.dox/` as `<kebab-case-name>.md`. (Use the commands rather than reading the plugin's files: the plugin lives outside the project.)
2. Fill in the frontmatter. Double-quote every glob. Quote any value that contains `: `. One line per value. The full rules, glob semantics and the meaning of every key are printed by `dox format` — run it before writing globs or unusual frontmatter.
3. Write the body sections in the template's order and delete the ones that would be empty. Replace every `<…>` placeholder.
4. Run `dox lint` and fix every error. Review the warnings: a glob that matches no files and a mention of a path that does not exist usually mean a typo.

Never edit `.dox/index.md` — it is regenerated when a doc is saved. Never write or change the `verified` key: it is a human's mark.

## Style

- Write for the agent that will work in the area next: what it must know before changing code there.
- Record stable contracts, not a diary. No change history, no dates of edits — that is what git is for.
- When something stops being true, delete it; do not explain what it used to be.
- State facts found in the code. What is unknown goes to `# Open Questions`, not into a guess.
- Keep a doc short enough to be read in full before every change in its area. Rationale belongs in commit messages.
- `# Verification` names a check that really exists; leave the section out otherwise.

## Closeout checklist

Run it when a DOX reminder names changed areas, and before finishing any task that changed owned files:

1. For each changed file, find its docs: `dox owner <path>`.
2. Decide per area: did the change alter the purpose, a contract, a command, inputs/outputs or the structure? If yes, update the most specific owning doc now. If no, leave it.
3. Resolve Open Questions the change answered; add ones it raised.
4. New directory or sub-project with no owner → propose an Area for it (`dox uncovered` shows the gaps).
5. Run `dox lint`.
6. Report in one line which docs were updated and which were intentionally left unchanged.

## Rename or retire

- Rename: rename the file, fix links to it in other docs, run `dox lint`.
- Retire: reduce the doc to a few lines with `status: deprecated` and `superseded_by: /<new-doc>.md`; delete it once nothing links to it.
