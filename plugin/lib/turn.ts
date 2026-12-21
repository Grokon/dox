// DOX command hooks under Node: SessionStart, UserPromptSubmit, Stop, and the state they keep between them.
// hooks/hooks.json runs `node lib/cli.ts hook` for each; the event comes on stdin.
import * as fs from 'node:fs'
import * as path from 'node:path'

import type { Doc } from './core.ts'
import { DOX, oneLine, openQuestions, owners } from './core.ts'
import { findRoot, git, lint, loadDocs, posix, real, writeIndex } from './dox.ts'

type HookInput = {
  hook_event_name?: string
  session_id?: string
  cwd?: string
  source?: string
  stop_hook_active?: boolean
  background_tasks?: { status?: string }[]
}
type Env = { CLAUDE_PROJECT_DIR?: string; CLAUDE_PLUGIN_DATA?: string }
type TurnEvent = { event: 'prompt' } | { event: 'stop'; isBackground: boolean } | { event: 'reminded'; files: string[] }
type Stat = [mtimeMs: number, size: number] | null
type Baseline = { head: string; dirty: Record<string, Stat> }

const MAX_GIT_CANDIDATES = 50 // more than this is a pull, codegen or a mass format, not Claude's turn
const MAX_FILES_SHOWN = 10
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Per-session files under ${CLAUDE_PLUGIN_DATA}/state/. Each has one writer: the module or these hooks. */
type Session = { root: string; start: string; file: (suffix: string) => string }

function jsonLines(file: string): unknown[] {
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return []
  }

  return text
    .split('\n')
    .filter(line => line !== '')
    .flatMap(line => {
      try {
        return [JSON.parse(line) as unknown]
      } catch {
        return [] // a torn line must not take the hook down
      }
    })
}

const events = (s: Session) => jsonLines(s.file('turn.jsonl')) as TurnEvent[]

function append(s: Session, event: TurnEvent): void {
  fs.mkdirSync(path.dirname(s.file('turn.jsonl')), { recursive: true })
  fs.appendFileSync(s.file('turn.jsonl'), `${JSON.stringify(event)}\n`)
}

/** Files the hooks module saw Edit/Write/NotebookEdit change, relative to the DOX root. */
function touched(s: Session): string[] {
  return jsonLines(s.file('touched.jsonl')).flatMap(row => {
    const file = (row as { path?: unknown } | null)?.path

    return typeof file === 'string' ? [file] : []
  })
}

function statOf(file: string): Stat {
  try {
    const stat = fs.statSync(file)

    return [stat.mtimeMs, stat.size]
  } catch {
    return null
  }
}

/** Files that differ from commit `head`, plus untracked ones — relative to the DOX root; null when git fails. */
function workingSet(root: string, head: string): string[] | null {
  const changed = git(root, ['diff', '--name-only', '--relative', '-z', head])
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z'])
  if (changed === null || untracked === null) {
    return null
  }

  return [...new Set(`${changed}\0${untracked}`.split('\0').filter(file => file !== ''))]
}

/** A path the model can open from where the session started. */
const shown = (s: Session, rel: string) => posix(path.relative(s.start, path.join(s.root, rel)))

// --------------------------------------------------------------- SessionStart

function removeOldState(dataDir: string): void {
  const stateDir = path.join(dataDir, 'state')
  let names: string[] = []
  try {
    names = fs.readdirSync(stateDir)
  } catch {
    return
  }
  for (const name of names) {
    const file = path.join(stateDir, name)
    if (Date.now() - (statOf(file)?.[0] ?? Date.now()) > WEEK_MS) {
      fs.rmSync(file, { force: true })
    }
  }
  const log = path.join(dataDir, 'dox.log')
  if ((statOf(log)?.[1] ?? 0) > 1024 * 1024) {
    fs.truncateSync(log)
  }
}

