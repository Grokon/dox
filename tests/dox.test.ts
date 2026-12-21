// Core and CLI tests. Run: npm test  (node --test tests/*.test.ts)
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'

import {
  INDEX_MARK,
  expandBraces,
  globProblem,
  globRegex,
  openQuestions,
  owners,
  parseDocText,
  specificity,
} from '../plugin/lib/core.ts'
import { buildIndex, findRoot, lint, relPath, run, writeIndex } from '../plugin/lib/dox.ts'
import { area, repo, tmpDir } from './helpers.ts'

// ---------------------------------------------------------------------- globs

test('glob matching', () => {
  const cases: [string, string, boolean][] = [
    ['src/**', 'src/a', true],
    ['src/**', 'src/a/b/c.py', true],
    ['src/**', 'src', false],
    ['src/**', 'srcx/a', false],
    ['**/*.sql', 'a.sql', true],
    ['**/*.sql', 'db/x/a.sql', true],
    ['**/*.sql', 'a.sql.bak', false],
    ['src/**/x.py', 'src/x.py', true],
    ['src/**/x.py', 'src/a/b/x.py', true],
    ['src/**/x.py', 'src/a/yx.py', false],
    ['**', 'anything/at/all', true],
    ['src/*.py', 'src/a.py', true],
    ['src/*.py', 'src/a/b.py', false],
    ['src/*', 'src/.env', true], // * matches dotfiles
    ['src/?.py', 'src/a.py', true],
    ['src/?.py', 'src/ab.py', false],
    ['src/?', 'src/a/b', false],
    ['src/?.py', 'src/😀.py', true], // ? is one character, not one UTF-16 unit
    ['src/*.{ts,tsx}', 'src/a.tsx', true],
    ['src/*.{ts,tsx}', 'src/a.js', false],
    ['{web,app}/src/**', 'app/src/x', true],
    ['a/{b,c/{d,e}}/f', 'a/c/e/f', true],
    ['src/[ab].py', 'src/a.py', true],
    ['src/[ab].py', 'src/c.py', false],
    ['src/[!ab].py', 'src/c.py', true],
    ['src/[!ab].py', 'src/a.py', false],
    ['src/api', 'src/api', true],
    ['src/api', 'src/api/auth/x.py', true],
    ['src/api', 'src/apix', false],
    ['src/api/', 'src/api/x.py', true],
    ['src/api/', 'src/api', false],
    ['Makefile', 'Makefile', true],
    ['a.b/c', 'aXb/c', false], // regex chars are literal
    ['a+(b)/c', 'a+(b)/c', true],
    ['SRC/**', 'src/a', false], // case-sensitive
  ]
  for (const [pattern, file, want] of cases) {
    assert.equal(globRegex(pattern).test(file), want, `${pattern} vs ${file}`)
  }
  assert.deepEqual(expandBraces('a/{b,c/{d,e}}/f'), ['a/b/f', 'a/c/d/f', 'a/c/e/f'])
})

test('glob problems', () => {
  for (const bad of ['', '/src/**', './src/**', 'src/../x', '..', 'src\\api', 'src/[z-a].py']) {
    assert.notEqual(globProblem(bad), null, bad)
  }
  for (const ok of ['src/**', 'a..b/c', '**/*.sql', 'src/[a-z].py']) {
    assert.equal(globProblem(ok), null, ok)
  }
})

test('specificity', () => {
  const cases: [string, number][] = [
    ['src/api/**', 2],
    ['**/*.sql', 0],
    ['src/api', 2],
    ['src/api/', 2],
    ['src/*/x', 1],
    ['{a,b}/c', 0],
    ['**', 0],
  ]
  for (const [pattern, want] of cases) {
    assert.equal(specificity(pattern), want, pattern)
  }
})

// ---------------------------------------------------------------- frontmatter

const parse = (frontmatter: string) => parseDocText(`---\n${frontmatter}---\nBody\n`)

