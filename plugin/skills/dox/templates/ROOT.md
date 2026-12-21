---
type: DOX Root
title: <project name>
description: <one line saying what this repository is>
---
# Purpose

<Two to four lines: what the project is for and who uses it.>

# Invariants

<Rules that nothing in the docs tree may override, one per bullet. Delete this section if there are none yet.>

# Working Style

<What applies everywhere: how to build and test, conventions shared by all areas.>

# DOX Protocol

This repository keeps its agent-facing docs in `.dox/`. Each Area doc owns the paths listed in its `x-dox-paths`.

1. Before changing a file, read every DOX doc named as owning it, general → specific. For a task that spans areas, consult the index below.
2. After a change that alters an area's purpose, contracts, commands, inputs/outputs or structure, update its owning doc in the same task. Trivial changes may leave docs unchanged.
3. The more specific doc controls local detail; nothing overrides the Invariants above.
4. Change files with the Edit and Write tools, not shell redirection, so the docs tree can track the change.
5. Doc format and closeout steps: skill `dox`. The index is generated — never edit `.dox/index.md` by hand.

# Open Questions

<Unresolved questions that belong to no single area, one per bullet. Delete this section when it is empty.>

@index.md
