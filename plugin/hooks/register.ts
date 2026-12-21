// DOX hooks module: the tool-call path. It runs inside Claude Code, where there is no Node —
// files and processes go through `$`. The decisions are in lib/toolcall.ts; this file only wires them.
import type { EngineInterface, Register } from 'claude-code'

import type { Doc } from '../lib/core.ts'
import { DOX, docFromText, indexText } from '../lib/core.ts'
import type { Call, CallState } from '../lib/toolcall.ts'
import { PATH_TOOLS, denial, newState, relOf, settle } from '../lib/toolcall.ts'

let startDir = ''
let root: string | null = null // DOX root: the directory that holds .dox/ROOT.md
let state: CallState = newState()
let dataDir: string | null = null // the plugin's data folder; null: keep no state
let compactSeen = ''
let isSaving = false
let isUnsaved = false
const parsed = new Map<string, { size: number; mtimeMs: number; doc: Doc }>()

const slashes = (p: string) => p.replaceAll('\\', '/').replace(/\/+$/, '')

/** Nearest directory at or above `start` that contains .dox/ROOT.md. */
async function findRoot($: EngineInterface, start: string): Promise<string | null> {
  for (let dir = slashes(start); ; dir = dir.slice(0, dir.lastIndexOf('/'))) {
    if (await $.fs.exists(`${dir}/${DOX}/ROOT.md`)) {
      return dir
    }
    if (!dir.includes('/')) {
      return null
    }
  }
}

/** The docs, re-reading only files whose size or mtime changed since the last call. */
async function loadDocs($: EngineInterface, dir: string): Promise<Doc[]> {
  const entries = (await $.fs.list(dir)).filter(
    entry => entry.kind === 'file' && entry.name.endsWith('.md') && entry.name !== 'index.md',
  )
  const docs = await Promise.all(
    entries.map(async entry => {
      const hit = parsed.get(entry.name)
      if (hit !== undefined && hit.size === entry.size && hit.mtimeMs === entry.mtimeMs) {
        return hit.doc
      }
      const doc = docFromText(entry.name, await $.fs.read(`${dir}/${entry.name}`))
      parsed.set(entry.name, { size: entry.size, mtimeMs: entry.mtimeMs, doc })

      return doc
    }),
  )

  return docs.sort((a, b) => (a.name < b.name ? -1 : 1))
}

async function refreshIndex($: EngineInterface, dir: string, docs: readonly Doc[]): Promise<void> {
  const file = `${dir}/index.md`
  const existing = (await $.fs.exists(file)) ? await $.fs.read(file) : null
  const text = indexText(docs, existing, dir.split('/').at(-2) ?? '')
  if (text !== existing) {
    await $.fs.write(file, text)
  }
}

/** A state file of the current session (its id changes on /clear), or null without a data folder. */
async function stateFile($: EngineInterface, suffix: string): Promise<string | null> {
  return dataDir === null ? null : `${dataDir}/state/${await $.session.id()}.${suffix}`
}

/** True once after each compaction. This module cannot hear one: the SessionStart command hook leaves a mark. */
async function wasCompacted($: EngineInterface): Promise<boolean> {
  const file = await stateFile($, 'compact')
  if (file === null || !(await $.fs.exists(file))) {
    return false
  }
  const mark = await $.fs.read(file)
  if (mark === compactSeen) {
    return false
  }
  compactSeen = mark

  return true
}

async function saveTouched($: EngineInterface): Promise<void> {
  isUnsaved = true
  if (isSaving) {
    return // the running save loops once more: calls made in parallel must not interleave their writes
  }
  isSaving = true
  try {
    while (isUnsaved) {
      isUnsaved = false
      // the Stop hook (Node) reads this file: one line per changed file; only this module writes it
      const file = await stateFile($, 'touched.jsonl')
      if (file !== null) {
        const lines = [...state.touched].map(touched => `${JSON.stringify({ path: touched })}\n`)
        await $.fs.write(file, lines.join(''))
      }
    }
  } finally {
    isSaving = false
  }
}

async function begin($: EngineInterface, cwd: string): Promise<void> {
  startDir = slashes(cwd)
  state = newState()
  parsed.clear()
  compactSeen = ''
  dataDir = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA || null
  root = await findRoot($, startDir)
  if (root === null) {
    return
  }
  const file = await stateFile($, 'touched.jsonl')
  if (file !== null && (await $.fs.exists(file))) {
    // a resumed session keeps what it changed before
    for (const line of (await $.fs.read(file)).split('\n').filter(l => l !== '')) {
      state.touched.add(String((JSON.parse(line) as { path?: unknown }).path))
    }
  }
  const node = await $.process.run(['node', '--version'], { timeoutMs: 3000 }).catch(() => null)
  const [, major = '0', minor = '0'] = /^v(\d+)\.(\d+)/.exec(node?.stdout ?? '') ?? []
  if (Number(major) < 22 || (Number(major) === 22 && Number(minor) < 18)) {
    $.ui.toast('DOX: Node 22.18+ is not on PATH — the session-start report and the Stop reminder are off.')
  }
}

function callOf(e: unknown, base: string): Call | null {
  const input = e as { tool?: unknown; file_path?: unknown; notebook_path?: unknown; agentId?: unknown }
  const target = input.file_path ?? input.notebook_path
  const rel = typeof target === 'string' ? relOf(base, target) : null
  if (typeof input.tool !== 'string' || !PATH_TOOLS.includes(input.tool) || rel === null) {
    return null
  }

  return {
    tool: input.tool,
    rel,
    context: typeof input.agentId === 'string' ? input.agentId : 'main',
    prefix: base === startDir ? '' : `${base}/`,
  }
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await begin($, e.cwd).catch(() => undefined) // on any failure the plugin stays inert

    return next(e)
  })

  on('session.end', ($, e, next) => {
    if (e.reason === 'clear') {
      state = newState() // /clear starts a new session without a session.start
    }

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const base = root
    if (base === null) {
      const ran = await next(e)
      const written = (e as { file_path?: unknown }).file_path
      if (ran.deny === undefined && typeof written === 'string' && slashes(written).endsWith(`/${DOX}/ROOT.md`)) {
        root = await findRoot($, startDir).catch(() => null) // /dox:init has just created the tree
      }

      return ran
    }
    const call = callOf(e, base)
    const docs = call === null ? null : await loadDocs($, `${base}/${DOX}`).catch(() => null)
    if (call === null || docs === null) {
      return next(e)
    }
    if (await wasCompacted($).catch(() => false)) {
      state = { ...newState(), touched: state.touched } // the docs left the context: announce and require them again
    }
    const refusal = options.strict === true ? denial(docs, state, call) : null
    if (refusal !== null) {
      return { deny: refusal }
    }

    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError === true) {
      return ran
    }
    try {
      const changed = state.touched.size
      const { note, isDocEdit } = settle(docs, state, call)
      if (isDocEdit) {
        await refreshIndex($, `${base}/${DOX}`, await loadDocs($, `${base}/${DOX}`))
      }
      if (state.touched.size !== changed) {
        await saveTouched($)
      }

      return note === null ? ran : { ...ran, context: [...(ran.context ?? []), note] }
    } catch {
      return ran // never fail a tool call that succeeded
    }
  }).catch(($, e, next) => next(e))
}
