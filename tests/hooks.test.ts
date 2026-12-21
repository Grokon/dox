// Phase 2 tests: the tool-call decision (pure) and the Node command hooks (stdin JSON -> stdout JSON).
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'

import { docFromText } from '../plugin/lib/core.ts'
import type { Call } from '../plugin/lib/toolcall.ts'
import { denial, newState, relOf, settle } from '../plugin/lib/toolcall.ts'
import { hook, runHook } from '../plugin/lib/turn.ts'
import { area, repo, tmpDir } from './helpers.ts'

// ------------------------------------------------------- tool calls (module)

const DOCS = [
  docFromText('api.md', area('API', ['src/api/**'], 'x-dox-docs: ["src/api/README.md"]\n')),
  docFromText('auth.md', area('Auth', ['src/api/auth/**'])),
  docFromText('old.md', area('Old', ['src/**'], 'status: deprecated\n')),
]
const call = (tool: string, rel: string, context = 'main', prefix = ''): Call => ({ tool, rel, context, prefix })

test('relOf', () => {
  assert.equal(relOf('/repo', '/repo/src/a.py'), 'src/a.py')
  assert.equal(relOf('/repo/', '/repo/.dox/api.md'), '.dox/api.md')
  assert.equal(relOf('C:\\repo', 'C:\\repo\\src\\a.py'), 'src/a.py')
  for (const outside of ['/repo', '/repo/', '/repo-sibling/a.py', '/etc/passwd', 'src/a.py']) {
    assert.equal(relOf('/repo', outside), null, outside)
  }
})

test('settle: owners are announced once per context, general to specific', () => {
  const state = newState()
  assert.equal(
    settle(DOCS, state, call('Read', 'src/api/auth/login.py')).note,
    'DOX: src/api/auth/login.py is owned by .dox/api.md → .dox/auth.md (also: src/api/README.md). Read them before changing this file.',
  )
  assert.equal(settle(DOCS, state, call('Read', 'src/api/auth/other.py')).note, null) // both already announced
  assert.equal(settle(DOCS, state, call('Edit', 'src/api/auth/login.py')).note, null)
  // a subagent has its own context: it is told again, and after an edit the wording changes
  const sub = settle(DOCS, state, call('Edit', 'src/api/auth/login.py', 'agent-1', '/repo/'))
  assert.match(sub.note ?? '', /owned by \/repo\/\.dox\/api\.md → \/repo\/\.dox\/auth\.md \(also: \/repo\/src\/api\/README\.md\)/)
  assert.match(sub.note ?? '', /check this change against them/)
  assert.equal(settle(DOCS, state, call('Read', 'web/x.css')).note, null) // unowned: no nagging
  assert.equal(settle(DOCS, state, call('Read', 'src/top.py')).note, null) // only a deprecated area matches
})

test('settle: docs already read are not announced', () => {
  const state = newState()
  assert.deepEqual(settle(DOCS, state, call('Read', '.dox/api.md')), { note: null, isDocEdit: false })
  assert.match(settle(DOCS, state, call('Read', 'src/api/auth/login.py')).note ?? '', /owned by \.dox\/auth\.md\. Read it before changing this file\./)
})

test('settle: only edits are recorded as touched, and never docs', () => {
  const state = newState()
  settle(DOCS, state, call('Read', 'src/api/a.py'))
  settle(DOCS, state, call('Write', 'src/api/b.py'))
  settle(DOCS, state, call('NotebookEdit', 'nb.ipynb', 'agent-1'))
  settle(DOCS, state, call('Edit', '.dox/api.md'))
  assert.deepEqual([...state.touched], ['src/api/b.py', 'nb.ipynb'])
})

test('settle: editing docs asks for an index refresh and notes the skill once', () => {
  const state = newState()
  const first = settle(DOCS, state, call('Write', '.dox/new.md'))
  assert.equal(first.isDocEdit, true)
  assert.match(first.note ?? '', /skill `dox`/)
  assert.deepEqual(settle(DOCS, state, call('Edit', '.dox/new.md')), { note: null, isDocEdit: true })
  assert.match(settle(DOCS, state, call('Edit', '.dox/index.md')).note ?? '', /index\.md is generated/)
})

