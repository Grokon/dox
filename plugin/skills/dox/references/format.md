# DOX doc format

Every doc is a Markdown file directly in `.dox/` (no subfolders) with YAML frontmatter. The format is a profile of the Open Knowledge Format (OKF) v0.3: only `type` is required, and keys the tools do not know are left alone.

## Frontmatter

```yaml
---
type: DOX Area
title: API auth
description: Auth layer of the HTTP API
x-dox-paths: ["src/api/auth/**"]
x-dox-docs: ["src/api/auth/README.md"]
status: stable
---
```

| Key | Meaning |
|---|---|
| `type` | `DOX Root`, `DOX Area` or `DOX Topic`. Required |
| `title` | Short name; the link text in the index |
| `description` | One line; shown in the index next to the title |
| `x-dox-paths` | Area only: globs of the paths the area owns |
| `x-dox-docs` | Area only, optional: the area's own documentation elsewhere in the repo (a bridge, see below) |
| `status` | Optional: `draft`, `stable` or `deprecated`. A deprecated doc owns nothing and is left out of the index |
| `superseded_by` | Only with `status: deprecated`: the doc that replaces this one, as `/new-name.md` |
| `generated` | Optional provenance: `{ by: "claude-code/<model id>", at: "<RFC 3339 date-time>" }`. Add it to a doc you create only when you know the current date and time; never invent a time |
| `verified` | A human's mark that the doc was checked. Never write or change it |

### How to write the values

The tools read these keys with a small YAML reader. Outside the rules below a doc is reported by `dox lint` as an error and owns nothing until fixed.

- A plain value must not contain `: ` and must not start with one of ``[ { | > & * ! % @ ` `` — put such a value in double quotes: `title: "API: auth"`.
- A ` #` (space, hash) starts a comment, and so does a `#` at the start of a value: quote a value that contains either.
- One line per value. No multi-line strings (`|`, `>`).
- Lists are either one line, `x-dox-paths: ["src/**", "lib/**"]`, or one `- item` per line.
- **Always double-quote globs**: `*`, `{` and `[` have a meaning in YAML.
- Any other key (`generated`, `verified`, your own `x-…` keys) may hold any YAML.

## Types

- **DOX Root** — exactly one, `.dox/ROOT.md`. Project identity, invariants nothing may override, the working style, the short protocol. It must end with a bare line `@index.md` (outside any code block): that line loads the index into context.
- **DOX Area** — owns part of the repository through `x-dox-paths`.
- **Bridge area** — an Area whose part of the repo already has its own documentation (a README, a sub-project's `AGENTS.md`). List that documentation in `x-dox-docs`; keep in the DOX doc only the durable rules and the links. Never copy the documentation into the DOX doc.
- **DOX Topic** — owns no paths: git workflow, releases, operations. Found through the index when a task matches.

## Globs in `x-dox-paths`

- Relative to the directory that contains `.dox/`. Forward slashes, case-sensitive. No leading `/` or `./`, no `..`.
- `**` is any number of path segments, zero included: `src/**` matches `src/a` and `src/a/b/c`, but not `src` itself.
- `*` and `?` stay inside one segment and match dotfiles. `{a,b}` is either of them. `[abc]` and `[!abc]` are character classes.
- A pattern ending in `/` means everything under that directory. A pattern with no wildcard matches that path and everything under it — `src/api` works for a directory.
- Two areas must not list the identical glob.

### Which area wins

Several areas may match one file; all of them apply, from the most general to the most specific. Specificity is the number of leading segments without wildcards: `src/api/**` → 2, `**/*.sql` → 0. Ties go by file name. There is no `parent` key — the hierarchy comes from the globs. The more specific doc controls local detail; nothing overrides the Root's invariants.

## Body

Sections in this order; leave out the ones that would be empty:

```markdown
# Purpose
# Ownership
# Local Contracts
# Work Guidance
# Verification
# Open Questions
```

- `# Verification` names a check that really exists — a command, a CI job. Leave the section out otherwise.
- `# Open Questions` is a bullet list; `dox open` collects it from all docs. Questions that belong to no area go into `ROOT.md`.
- Relative links resolve from `.dox/`: `[auth](api-auth.md)`, `[readme](../src/api/README.md)`.

## The index

`.dox/index.md` is generated from the frontmatter of the other docs: `# Areas` and `# Topics`, one line per doc with its title, description and globs. Never edit it. It is rewritten when a doc is edited through Claude Code and at session start; run `dox index --write` after changing docs any other way.