test('frontmatter: scalars and lists', () => {
  const { meta, errors, body } = parse(
    'type: DOX Area   # trailing comment\n' +
      'title: "API: auth"\n' +
      "description: 'It''s fine'\n" +
      'status: stable\n' +
      'x-dox-paths: ["src/**/*.{ts,tsx}", lib/x, \'a, b\']  # comment\n' +
      'x-dox-docs:\n  - src/README.md\n  - "docs/a b.md"\n',
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(meta, {
    type: 'DOX Area',
    title: 'API: auth',
    description: "It's fine",
    status: 'stable',
    'x-dox-paths': ['src/**/*.{ts,tsx}', 'lib/x', 'a, b'],
    'x-dox-docs': ['src/README.md', 'docs/a b.md'],
  })
  assert.equal(body, 'Body\n')
})

test('frontmatter: block list at column zero, and an empty list', () => {
  const { meta, errors } = parse('type: DOX Area\nx-dox-paths:\n- src/**\n- lib/**\nx-dox-docs: []\n')
  assert.deepEqual([errors, meta['x-dox-paths'], meta['x-dox-docs']], [[], ['src/**', 'lib/**'], []])
})

test('frontmatter: unknown keys are skipped unparsed', () => {
  const { meta, errors } = parse(
    'type: DOX Topic\n' +
      'generated: { by: "claude-code/x", at: "2026-12-18T00:00:00Z" }\n' +
      'verified:\n  - by: human:a\n    at: "2026-12-18T00:00:00Z"\n' +
      'notes: |\n  title: not a key\n  [broken\n' +
      'x-other-tags: [a, {b: c}]\n',
  )
  assert.deepEqual([meta, errors], [{ type: 'DOX Topic' }, []])
})

test('frontmatter: CRLF, BOM and the ... terminator', () => {
  const { meta, errors, body } = parseDocText('\uFEFF---\r\ntype: DOX Topic\r\ntitle: T\r\n...\r\nBody\r\n')
  assert.deepEqual([meta, errors, body], [{ type: 'DOX Topic', title: 'T' }, [], 'Body\n'])
})

test('frontmatter: outside the subset is an error, not a crash', () => {
  const cases: [string, string][] = [
    ['x-dox-paths: src/**\n', 'must be a list'],
    ['x-dox-paths: [src/*.{ts,tsx}]\n', 'quote list items'],
    ['x-dox-paths: [a,\n  b]\n', 'one line'],
    ['x-dox-paths: [a]\n  - b\n', 'unexpected lines'],
    ['x-dox-paths:\n  - **/*.sql\n', 'quote the value'],
    ['x-dox-paths:\n  a: b\n', 'expected `- item`'],
    ['x-dox-paths:\n  -\n', 'empty list item'],
    ['x-dox-paths: { a: b }\n', 'must be a list'],
    ['title: |\n  long\n', 'quote the value'],
    ['title: Auth: the layer\n', "': '"],
    ['title: "open\n', 'unclosed quote'],
    ['title: "a" b\n', 'after the closing quote'],
    ['title: a\n  continued\n', 'multi-line'],
    ['title: a\ntitle: b\n', 'duplicate key'],
  ]
  for (const [frontmatter, needle] of cases) {
    const { errors } = parse(`type: DOX Area\n${frontmatter}`)
    assert.equal(errors.length, 1, `${frontmatter} -> ${errors.join(' | ')}`)
    assert.ok(errors[0]?.includes(needle), `${frontmatter} -> ${errors[0]}`)
  }
})

test('frontmatter: missing or unclosed', () => {
  assert.match(parseDocText('# Just a doc\n').errors[0] ?? '', /no YAML frontmatter/)
  assert.match(parseDocText('---\ntype: DOX Topic\n# never closed\n').errors[0] ?? '', /not closed/)
})

// ----------------------------------------------------------------------- tree

test('findRoot from a subdirectory, and none', () => {
  const r = repo()
  r.w('src/api/auth/login.py')
  assert.equal(findRoot(path.join(r.root, 'src', 'api', 'auth')), r.root)
  assert.equal(findRoot(path.join(r.root, 'src', 'not', 'created', 'yet')), r.root)
  assert.equal(findRoot(tmpDir('doxnone-')), null)
})

test('relPath', () => {
  const r = repo()
  assert.equal(relPath(r.root, path.join(r.root, 'src', 'new.py')), 'src/new.py')
  assert.equal(relPath(r.root, path.dirname(r.root)), null)
  assert.equal(relPath(r.root, `${r.root}-sibling/x`), null)
  fs.symlinkSync(os.tmpdir(), path.join(r.root, 'escape'))
  assert.equal(relPath(r.root, path.join(r.root, 'escape', 'x')), null) // a symlink out of the repo is outside
})

test('owners: general to specific, ties by file name', () => {
  const r = repo()
  r.w('.dox/z-src.md', area('Src', ['src/**']))
  r.w('.dox/api.md', area('API', ['src/api/**']))
  r.w('.dox/b-auth.md', area('Auth B', ['src/api/auth/**']))
  r.w('.dox/a-auth.md', area('Auth A', ['src/api/auth']))
  r.w('.dox/sql.md', area('SQL', ['**/*.sql']))
  r.w('.dox/old.md', area('Old', ['src/**'], 'status: deprecated\n'))
  r.w('.dox/topic.md', '---\ntype: DOX Topic\ntitle: T\nx-dox-paths: ["src/**"]\n---\n')
  r.w('.dox/broken.md', '---\ntype: DOX Area\nx-dox-paths: src/**\n---\n')
  r.w('.dox/sub/nested.md', area('Nested', ['src/**'])) // only .dox/*.md is scanned
  const names = (file: string) => owners(r.docs(), file).map(d => d.name)
  assert.deepEqual(names('src/api/auth/q.sql'), ['sql.md', 'z-src.md', 'api.md', 'a-auth.md', 'b-auth.md'])
  assert.deepEqual(names('src/main.py'), ['z-src.md'])
  assert.deepEqual(names('web/index.html'), [])
})

test('index text, and write only on change', () => {
  const r = repo()
  r.w('.dox/api-auth.md', area('API   auth', ['src/api/auth/**', 'lib/auth/*.py']))
  r.w('.dox/git.md', '---\ntype: DOX Topic\ntitle: Git workflow\ndescription: Branching,\n---\n')
  r.w('.dox/bare.md', '---\ntype: DOX Topic\n---\n')
  r.w('.dox/old.md', area('Old', ['old/**'], 'status: deprecated\n'))
  r.w('.dox/broken.md', '---\ntitle: no type\n---\n')
  const want =
    '---\nokf_version: "0.3"\ntitle: "Sample"\ndescription: "Generated index of the DOX docs tree"\n---\n\n' +
    '<!-- generated by dox; do not edit -->\n\n' +
    '# Areas\n\n' +
    '* [API auth](api-auth.md) - About API auth — `src/api/auth/**`, `lib/auth/*.py`\n\n' +
    '# Topics\n\n' +
    '* [bare](bare.md)\n' +
    '* [Git workflow](git.md) - Branching,\n\n' +
    'Deprecated docs, not listed: 1\n' // runs of spaces in title/description collapse
  assert.equal(buildIndex(r.root, r.docs()), want)
  assert.equal(writeIndex(r.root, r.docs()), true)
  assert.equal(writeIndex(r.root, r.docs()), false)
  assert.deepEqual(fs.readdirSync(path.join(r.root, '.dox')).filter(n => n.endsWith('.tmp')), [])
})

test('index keeps an existing frontmatter', () => {
  const r = repo()
  r.w('.dox/index.md', '---\nokf_version: "0.3"\ntitle: Mine\nlicense: MIT\n---\n\nold body\n')
  const text = buildIndex(r.root, r.docs())
  assert.ok(text.startsWith(`---\nokf_version: "0.3"\ntitle: Mine\nlicense: MIT\n---\n\n${INDEX_MARK}`))
  assert.ok(!text.includes('old body'))
})

test('open questions', () => {
  const r = repo()
  r.w(
    '.dox/a.md',
    '---\ntype: DOX Topic\n---\n# Purpose\n\nx\n\n# Open Questions\n\n- Which  DB?\n* Who owns\n  it?\n1. Third\n\n# Next\n\n- not a question\n',
  )
  r.w('.dox/b.md', '---\ntype: DOX Topic\n---\n## Open questions\n\nJust prose here.\n')
  const got = Object.fromEntries(r.docs().map(d => [d.name, openQuestions(d)]))
  assert.deepEqual(got, { 'ROOT.md': [], 'a.md': ['Which DB?', 'Who owns', 'Third'], 'b.md': ['Just prose here.'] })
})

// ----------------------------------------------------------------------- lint

function lintRepo() {
  const r = repo()
  const messages = (severity: string, isFast = false) =>
    lint(r.root, r.docs(), isFast)
      .filter(p => p.severity === severity)
      .map(p => `${p.file}: ${p.message}`)
  const has = (severity: string, needle: string, isFast = false) =>
    assert.ok(
      messages(severity, isFast).some(m => m.includes(needle)),
      `${needle}\n${messages(severity, isFast).join('\n')}`,
    )
  const cleanTree = () => {
    r.w('src/api/login.py')
    r.w('src/README.md')
    r.w('.dox/api.md', area('API', ['src/api/**'], 'x-dox-docs: ["src/README.md"]\n'))
    writeIndex(r.root, r.docs())
  }

  return { ...r, messages, has, cleanTree }
}

test('lint: a clean tree has no problems and exits 0', () => {
  const r = lintRepo()
  r.cleanTree()
  assert.deepEqual(lint(r.root, r.docs()), [])
  assert.equal(r.cli('lint').code, 0)
})

test('lint: each error class', () => {
  const r = lintRepo()
  r.cleanTree()
  r.w('.dox/bad-yaml.md', '---\ntype: DOX Area\nx-dox-paths: src/**\n---\n')
  r.w('.dox/no-type.md', '---\ntitle: x\n---\n')
  r.w('.dox/no-fm.md', '# plain\n')
  r.w('.dox/no-paths.md', '---\ntype: DOX Area\ntitle: Empty\nx-dox-paths: []\n---\n')
  r.w('.dox/globs.md', area('G', ['/abs/**', 'a/../b', 'src/api/**']))
  r.w(
    '.dox/links.md',
    area(
      'L',
      ['lib/**'],
      'x-dox-docs: ["nope/README.md", "../outside.md"]\nstatus: deprecated\nsuperseded_by: /gone.md\n',
    ),
  )
  const needles = [
    'bad-yaml.md: x-dox-paths: must be a list',
    'no-type.md: missing type',
    'no-fm.md: no YAML frontmatter',
    'no-paths.md: a DOX Area needs x-dox-paths',
    'leading /',
    'must not contain ..',
    "'src/api/**' is also claimed by api.md",
    'x-dox-docs target does not exist inside the repo: nope',
    'inside the repo: ../outside.md',
    'superseded_by target does not exist: /gone.md',
    'index.md: out of date',
  ]
  for (const needle of needles) {
    r.has('error', needle, true)
  }
  assert.equal(r.messages('error', true).length, needles.length)
  assert.equal(r.cli('lint', '--fast').code, 1)
})

test('lint: root errors', () => {
  const r = lintRepo()
  r.w('.dox/second.md', '---\ntype: DOX Root\n---\n@index.md\n')
  r.has('error', 'expected exactly one DOX Root', true)
  fs.rmSync(path.join(r.root, '.dox', 'second.md'))
  r.w('.dox/ROOT.md', '---\ntype: DOX Root\n---\n```\n@index.md\n```\nsee `@index.md`\n')
  r.has('error', 'no bare `@index.md` line', true)
  r.has('error', 'index.md: missing', true)
})

test('lint: warnings do not fail and are skipped in fast mode', () => {
  const r = lintRepo()
  r.cleanTree()
  r.w('docs/real.md')
  r.w(
    '.dox/w.md',
    `${area('W', ['nothing/here/**'])}[ok](api.md) [web](https://example.invalid/x) [anchor](#purpose) [bad](missing.md)\n\n` +
      'See `src/api/login.py`, `src/api/gone.py`, `docs/` and `src/api/**`.\n\n' +
      // relative to an area: a whole-segment part of an existing path is fine, a partial segment is not
      'Also `api/login.py`, `src/api/`, `@scope/pkg` and `pi/login.py`.\n\n' +
      '```\n`fenced/path.py` [x](also-missing.md)\n```\n',
  )
  writeIndex(r.root, r.docs())
  assert.equal(r.messages('warning').length, 4, r.messages('warning').join('\n'))
  for (const needle of ["'nothing/here/**' matches no files", 'broken link: missing.md', '`src/api/gone.py`', '`pi/login.py`']) {
    r.has('warning', needle)
  }
  assert.deepEqual(r.messages('error'), [])
  assert.deepEqual(lint(r.root, r.docs(), true), [])
  const { code, out } = r.cli('lint')
  assert.equal(code, 0)
  assert.match(out, /0 error\(s\), 4 warning\(s\)/)
  assert.equal(JSON.parse(r.cli('lint', '--json').out).length, 4)
})

// ------------------------------------------------------------------------ cli

test('cli: no root, bad usage', () => {
  const outside = tmpDir('doxnone-')
  const noRoot = run(['lint'], outside)
  assert.equal(noRoot.code, 2)
  assert.match(noRoot.err, /\/dox:init/)
  fs.mkdirSync(path.join(outside, 'pkg'))
  fs.writeFileSync(path.join(outside, 'pkg', 'a.py'), '')
  assert.deepEqual(run(['uncovered'], outside), { code: 0, out: 'pkg/  (1 file)\n', err: '' }) // works before a tree exists
  for (const argv of [[], ['nope'], ['owner'], ['lint', '--bogus'], ['uncovered', '--depth', 'x']]) {
    assert.equal(run(argv, outside).code, 2, argv.join(' '))
  }
  assert.equal(run(['--help'], outside).code, 0)
})

test('cli: owner from a subdirectory', () => {
  const r = repo()
  r.w('src/api/auth/login.py')
  r.w('src/api/README.md')
  r.w('.dox/api.md', area('API', ['src/api/**'], 'x-dox-docs: ["src/api/README.md"]\n'))
  r.w('.dox/auth.md', area('Auth', ['src/api/auth/**']))
  const fromSub = run(['owner', 'auth/login.py'], path.join(r.root, 'src', 'api'))
  assert.deepEqual(fromSub, { code: 0, out: '../../.dox/api.md\n  also: README.md\n../../.dox/auth.md\n', err: '' })
  const none = r.cli('owner', 'web/x.css')
  assert.deepEqual([none.code, none.out], [0, ''])
  assert.match(none.err, /no area owns web\/x.css/)
  assert.equal(r.cli('owner', '/etc/passwd').code, 2)
})

test('cli: index --write and --json', () => {
  const r = repo()
  r.w('.dox/api.md', area('API', ['src/api/**']))
  assert.match(r.cli('index', '--write').out, /updated/)
  assert.match(r.cli('index', '--write').out, /up to date/)
  assert.equal(fs.readFileSync(path.join(r.root, '.dox', 'index.md'), 'utf8'), r.cli('index').out)
  assert.ok(r.cli('index', '--json').out.includes('"paths": [\n      "src/api/**"'))
})

test('cli: uncovered', () => {
  const r = repo()
  for (const f of ['src/api/a.py', 'src/api/b.py', 'src/web/x.js', 'src/web/deep/y.js', 'tools/t.sh', 'top.txt']) {
    r.w(f)
  }
  r.w('.dox/api.md', area('API', ['src/api/**']))
  assert.equal(r.cli('uncovered').out, 'src/web/  (2 files)\ntools/  (1 file)\n')
  assert.equal(r.cli('uncovered', '--depth', '1').out, 'tools/  (1 file)\n')
  r.w('.dox/all.md', area('All', ['**']))
  assert.match(r.cli('uncovered').out, /Every directory/)
})

test('cli: stale counts commits after the doc', () => {
  const r = repo()
  r.w('src/api/a.py', '1\n')
  r.w('web/x.ts', '1\n')
  r.w('.dox/api.md', area('API', ['src/api/**']))
  r.w('.dox/web.md', area('Web', ['web/*.{ts,tsx}']))
  assert.match(r.cli('stale').out, /not a git repository/)
  r.git('init', '-q')
  r.git('add', '-A')
  r.git('commit', '-qm', 'init')
  assert.match(r.cli('stale').out, /No area has commits newer/)
  for (const n of ['2', '3']) {
    r.w('src/api/a.py', `${n}\n`)
    r.git('commit', '-qam', `api ${n}`)
  }
  r.w('web/x.ts', '2\n')
  r.git('commit', '-qam', 'web')
  const rows = r.cli('stale').out.trimEnd().split('\n')
  assert.equal(rows.length, 2)
  assert.match(rows[0] ?? '', /^\s+2 commit\(s\).*\.dox\/api\.md was last committed$/)
  assert.match(rows[1] ?? '', /^\s+1 commit\(s\).*\.dox\/web\.md/)
  r.w('.dox/api.md', `${area('API', ['src/api/**'])}\nupdated\n`)
  r.git('commit', '-qam', 'doc')
  assert.equal(r.cli('stale').out.trimEnd().split('\n').length, 1)
})

test('cli: bundled templates parse cleanly and the Root template loads the index', () => {
  const r = repo()
  for (const [name, file] of [['root', 'ROOT.md'], ['area', 'some-area.md'], ['topic', 'some-topic.md']] as const) {
    const { code, out } = r.cli('template', name)
    assert.equal(code, 0)
    r.w(`.dox/${file}`, out)
  }
  r.cli('index', '--write')
  assert.deepEqual(lint(r.root, r.docs(), true), []) // even unfilled, a template is inside the YAML subset
  assert.deepEqual(r.docs().map(d => d.type), ['DOX Root', 'DOX Area', 'DOX Topic'])
  assert.match(r.cli('format').out, /^# DOX doc format/)
  assert.equal(r.cli('template', 'nope').code, 2)
  assert.equal(run(['template', 'area'], tmpDir('doxnone-')).code, 0) // works before a tree exists
})

test('cli: the bin/dox shim runs', () => {
  const r = repo()
  const shim = path.join(import.meta.dirname, '..', 'plugin', 'bin', 'dox')
  const result = spawnSync(shim, ['open'], { cwd: r.root, encoding: 'utf8' })
  assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', ''])
})