test('denial: strict mode wants every owning doc read in this context', () => {
  const state = newState()
  const edit = call('Edit', 'src/api/auth/login.py')
  assert.equal(denial(DOCS, state, edit), 'DOX strict mode: read .dox/api.md, .dox/auth.md before editing src/api/auth/login.py.')
  settle(DOCS, state, call('Read', '.dox/api.md'))
  assert.match(denial(DOCS, state, edit) ?? '', /read \.dox\/auth\.md before/)
  settle(DOCS, state, call('Edit', '.dox/auth.md')) // writing a doc counts as having read it
  assert.equal(denial(DOCS, state, edit), null)
  assert.notEqual(denial(DOCS, state, call('Write', 'src/api/auth/new.py', 'agent-1')), null) // per context
  for (const free of [call('Read', 'src/api/auth/login.py', 'x'), call('Edit', '.dox/api.md', 'x'), call('Edit', 'web/a.css', 'x')]) {
    assert.equal(denial(DOCS, state, free), null, `${free.tool} ${free.rel}`)
  }
})

// --------------------------------------------------------------- Node hooks

type Output = { decision?: string; reason?: string; hookSpecificOutput?: { additionalContext?: string } } | null

/** A repo with an `api` area, a data folder, and `fire(event)` to run a hook as Claude Code would. */
function session(startIn = '') {
  const r = repo()
  const data = tmpDir('doxdata-')
  r.w('src/api/a.py', '1\n')
  r.w('web/x.css', '1\n')
  r.w('.dox/api.md', area('API', ['src/api/**']))
  const start = path.join(r.root, startIn)
  const fire = (event: string, extra: object = {}) =>
    hook(
      { hook_event_name: event, session_id: 's-1', cwd: start, ...extra },
      { CLAUDE_PROJECT_DIR: start, CLAUDE_PLUGIN_DATA: data },
    ) as Output
  const context = (out: Output) => out?.hookSpecificOutput?.additionalContext ?? ''
  /** What the hooks module does after an Edit: record the file. */
  const touch = (...files: string[]) => {
    fs.mkdirSync(path.join(data, 'state'), { recursive: true })
    fs.writeFileSync(path.join(data, 'state', 's-1.touched.jsonl'), files.map(f => `${JSON.stringify({ path: f })}\n`).join(''))
  }
  /** Sets a file's mtime to `seconds` from now, so "doc older than the change" does not depend on timing. */
  const age = (file: string, seconds: number) => {
    const at = new Date(Date.now() + seconds * 1000)
    fs.utimesSync(path.join(r.root, file), at, at)
  }
  age('.dox/api.md', -60)
  const commit = (message: string) => {
    r.git('add', '-A')
    r.git('commit', '-qm', message)
  }

  return { ...r, data, fire, context, touch, age, commit }
}

test('hooks: inert without a DOX root', () => {
  const dir = tmpDir('doxnone-')
  const data = tmpDir('doxdata-')
  for (const event of ['SessionStart', 'UserPromptSubmit', 'Stop']) {
    const input = { hook_event_name: event, session_id: 's-1', cwd: dir, source: 'startup' }
    assert.equal(hook(input, { CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_DATA: data }), null)
  }
  assert.deepEqual(fs.readdirSync(data), [])
})

test('SessionStart: repairs the index and says so once', () => {
  const s = session()
  assert.match(s.context(s.fire('SessionStart', { source: 'startup' })), /\.dox\/index\.md was regenerated/)
  assert.match(fs.readFileSync(path.join(s.root, '.dox/index.md'), 'utf8'), /\[API\]\(api\.md\)/)
  assert.equal(s.fire('SessionStart', { source: 'startup' }), null)
  s.w('.dox/web.md', area('Web', ['web/**']))
  assert.equal(s.fire('SessionStart', { source: 'compact' }), null) // regenerated, but Claude Code re-reads it itself
  assert.match(fs.readFileSync(path.join(s.root, '.dox/index.md'), 'utf8'), /\[Web\]\(web\.md\)/)
})

