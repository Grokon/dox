---
name: init
description: Set up a DOX docs tree in this repository - survey the code, propose a Root doc with Areas and Topics, and after confirmation write `.dox/` and the `@.dox/ROOT.md` import in CLAUDE.md. On a repository that already has a tree, proposes additions only.
disable-model-invocation: true
argument-hint: "[notes on how to divide the repository]"
allowed-tools: Bash(dox *)
---

# Initialize the DOX docs tree

Notes from the user, if any: $ARGUMENTS

## 1. Look at what exists

- Run `dox uncovered --depth 2`. It works before a tree exists and lists the directories with file counts.
- If `.dox/ROOT.md` exists, this is an existing tree: run `dox index` and `dox lint` too, and in the steps below propose **additions only** — never rewrite existing docs.
- Read what already describes the project: `README*`, `CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md` files (also in sub-projects), the main manifest (`package.json`, `pyproject.toml`, `Cargo.toml`, …), CI configuration.
- Look into the larger directories far enough to tell what each is for.

## 2. Propose the tree and wait

Present a table: file name, type, title, globs, and one line on what the doc will hold.

- One `ROOT.md`.
- **Areas** for the parts that have their own contracts or rules — usually three to eight. Match how the project is really divided; not one area per directory. A sub-project with its own README or `AGENTS.md` becomes a bridge Area (`x-dox-docs`).
- **Topics** only for cross-cutting knowledge that the existing material actually contains (git workflow, release steps).
- List what stays uncovered on purpose.

Then **ask the user to confirm or adjust, and stop.** Write nothing before the answer.

## 3. Write the docs

Print the templates with `dox template root`, `dox template area` and `dox template topic`, and the format rules with `dox format` — run that one before writing any frontmatter. (Use these commands rather than reading the plugin's files: the plugin lives outside the project.)

- **Never overwrite an existing file.** On an existing tree leave `ROOT.md` and every existing doc as they are; before writing a new doc, check that its name is free.
- On a new tree create `.dox/ROOT.md` from the root template. Keep the `# DOX Protocol` section as it is and keep the last line, a bare `@index.md`.
- Create one file per confirmed Area and Topic, directly in `.dox/`, named in kebab-case.
- Write only what the code and the existing documents show. Keep each doc short. What is unknown goes to `# Open Questions`; delete sections that would be empty; leave no `<…>` placeholder behind.
- Double-quote every glob.

## 4. Connect it to CLAUDE.md

The tree loads through one import line, `@.dox/ROOT.md`.

- If either `CLAUDE.md` or `.claude/CLAUDE.md` already contains `@.dox/ROOT.md` or `@../.dox/ROOT.md`, change nothing.
- Otherwise add the line to **one** file: the root `CLAUDE.md` if it exists, else `.claude/CLAUDE.md` (there the path is `@../.dox/ROOT.md`). Append it as the last line, on a line of its own, outside any code block. Never remove or rewrite what is already there.
- If neither file exists, create `CLAUDE.md` containing only that line.

## 5. Check

Run `dox index --write`, then `dox lint`. Fix every error. Look at each warning: a glob that matches no files is usually a typo.

## 6. Hand over

Tell the user:

- which files were created and which existing file got the import line;
- that `ROOT.md` and the index load automatically **from the next session** (imports are read when a session starts);
- that started from a subdirectory, Claude Code asks once whether to allow the import of files outside that directory — it is this repository's own `.dox/`;
- what is listed under Open Questions;
- that the new files are not committed.

Then read `.dox/ROOT.md` and `.dox/index.md`, so that this session has them too.
