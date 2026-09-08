import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Only the small installed Skill tree, never the user's workspace or dependency tree.
export async function snapshotInstalledSkill(root) {
  const entries = []
  const visit = async (parts) => {
    for (const entry of await readdir(join(root, ...parts), { withFileTypes: true })) {
      const path = [...parts, entry.name]
      assert.ok(entry.isDirectory() || entry.isFile(), 'Installed Skill contains a non-regular entry')
      if (entry.isDirectory()) {
        entries.push({ path, type: 'directory' })
        await visit(path)
      } else {
        const bytes = await readFile(join(root, ...path))
        entries.push({ path, type: 'file', sha256: createHash('sha256').update(bytes).digest('hex') })
      }
    }
  }
  await visit([])
  return entries.sort((a, b) => JSON.stringify(a.path).localeCompare(JSON.stringify(b.path)))
}