function sessionStart(s: Session, source: string, dataDir: string | undefined): object | null {
  const isRegenerated = writeIndex(s.root, loadDocs(s.root)) // repairs drift from merges and manual edits
  const docs = loadDocs(s.root)
  const lines: string[] = []

  if (isRegenerated && (source === 'startup' || source === 'resume')) {
    // on compact and clear Claude Code re-reads the imports itself, after this hook
    lines.push(
      `DOX: ${shown(s, `${DOX}/index.md`)} was regenerated from the docs' frontmatter — re-read it; the copy loaded at start-up is the old one.`,
    )
  }
  const errors = lint(s.root, docs, true).filter(problem => problem.severity === 'error')
  lines.push(...errors.slice(0, 5).map(problem => `DOX lint: ${problem.file}: ${problem.message}`))
  if (errors.length > 5) {
    lines.push(`DOX lint: +${errors.length - 5} more — run \`dox lint\`.`)
  }
  const open = docs.reduce((sum, doc) => sum + openQuestions(doc).length, 0)
  if (open > 0) {
    lines.push(`DOX: ${open} open question(s) in the docs — \`dox open\` lists them.`)
  }
  if (s.root !== s.start) {
    // started in a subdirectory: the @.dox/ROOT.md import of the ancestor CLAUDE.md may not have been loaded
    lines.push(
      `DOX root is ${s.root}; if ROOT.md and the index are not in your context, read ${s.root}/${DOX}/ROOT.md and ${s.root}/${DOX}/index.md.`,
    )
  }
  if (source === 'compact') {
    if (s.file('compact') !== '') {
      // the hooks module cannot hear a compaction; this mark makes it forget which docs the context has seen
      fs.mkdirSync(path.dirname(s.file('compact')), { recursive: true })
      fs.writeFileSync(s.file('compact'), String(Date.now()))
    }
    const names = new Set(touched(s).flatMap(file => owners(docs, file).map(doc => doc.name)))
    if (names.size > 0) {
      lines.push(
        `DOX: docs of the areas changed earlier in this session: ${[...names].map(name => shown(s, `${DOX}/${name}`)).join(', ')} — re-read them before further changes there.`,
      )
    }
  }
  if (source === 'startup' && dataDir !== undefined) {
    removeOldState(dataDir)
  }

  return lines.length === 0
    ? null
    : { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } }
}

// ----------------------------------------------------------- UserPromptSubmit