test('SessionStart: lint errors, open questions, subdirectory pointer', () => {
  const s = session('src/api')
  for (const n of [1, 2, 3, 4, 5, 6]) {
    s.w(`.dox/bad${n}.md`, '# no frontmatter\n')
  }
  s.w('.dox/q.md', '---\ntype: DOX Topic\n---\n# Open Questions\n\n- One?\n- Two?\n')
  const text = s.context(s.fire('SessionStart', { source: 'resume' }))
  assert.equal(text.split('\n').filter(l => l.startsWith('DOX lint: .dox/bad')).length, 5)
  assert.match(text, /DOX lint: \+1 more/)
  assert.match(text, /2 open question\(s\)/)
  assert.match(text, /\.\.\/\.\.\/\.dox\/index\.md was regenerated/) // shown relative to where the session started
  assert.ok(text.includes(`DOX root is ${s.root}; if ROOT.md and the index are not in your context, read ${s.root}/.dox/ROOT.md`))
})

test('SessionStart compact: re-lists the docs of touched areas', () => {
  const s = session()
  s.fire('SessionStart', { source: 'startup' })
  assert.equal(fs.existsSync(path.join(s.data, 'state', 's-1.compact')), false)
  assert.equal(s.fire('SessionStart', { source: 'compact' }), null) // nothing touched yet
  // the mark that makes the hooks module forget which docs the context has seen
  assert.match(fs.readFileSync(path.join(s.data, 'state', 's-1.compact'), 'utf8'), /^\d+$/)
  s.touch('src/api/a.py', 'web/x.css')
  assert.match(s.context(s.fire('SessionStart', { source: 'compact' })), /changed earlier in this session: \.dox\/api\.md — re-read/)
})

test('SessionStart startup: removes state older than a week', () => {
  const s = session()
  s.touch('src/api/a.py')
  const old = path.join(s.data, 'state', 'old-session.turn.jsonl')
  fs.writeFileSync(old, '')
  const longAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
  fs.utimesSync(old, longAgo, longAgo)
  s.fire('SessionStart', { source: 'startup' })
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'state')), ['s-1.touched.jsonl'])
})

test('Stop: reminds about a touched file once per session', () => {
  const s = session()
  assert.equal(s.fire('Stop'), null) // nothing changed; no touched file at all
  s.touch('src/api/a.py', 'web/x.css', '.dox/api.md')
  const out = s.fire('Stop')
  assert.equal(out?.decision, 'block')
  assert.match(out?.reason ?? '', /files of these areas changed — API \(\.dox\/api\.md\): src\/api\/a\.py\. If a change affects/)
  assert.equal(s.fire('Stop'), null)
  // a file the module records after a Stop (a background subagent) is reminded at the next one
  s.w('src/api/b.py', '1\n')
  s.touch('src/api/a.py', 'src/api/b.py')
  assert.match(s.fire('Stop')?.reason ?? '', /: src\/api\/b\.py\. If/)
})

test('Stop: never when already continuing, never for a doc updated after the change', () => {
  const s = session()
  s.touch('src/api/a.py')
  assert.equal(s.fire('Stop', { stop_hook_active: true }), null)
  s.age('.dox/api.md', 60) // the doc was edited after the file
  assert.equal(s.fire('Stop'), null)
  s.age('src/api/a.py', 120) // ...and the file changed again later
  assert.equal(s.fire('Stop')?.decision, 'block')
})

test('Stop: lists at most ten files per area, paths relative to the start directory', () => {
  const s = session('src')
  const files = Array.from({ length: 12 }, (_, i) => `src/api/f${String(i).padStart(2, '0')}.py`)
  for (const file of files) {
    s.w(file, '1\n')
  }
  s.touch(...files)
  const reason = s.fire('Stop')?.reason ?? ''
  assert.match(reason, /API \(\.\.\/\.dox\/api\.md\): api\/f00\.py, .*api\/f09\.py, \+2 more\./)
  assert.ok(!reason.includes('f10.py'))
  assert.equal(s.fire('Stop'), null) // the two not shown were reminded too
})

