import { readFile } from 'node:fs/promises'

// Compare shallow sizes, not dominator/retained sizes. Keep source strings out of the output.
const [beforePath, afterPath] = process.argv.slice(2)
if (!beforePath || !afterPath) throw new Error('Usage: node heap-snapshot-summary.mjs BEFORE AFTER')
const summarize = async path => {
  const heap = JSON.parse(await readFile(path, 'utf8'))
  const fields = heap.snapshot.meta.node_fields
  const typeIndex = fields.indexOf('type'), nameIndex = fields.indexOf('name')
  const sizeIndex = fields.indexOf('self_size'), detachedIndex = fields.indexOf('detachedness')
  if ([typeIndex, nameIndex, sizeIndex].some(index => index < 0)) throw new Error('Unsupported heap node schema')
  const types = heap.snapshot.meta.node_types[typeIndex]
  const byType = {}, byName = {}, detachedness = {}
  for (let offset = 0; offset < heap.nodes.length; offset += fields.length) {
    const type = types[heap.nodes[offset + typeIndex]]
    const name = heap.strings[heap.nodes[offset + nameIndex]]
    const bytes = heap.nodes[offset + sizeIndex]
    const group = ['object', 'closure', 'code', 'native'].includes(type) ? `${type}:${name.slice(0, 120)}` : type
    for (const [map, key] of [[byType, type], [byName, group]]) {
      const value = map[key] ??= { count: 0, bytes: 0 }
      value.count++; value.bytes += bytes
    }
    if (detachedIndex >= 0) {
      const state = heap.nodes[offset + detachedIndex]
      detachedness[state] = (detachedness[state] ?? 0) + 1
    }
  }
  return { byType, byName, detachedness }
}
const before = await summarize(beforePath), after = await summarize(afterPath)
const diff = key => [...new Set([...Object.keys(before[key]), ...Object.keys(after[key])])]
  .map(name => ({ name, bytes: (after[key][name]?.bytes ?? 0) - (before[key][name]?.bytes ?? 0),
    count: (after[key][name]?.count ?? 0) - (before[key][name]?.count ?? 0) }))
  .sort((a, b) => b.bytes - a.bytes)
console.log(JSON.stringify({ beforePath, afterPath, byType: diff('byType'), largestGroups: diff('byName').slice(0, 30),
  detachedness: { before: before.detachedness, after: after.detachedness },
  caveat: 'Shallow-size and count deltas only; this does not identify retaining paths or prove an allocation leak.' }, null, 2))
