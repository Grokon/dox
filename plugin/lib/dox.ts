// DOX under Node: the docs tree on disk, git, lint, and the `dox` CLI. Node 22.18+ (runs .ts directly).
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { parseArgs } from 'node:util'

import type { Doc } from './core.ts'
import {
  AREA_T,
  DOX,
  ROOT_T,
  blankDoc,
  docFromText,
  expandBraces,
  globProblem,
  globRegex,
  indexText,
  isWild,
  openQuestions,
  owners,
  prose,
} from './core.ts'

export type Problem = { severity: 'error' | 'warning'; file: string; message: string }

export const posix = (p: string) => p.split(path.sep).join('/')

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

/** realpath that also works for a path that does not exist yet (a file about to be created). */
export function real(p: string): string {
  const abs = path.resolve(p)
  try {
    return fs.realpathSync(abs)
  } catch {
    const parent = path.dirname(abs)

    return parent === abs ? abs : path.join(real(parent), path.basename(abs))
  }
}

// ----------------------------------------------------------------------- tree

/** Nearest directory at or above `start` that contains .dox/ROOT.md, or null. */
export function findRoot(start: string): string | null {
  for (let dir = real(start); ; dir = path.dirname(dir)) {
    if (isFile(path.join(dir, DOX, 'ROOT.md'))) {
      return dir
    }
    if (path.dirname(dir) === dir) {
      return null
    }
  }
}

export function loadDocs(root: string): Doc[] {
  const dox = path.join(root, DOX)

  return fs
    .readdirSync(dox)
    .sort()
    .filter(name => name.endsWith('.md') && name !== 'index.md' && isFile(path.join(dox, name)))
    .map(name => {
      try {
        return docFromText(name, fs.readFileSync(path.join(dox, name), 'utf8'))
      } catch (error) {
        return blankDoc(name, [`cannot read: ${String(error)}`])
      }
    })
}

/** Path of `target` relative to the DOX root (POSIX), or null when it is outside. */
export function relPath(root: string, target: string): string | null {
  const base = real(root)
  const full = real(target)
  if (full !== base && !full.startsWith(base + path.sep)) {
    return null
  }

  return posix(path.relative(base, full)) || '.'
}

export function buildIndex(root: string, docs: readonly Doc[]): string {
  return indexText(docs, readText(path.join(root, DOX, 'index.md')), path.basename(real(root)))
}

/** Write .dox/index.md only when it differs. -> true when written. */
export function writeIndex(root: string, docs: readonly Doc[]): boolean {
  const file = path.join(root, DOX, 'index.md')
  const text = buildIndex(root, docs)
  if (readText(file) === text) {
    return false
  }
  const tmp = `${file}.${process.pid}.tmp` // two hooks may write at once: each renames its own complete file
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)

  return true
}

// ------------------------------------------------------------- git, file list

export function git(root: string, args: readonly string[], timeout = 2000): string | null {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      timeout,
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return null
  }
}

function fileList(root: string): string[] {
  const tracked = git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], 10_000)
  if (tracked !== null) {
    return tracked.split('\0').filter(f => f !== '')
  }
  const files: string[] = []
  const walk = (dir: string, prefix: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        files.push(prefix + entry.name)
      } else if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
        walk(path.join(dir, entry.name), `${prefix}${entry.name}/`)
      }
    }
  }
  walk(root, '')

  return files
}

// ----------------------------------------------------------------------- lint

