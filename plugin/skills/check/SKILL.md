---
name: check
description: Check the health of this repository's DOX docs tree - lint errors and warnings, areas whose code changed after their doc, directories no area owns, and open questions - then propose fixes.
disable-model-invocation: true
allowed-tools: Bash(dox *)
---

# Check the DOX docs tree

Run these four commands:

1. `dox lint` — errors (broken frontmatter, bad globs, a missing or outdated index) and warnings (globs that match no files, broken links, mentions of paths that do not exist).
2. `dox stale` — areas whose owned files changed in commits made after the doc was last committed. A hint only: most changes do not touch a doc's contract.
3. `dox uncovered` — directories that no area owns.
4. `dox open` — all Open Questions.

If `dox` reports that there is no `.dox/ROOT.md`, say that the tree is not set up and that `/dox:init` creates it; stop there.

## Report

Summarize, most important first:

1. **Errors** — each with its file and the fix.
2. **Warnings** — say for each whether it looks like a real problem or a false positive (the path check is a heuristic).
3. **Possibly outdated docs** — for the areas at the top of `dox stale`, compare what the doc says with what the commits changed (`git log` on the area's paths) and name the docs that are actually behind.
4. **Uncovered directories** — which deserve an Area and which can stay uncovered.
5. **Open questions** — the count, and any that the code now answers.

## Fix

Propose the fixes as a short list and **apply them only after the user confirms.** An outdated index is the one exception: `dox index --write` is always safe to run. For doc changes follow the skill `dox` (format, style, closeout).
