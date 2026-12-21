// What to do about one Read / Edit / Write / NotebookEdit call: deny it (strict mode), note the owning docs,
// record the change. Pure — hooks/register.ts wires it to Claude Code, tests call it directly.
import type { Doc } from './core.ts'
import { DOX, oneLine, owners } from './core.ts'

export const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit']
export const PATH_TOOLS = ['Read', ...EDIT_TOOLS]

/** Per session. A context key is a subagent's id or 'main': each has its own context window. */
export type CallState = {
  announced: Map<string, Set<string>> // context key -> docs it was told about
  read: Map<string, Set<string>> // context key -> docs it read or wrote
  noted: Set<string> // context keys already told "you are editing DOX docs"
  touched: Set<string> // files changed by Edit/Write/NotebookEdit, relative to the DOX root
}

export type Call = {
  tool: string
  rel: string // target, relative to the DOX root
  context: string
  prefix: string // put before root-relative paths shown to the model: '' when the session started at the DOX root
}

export function newState(): CallState {
  return { announced: new Map(), read: new Map(), noted: new Set(), touched: new Set() }
}

/** POSIX path of `file` relative to `root`; null when it is not under it. */
export function relOf(root: string, file: string): string | null {
  const base = root.replaceAll('\\', '/').replace(/\/+$/, '')
  const full = file.replaceAll('\\', '/')

  return full.startsWith(`${base}/`) && full.length > base.length + 1 ? full.slice(base.length + 1) : null
}

const docName = (rel: string) => (rel.startsWith(`${DOX}/`) ? rel.slice(DOX.length + 1) : null)

function setOf(map: Map<string, Set<string>>, key: string): Set<string> {
  const existing = map.get(key)
  if (existing !== undefined) {
    return existing
  }
  const created = new Set<string>()
  map.set(key, created)

  return created
}

/** Strict mode: the refusal for an edit whose owning docs this context has not read; null to let it run. */
export function denial(docs: readonly Doc[], state: CallState, call: Call): string | null {
  if (!EDIT_TOOLS.includes(call.tool) || docName(call.rel) !== null) {
    return null
  }
  const read = state.read.get(call.context)
  const unread = owners(docs, call.rel).filter(d => read?.has(d.name) !== true)
  if (unread.length === 0) {
    return null
  }

  return `DOX strict mode: read ${unread.map(d => `${call.prefix}${DOX}/${d.name}`).join(', ')} before editing ${call.rel}.`
}

/** After a call that succeeded: updates `state`; returns the note for the model, if any. */
export function settle(
  docs: readonly Doc[],
  state: CallState,
  call: Call,
): { note: string | null; isDocEdit: boolean } {
  const isEdit = EDIT_TOOLS.includes(call.tool)
  const name = docName(call.rel)

  if (name !== null) {
    setOf(state.read, call.context).add(name) // whoever wrote a doc has it in context too
    if (!isEdit) {
      return { note: null, isDocEdit: false }
    }
    const notes: string[] = []
    if (!state.noted.has(call.context)) {
      state.noted.add(call.context)
      notes.push('DOX: you are editing DOX docs — follow skill `dox` for the format.')
    }
    if (name === 'index.md') {
      notes.push(
        `DOX: ${DOX}/index.md is generated from the docs' frontmatter and has just been regenerated; change the docs, not the index.`,
      )
    }

    return { note: notes.length > 0 ? notes.join('\n') : null, isDocEdit: true }
  }

  if (isEdit) {
    state.touched.add(call.rel)
  }
  const announced = setOf(state.announced, call.context)
  const read = state.read.get(call.context)
  const fresh = owners(docs, call.rel).filter(d => !announced.has(d.name) && read?.has(d.name) !== true)
  if (fresh.length === 0) {
    return { note: null, isDocEdit: false } // unowned, or already told: do not nag
  }
  for (const doc of fresh) {
    announced.add(doc.name)
  }
  // x-dox-docs values come from the repo: one line each, capped
  const also = [...new Set(fresh.flatMap(d => d.docs))].map(t => `${call.prefix}${oneLine(t).slice(0, 200)}`)
  const chain = fresh.map(d => `${call.prefix}${DOX}/${d.name}`).join(' → ')
  const it = fresh.length + also.length === 1 ? 'it' : 'them'
  const ask = isEdit ? `Read ${it} and check this change against ${it}.` : `Read ${it} before changing this file.`

  return {
    note: `DOX: ${call.rel} is owned by ${chain}${also.length > 0 ? ` (also: ${also.join(', ')})` : ''}. ${ask}`,
    isDocEdit: false,
  }
}
