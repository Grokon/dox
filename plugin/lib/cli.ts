// Entry point: `dox <command>` (bin/dox) and `dox hook` (the plugin's command hooks).
import { readFileSync } from 'node:fs'

import { run } from './dox.ts'
import { runHook } from './turn.ts'

if (process.argv[2] === 'hook') {
  process.stdout.write(runHook(readFileSync(0, 'utf8'), process.env))
} else {
  const { code, out, err } = run(process.argv.slice(2), process.cwd())
  process.stdout.write(out)
  process.stderr.write(err)
  process.exitCode = code
}