/** fast = errors only: no file list, no git. */
export function lint(root: string, docs: readonly Doc[], isFast = false): Problem[] {
  const out: Problem[] = []
  const dox = path.join(root, DOX)
  const add = (severity: Problem['severity'], doc: string, message: string) => {
    out.push({ severity, file: doc === '' ? DOX : `${DOX}/${doc}`, message })
  }

  for (const d of docs) {
    for (const error of d.errors) {
      add('error', d.name, error)
    }
  }

  const roots = docs.filter(d => d.type === ROOT_T)
  const [rootDoc] = roots
  if (rootDoc === undefined || roots.length !== 1 || rootDoc.name !== 'ROOT.md') {
    add('error', '', `expected exactly one DOX Root, in ROOT.md; found: ${roots.map(d => d.name).join(', ') || 'none'}`)
  } else if (!/^@index\.md[ \t]*$/m.test(prose(rootDoc.body))) {
    add('error', 'ROOT.md', 'no bare `@index.md` line, so the index is not loaded into context')
  }

  const claimed = new Map<string, string>()
  for (const d of docs) {
    if (d.type === AREA_T && d.status !== 'deprecated' && d.paths.length === 0) {
      add('error', d.name, 'a DOX Area needs x-dox-paths; a doc that owns no paths is a DOX Topic')
    }
    for (const p of d.paths) {
      const problem = globProblem(p)
      if (problem !== null) {
        add('error', d.name, `x-dox-paths '${p}': ${problem}`)
      } else if (d.type === AREA_T && d.status !== 'deprecated') {
        const key = p.replace(/\/+$/, '')
        const other = claimed.get(key) ?? d.name
        claimed.set(key, other)
        if (other !== d.name) {
          add('error', d.name, `glob '${p}' is also claimed by ${other}`)
        }
      }
    }
    for (const target of d.docs) {
      const full = path.join(root, target)
      if (relPath(root, full) === null || !fs.existsSync(full)) {
        add('error', d.name, `x-dox-docs target does not exist inside the repo: ${target}`)
      }
    }
    if (d.supersededBy !== '' && !isFile(path.join(dox, d.supersededBy.replace(/^\/+/, '')))) {
      add('error', d.name, `superseded_by target does not exist: ${d.supersededBy}`)
    }
  }

  const index = readText(path.join(dox, 'index.md'))
  if (index === null) {
    add('error', 'index.md', 'missing; run `dox index --write`')
  } else if (index !== buildIndex(root, docs)) {
    add('error', 'index.md', 'out of date; run `dox index --write`')
  }
  if (isFast) {
    return out
  }

  const files = fileList(root)
  for (const d of docs) {
    for (const p of d.paths) {
      if (d.status !== 'deprecated' && globProblem(p) === null && !files.some(f => globRegex(p).test(f))) {
        add('warning', d.name, `x-dox-paths '${p}' matches no files`)
      }
    }
    const text = prose(d.body)
    for (const [, target = ''] of text.matchAll(/\[[^\]\n]*\]\(([^)\s]+)/g)) {
      const file = (target.split(/[#?]/)[0] ?? '').replace(/^\/+/, '')
      const isExternal = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|#)/.test(target)
      if (!isExternal && file !== '' && !fs.existsSync(path.join(dox, file))) {
        add('warning', d.name, `broken link: ${target}`)
      }
    }
    // heuristic: a backticked token shaped like a repo path that is not there; false positives expected.
    // A path may be written relative to its area (`tasks/main.yml` of a role), so any whole-segment
    // part of an existing file's path counts as there.
    const tokens = [...text.matchAll(/`([\p{L}\p{N}_.@-]+(?:\/[\p{L}\p{N}_.@-]+)+\/?)`/gu)].map(m => m[1] ?? '')
    for (const token of [...new Set(tokens)].sort()) {
      const part = `/${token.replace(/\/$/, '')}/`
      const isPackageName = token.startsWith('@') // an npm scope: `@scope/name`
      if (!isPackageName && !fs.existsSync(path.join(root, token)) && !files.some(f => `/${f}/`.includes(part))) {
        add('warning', d.name, `mentions \`${token}\`, which does not exist`)
      }
    }
  }

  return out
}

// ------------------------------------------------------------ stale, uncovered

/** Commits since the doc's last commit that touched files it owns, most first; null without git. */
export function stale(root: string, docs: readonly Doc[]): { commits: number; doc: Doc }[] | null {
  if (git(root, ['rev-parse', '--git-dir']) === null) {
    return null
  }
  const rows: { commits: number; doc: Doc }[] = []
  for (const doc of docs) {
    if (doc.type !== AREA_T || doc.status === 'deprecated') {
      continue
    }
    const last = (git(root, ['log', '-1', '--format=%H', '--', `${DOX}/${doc.name}`]) ?? '').trim()
    const specs = doc.paths
      .filter(p => globProblem(p) === null)
      .flatMap(expandBraces)
      .map(g => (isWild(g) ? `:(glob)${g.endsWith('/') ? `${g}**` : g}` : g))
    if (last === '' || specs.length === 0) {
      continue // a doc not committed yet has nothing to compare with
    }
    const commits = Number(git(root, ['rev-list', '--count', `${last}..HEAD`, '--', ...specs], 10_000) ?? 0)
    if (commits > 0) {
      rows.push({ commits, doc })
    }
  }

  return rows.sort((a, b) => b.commits - a.commits || (a.doc.name < b.doc.name ? -1 : 1))
}

/** Directories (down to `depth`) in which no file is owned by any area. */
export function uncovered(root: string, docs: readonly Doc[], depth = 2): { dir: string; files: number }[] {
  const files = fileList(root).filter(f => !f.startsWith(`${DOX}/`))
  const owned = new Set(files.filter(f => owners(docs, f).length > 0))
  const out: { dir: string; files: number }[] = []

  const walk = (prefix: string, level: number) => {
    const groups = new Map<string, string[]>()
    for (const f of files) {
      const [name = '', ...deeper] = f.startsWith(prefix) ? f.slice(prefix.length).split('/') : []
      if (deeper.length > 0) {
        groups.set(name, groups.get(name) ?? [])
        groups.get(name)?.push(f)
      }
    }
    for (const [name, inside] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const ownedCount = inside.filter(f => owned.has(f)).length
      if (ownedCount === 0) {
        out.push({ dir: `${prefix}${name}/`, files: inside.length })
      } else if (ownedCount < inside.length && level < depth) {
        walk(`${prefix}${name}/`, level + 1)
      }
    }
  }
  walk('', 1)

  return out
}

// ------------------------------------------------------------------------ cli

const USAGE = `usage: dox <command> [options]

  index [--write] [--json]   print the index generated from frontmatter; --write updates .dox/index.md
  owner <path>               docs that own a path, general -> specific
  lint [--fast] [--json]     check the docs tree; exit 1 on errors (--fast: errors only, no file list, no git)
  stale                      areas whose files changed in commits after the doc (informational)
  open                       list Open Questions items
  uncovered [--depth N]      directories owned by no area
  template <root|area|topic> print a doc template
  format                     print the doc format reference
`
const COMMANDS = ['index', 'owner', 'lint', 'stale', 'open', 'uncovered', 'template', 'format']
// Printed by the CLI because Claude may not read the plugin's own files without a permission prompt.
const BUNDLED: Record<string, string> = {
  'template root': 'templates/ROOT.md',
  'template area': 'templates/area.md',
  'template topic': 'templates/topic.md',
  format: 'references/format.md',
}

/** The whole CLI as a function, so tests call it without a process. */
export function run(argv: readonly string[], startDir: string): { code: number; out: string; err: string } {
  const lines: string[] = []
  const errors: string[] = []
  const done = (code: number) => ({
    code,
    out: lines.map(l => `${l}\n`).join(''),
    err: errors.map(l => `${l}\n`).join(''),
  })

  let parsed
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        write: { type: 'boolean' },
        json: { type: 'boolean' },
        fast: { type: 'boolean' },
        depth: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    errors.push(`dox: ${error instanceof Error ? error.message : String(error)}`, USAGE)

    return done(2)
  }
  const { values } = parsed
  const [cmd = '', target] = parsed.positionals
  const depth = Number(values.depth ?? 2)
  if (values.help === true) {
    lines.push(USAGE)

    return done(0)
  }
  if (!COMMANDS.includes(cmd) || (cmd === 'owner' && target === undefined) || !Number.isInteger(depth)) {
    errors.push(USAGE)

    return done(2)
  }

  if (cmd === 'template' || cmd === 'format') {
    const file = BUNDLED[cmd === 'format' ? cmd : `${cmd} ${target}`]
    if (file === undefined) {
      errors.push(USAGE)

      return done(2)
    }

    return { ...done(0), out: fs.readFileSync(path.join(import.meta.dirname, '..', 'skills', 'dox', file), 'utf8') }
  }

  const cwd = real(startDir)
  const found = findRoot(cwd)
  if (found === null && cmd !== 'uncovered') {
    errors.push('dox: no .dox/ROOT.md here or in any parent directory; run /dox:init')

    return done(2)
  }
  // `uncovered` is what /dox:init runs before a tree exists
  const root = found ?? ((git(cwd, ['rev-parse', '--show-toplevel']) ?? '').trim() || cwd)
  const docs = found === null ? [] : loadDocs(root)
  // paths are printed relative to where the caller stands
  const shown = (...parts: string[]) => posix(path.relative(cwd, path.join(root, ...parts)))

  if (cmd === 'index') {
    if (values.json === true) {
      const rows = docs.map(d => ({
        file: `${DOX}/${d.name}`,
        type: d.type,
        title: d.title,
        description: d.description,
        status: d.status,
        paths: d.paths,
        docs: d.docs,
        errors: d.errors,
      }))
      lines.push(JSON.stringify(rows, null, 2))
    } else if (values.write === true) {
      lines.push(`${shown(DOX, 'index.md')} ${writeIndex(root, docs) ? 'updated' : 'is up to date'}`)
    } else {
      return { ...done(0), out: buildIndex(root, docs) }
    }
  } else if (cmd === 'owner') {
    const rel = relPath(root, path.resolve(cwd, target ?? ''))
    if (rel === null) {
      errors.push(`dox: ${target} is outside the DOX root ${root}`)

      return done(2)
    }
    const areas = owners(docs, rel)
    for (const d of areas) {
      lines.push(shown(DOX, d.name), ...d.docs.map(t => `  also: ${shown(t)}`))
    }
    if (areas.length === 0) {
      errors.push(`dox: no area owns ${rel}`)
    }
  } else if (cmd === 'lint') {
    const problems = lint(root, docs, values.fast === true)
    const errorCount = problems.filter(p => p.severity === 'error').length
    if (values.json === true) {
      lines.push(JSON.stringify(problems, null, 2))
    } else {
      lines.push(...problems.map(p => `${p.file}: ${p.severity}: ${p.message}`))
      lines.push(`${errorCount} error(s), ${problems.length - errorCount} warning(s)`)
    }

    return done(errorCount > 0 ? 1 : 0)
  } else if (cmd === 'stale') {
    const rows = stale(root, docs)
    if (rows === null) {
      lines.push('dox: not a git repository; nothing to compare')
    } else if (rows.length === 0) {
      lines.push('No area has commits newer than its doc.')
    } else {
      lines.push(
        ...rows.map(
          r =>
            `${String(r.commits).padStart(4)} commit(s) touched owned files since ${shown(DOX, r.doc.name)} was last committed`,
        ),
      )
    }
  } else if (cmd === 'open') {
    for (const d of docs) {
      lines.push(...openQuestions(d).map(q => `${shown(DOX, d.name)}: ${q}`))
    }
  } else {
    const rows = uncovered(root, docs, depth)
    lines.push(...rows.map(r => `${shown(r.dir)}/  (${r.files} file${r.files === 1 ? '' : 's'})`))
    if (rows.length === 0) {
      lines.push(`Every directory down to depth ${depth} has an owning area.`)
    }
  }

  return done(0)
}