test('Stop + git: shell edits and commits made during the turn are seen', () => {
  const s = session()
  s.git('init', '-q')
  s.commit('init')
  s.fire('UserPromptSubmit')
  assert.equal(s.fire('Stop'), null)

  s.fire('UserPromptSubmit')
  s.w('src/api/a.py', 'edited through the shell\n')
  s.w('web/x.css', 'unowned\n')
  assert.match(s.fire('Stop')?.reason ?? '', /: src\/api\/a\.py\. If/)

  s.fire('UserPromptSubmit')
  s.w('src/api/c.py', 'new and committed in the same turn\n')
  s.commit('add c')
  assert.match(s.fire('Stop')?.reason ?? '', /: src\/api\/c\.py\. If/)
})

test('Stop + git: a file dirty before the turn is not blamed on it', () => {
  const s = session()
  s.git('init', '-q')
  s.commit('init')
  s.w('src/api/a.py', 'the user edited this before asking\n')
  s.w('src/api/new.py', 'untracked before the turn\n')
  s.fire('UserPromptSubmit')
  assert.equal(s.fire('Stop'), null)
  s.w('src/api/a.py', 'and now the turn changed it too\n')
  assert.match(s.fire('Stop')?.reason ?? '', /: src\/api\/a\.py\. If/)
})

test('Stop + git: guards — HEAD moved sideways, or too many files', () => {
  const s = session()
  s.git('init', '-q')
  s.commit('one')
  s.w('src/api/a.py', '2\n')
  s.commit('two')
  s.fire('UserPromptSubmit')
  s.git('reset', '-q', '--hard', 'HEAD~1') // the baseline commit is no longer an ancestor of HEAD
  assert.equal(s.fire('Stop'), null)

  s.fire('UserPromptSubmit')
  for (let i = 0; i < 51; i += 1) {
    s.w(`src/api/gen${i}.py`, '1\n')
  }
  assert.equal(s.fire('Stop'), null)
  s.touch('src/api/gen0.py') // what the module recorded still counts
  assert.match(s.fire('Stop')?.reason ?? '', /: src\/api\/gen0\.py\. If/)
})

test('UserPromptSubmit: the baseline is kept while a background task is running', () => {
  const background = { background_tasks: [{ status: 'running' }] }
  for (const [stopInput, isReminded] of [[background, true], [{}, false]] as const) {
    const s = session()
    s.git('init', '-q')
    s.commit('init')
    s.fire('UserPromptSubmit')
    assert.equal(s.fire('Stop', stopInput), null)
    s.w('src/api/a.py', 'changed by the background task through the shell\n')
    s.fire('UserPromptSubmit', { prompt: '<task-notification>…' })
    assert.equal(s.fire('Stop') !== null, isReminded)
  }
})

test('hooks: no git, no data folder, bad input', () => {
  const s = session()
  assert.equal(s.fire('UserPromptSubmit'), null)
  assert.ok(!fs.existsSync(path.join(s.data, 'state', 's-1.baseline.json')))
  s.touch('src/api/a.py')
  assert.equal(s.fire('Stop')?.decision, 'block')

  const input = { hook_event_name: 'Stop', session_id: 's-1', cwd: s.root }
  assert.equal(hook(input, { CLAUDE_PROJECT_DIR: s.root }), null) // nowhere to keep state: stay silent
  assert.equal(hook({ ...input, session_id: '../../x' }, { CLAUDE_PROJECT_DIR: s.root, CLAUDE_PLUGIN_DATA: s.data }), null)
  assert.ok(!fs.existsSync(path.join(s.data, '..', 'x.turn.jsonl'))) // a session id is never used as a path
  assert.equal(hook({ ...input, hook_event_name: 'PreCompact' }, { CLAUDE_PROJECT_DIR: s.root, CLAUDE_PLUGIN_DATA: s.data }), null)

  assert.equal(runHook('not json', { CLAUDE_PLUGIN_DATA: s.data }), '') // an internal error: no output, a log line
  assert.match(fs.readFileSync(path.join(s.data, 'dox.log'), 'utf8'), /SyntaxError/)
  assert.equal(runHook('not json', {}), '')
  assert.match(runHook(JSON.stringify({ ...input, session_id: 's-2' }), { CLAUDE_PROJECT_DIR: s.root, CLAUDE_PLUGIN_DATA: s.data }), /^$/)
})
