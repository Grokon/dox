// Shared by the test files: throwaway repos with a .dox/ tree.
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { loadDocs, run } from '../plugin/lib/dox.ts'

export const ROOT_MD = `---
type: DOX Root
title: Sample
description: Sample project
---
# Purpose

Root.

@index.md
`

export const area = (title: string, paths: string[], extra = '') =>
  `---\ntype: DOX Area\ntitle: ${title}\ndescription: About ${title}\nx-dox-paths: [${paths.map(p => `"${p}"`).join(', ')}]\n${extra}---\n# Purpose\n\nText.\n`

const tmpDirs: string[] = []
process.on('exit', () => {
  for (const dir of tmpDirs) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

export function tmpDir(prefix: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  tmpDirs.push(dir)

  return dir
}

/** A throwaway repo with a .dox/ tree; `w(path, text)` writes a file. */
export function repo() {
  const root = tmpDir('doxtest-')
  const w = (file: string, text = '') => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  w('.dox/ROOT.md', ROOT_MD)

  return {
    root,
    w,
    docs: () => loadDocs(root),
    cli: (...argv: string[]) => run(argv, root),
    git: (...args: string[]) =>
      execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
        stdio: 'ignore',
      }),
  }
}
