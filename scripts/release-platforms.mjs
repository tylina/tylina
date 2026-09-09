import assert from 'node:assert/strict'
import { appendFile, readFile } from 'node:fs/promises'

const platforms = JSON.parse(await readFile(new URL('../.github/release-platforms.json', import.meta.url), 'utf8'))
// A pushed tag always verifies every supported platform. Manual runs can repair one
// platform or test packaging without repeating successful native builds.
const selected = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch'
  ? process.env.REQUESTED_PLATFORM || 'all'
  : 'all'
const include = selected === 'all' ? platforms : platforms.filter(({ name }) => name === selected)
assert.ok(include.length > 0, 'Unknown release platform')
const matrix = JSON.stringify({ include })
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `matrix=${matrix}\n`)
else console.log(matrix)