/** Takes the turn's git baseline, so Stop reports what changed during the turn, not before it. */
function userPromptSubmit(s: Session): null {
  const lastStop = events(s).findLast(event => event.event === 'stop')
  append(s, { event: 'prompt' })
  if (lastStop?.event === 'stop' && lastStop.isBackground) {
    // the turn is still open: this "prompt" is most likely a background task's notification,
    // and a new baseline would hide what that task changed through the shell
    return null
  }
  const head = git(s.root, ['rev-parse', 'HEAD'])?.trim() ?? ''
  const dirty = head === '' ? null : workingSet(s.root, head)
  if (dirty === null) {
    fs.rmSync(s.file('baseline.json'), { force: true }) // no git, or no commit yet: nothing to compare with

    return null
  }
  const baseline: Baseline = {
    head,
    dirty: Object.fromEntries(dirty.map(file => [file, statOf(path.join(s.root, file))])),
  }
  const tmp = `${s.file('baseline.json')}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(baseline))
  fs.renameSync(tmp, s.file('baseline.json'))

  return null
}

// ----------------------------------------------------------------------- Stop

/** Files changed since the turn's baseline, by any means (shell, commits) — heuristic, see the guards. */
function gitChanged(s: Session): string[] {
  let baseline: Baseline
  try {
    baseline = JSON.parse(fs.readFileSync(s.file('baseline.json'), 'utf8')) as Baseline
  } catch {
    return []
  }
  if (git(s.root, ['merge-base', '--is-ancestor', baseline.head, 'HEAD']) === null) {
    return [] // checkout, rebase or reset moved HEAD: the diff would blame the turn for other people's commits
  }
  const candidates = (workingSet(s.root, baseline.head) ?? []).filter(file => {
    const before = baseline.dirty[file]

    // already dirty before the turn and not written since -> not this turn's change
    return before === undefined || JSON.stringify(before) !== JSON.stringify(statOf(path.join(s.root, file)))
  })

  return candidates.length > MAX_GIT_CANDIDATES ? [] : candidates
}

function stop(s: Session, input: HookInput): object | null {
  if (input.stop_hook_active === true) {
    return null // already continuing because of a Stop hook: never loop
  }
  const docs = loadDocs(s.root)
  const reminded = new Set(events(s).flatMap(event => (event.event === 'reminded' ? event.files : [])))
  const changed = new Set([...touched(s), ...gitChanged(s)])
  const pending = new Map<Doc, string[]>()
  for (const file of [...changed].sort()) {
    const area = owners(docs, file).at(-1) // the most specific area speaks for the file
    if (area === undefined || reminded.has(file) || file.startsWith(`${DOX}/`)) {
      continue
    }
    const docTime = statOf(path.join(s.root, DOX, area.name))?.[0] ?? 0
    const fileTime = statOf(path.join(s.root, file))?.[0] ?? Infinity // a deleted file is always news
    if (docTime <= fileTime) {
      pending.set(area, [...(pending.get(area) ?? []), file])
    }
  }

  append(s, { event: 'stop', isBackground: input.background_tasks?.some(task => task.status === 'running') === true })
  if (pending.size === 0) {
    return null
  }
  append(s, { event: 'reminded', files: [...pending.values()].flat() }) // each file is reminded once per session

  const areas = [...pending].map(([area, files]) => {
    const more = files.length > MAX_FILES_SHOWN ? `, +${files.length - MAX_FILES_SHOWN} more` : ''
    const list = files.slice(0, MAX_FILES_SHOWN).map(file => shown(s, file))
    const title = oneLine(area.title).slice(0, 80) || area.name

    return `${title} (${shown(s, `${DOX}/${area.name}`)}): ${list.join(', ')}${more}`
  })

  return {
    decision: 'block',
    reason: `DOX: files of these areas changed — ${areas.join('; ')}. If a change affects an area's purpose, contracts, commands or structure, update its doc now; otherwise say in one line that no doc update is needed.`,
  }
}

// ---------------------------------------------------------------------- entry

export function hook(input: HookInput, env: Env): object | null {
  const start = env.CLAUDE_PROJECT_DIR ?? input.cwd ?? ''
  const id = input.session_id ?? ''
  const root = start === '' ? null : findRoot(start)
  if (root === null) {
    return null // inert until /dox:init
  }
  const dataDir = env.CLAUDE_PLUGIN_DATA
  // the id becomes a file name: accept only what a session id looks like
  const stateDir = dataDir === undefined || !/^[\w-]+$/.test(id) ? null : path.join(dataDir, 'state')
  const session: Session = {
    root,
    start: real(start),
    file: suffix => (stateDir === null ? '' : path.join(stateDir, `${id}.${suffix}`)), // '' reads as "no file"
  }

  if (input.hook_event_name === 'SessionStart') {
    return sessionStart(session, input.source ?? '', dataDir)
  }
  if (stateDir === null) {
    return null // without a place for state Stop would repeat itself every turn
  }
  if (input.hook_event_name === 'UserPromptSubmit') {
    return userPromptSubmit(session)
  }

  return input.hook_event_name === 'Stop' ? stop(session, input) : null
}

/** stdin JSON -> stdout JSON or nothing. Never throws: a broken hook must not break Claude's flow. */
export function runHook(stdin: string, env: Env): string {
  try {
    const out = hook(JSON.parse(stdin) as HookInput, env)

    return out === null ? '' : JSON.stringify(out)
  } catch (error) {
    try {
      const line = `${new Date().toISOString()} ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
      if (env.CLAUDE_PLUGIN_DATA !== undefined) {
        fs.appendFileSync(path.join(env.CLAUDE_PLUGIN_DATA, 'dox.log'), line)
      }
    } catch {
      // nowhere to log
    }

    return ''
  }
}
