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
- Note whether `CLAUDE.md` (or `.claude/CLAUDE.md`) already describes the repository — architecture, commands, conventions — and whether `AGENTS.md` is the same file (a symlink) or other agents' files point at it.

## 2. Propose the tree and wait

Present a table: file name, type, title, globs, and one line on what the doc will hold.

- One `ROOT.md`.
- **Areas** for the parts that have their own contracts or rules — usually three to eight. Match how the project is really divided; not one area per directory. A sub-project with its own README or `AGENTS.md` becomes a bridge Area (`x-dox-docs`).
- **Topics** only for cross-cutting knowledge that the existing material actually contains (git workflow, release steps).
- List what stays uncovered on purpose.

### Content that is already in CLAUDE.md

Only on a new tree, and only when the instruction file describes the repository in some detail: propose to **move** that description into the tree, so that it is not kept in two places that drift apart. Add to the proposal:

- for each section of the file, where it would go: `ROOT.md` for what applies everywhere (what the project is, invariants, commands, working style), an Area for what concerns that area's paths, a Topic for cross-cutting conventions;
- what would stay in the file: everything that is not a description of the repository — personal preferences, instructions for other tools or skills, imports;
- a warning, when `AGENTS.md` is the same file or a symlink to it: other agents do not follow `@` imports, so after a move they would see none of this content. Recommend leaving the file as it is in that case, unless the user says only Claude Code is used here.

Ask it as a separate choice: move the content, or leave the file untouched and only add the import line. Leaving is the default; without an explicit yes, nothing is removed from the file.

Then **ask the user to confirm or adjust, and stop.** Write nothing before the answer.

## 3. Write the docs

Print the templates with `dox template root`, `dox template area` and `dox template topic`, and the format rules with `dox format` — run that one before writing any frontmatter. (Use these commands rather than reading the plugin's files: the plugin lives outside the project.)

- **Never overwrite an existing file.** On an existing tree leave `ROOT.md` and every existing doc as they are; before writing a new doc, check that its name is free.
- On a new tree create `.dox/ROOT.md` from the root template. Keep the `# DOX Protocol` section as it is and keep the last line, a bare `@index.md`.
- Create one file per confirmed Area and Topic, directly in `.dox/`, named in kebab-case.
- When the user chose to move content from `CLAUDE.md`: carry every fact of the moved sections into the docs — reorganize, do not summarize away. Leave the file itself alone until step 5.
- Write only what the code and the existing documents show. Keep each doc short. What is unknown goes to `# Open Questions`; delete sections that would be empty; leave no `<…>` placeholder behind.
- Double-quote every glob.

## 4. Connect it to CLAUDE.md

The tree loads through one import line, `@.dox/ROOT.md`.

- If either `CLAUDE.md` or `.claude/CLAUDE.md` already contains `@.dox/ROOT.md` or `@../.dox/ROOT.md`, change nothing.
- Otherwise add the line to **one** file: the root `CLAUDE.md` if it exists, else `.claude/CLAUDE.md` (there the path is `@../.dox/ROOT.md`). Append it as the last line, on a line of its own, outside any code block. Do not remove or rewrite anything else in this step.
- If neither file exists, create `CLAUDE.md` containing only that line.

## 5. Check

Run `dox index --write`, then `dox lint`. Fix every error. Look at each warning: a glob that matches no files is usually a typo.

Only if the user chose to move content from `CLAUDE.md`, and only now that the docs are written and lint reports no errors:

1. Go through the moved sections one by one and confirm that each fact is in a doc; add what is missing.
2. If the file has changes that are not committed, or is not tracked by git, say so and keep a copy of it next to the original (`CLAUDE.md.before-dox`) — otherwise the removed text cannot be recovered.
3. Cut the moved sections from the file. Keep its title, add one line saying that the description of the repository now lives in `.dox/`, keep the sections that stay, and keep the import as the last line.

## 6. Hand over

Tell the user:

- which files were created and which existing file got the import line;
- if content was moved: which section went to which doc, what stayed in the file, and how to get the old text back (`git show HEAD:CLAUDE.md`, or the copy);
- that `ROOT.md` and the index load automatically **from the next session** (imports are read when a session starts);
- that started from a subdirectory, Claude Code asks once whether to allow the import of files outside that directory — it is this repository's own `.dox/`;
- what is listed under Open Questions;
- that the new files are not committed.

Then read `.dox/ROOT.md` and `.dox/index.md`, so that this session has them too.
