export async function sampleRendererHeapAfterGc(client) {
  await client.send('HeapProfiler.enable')
  await client.send('HeapProfiler.collectGarbage')
  const usage = await client.send('Runtime.getHeapUsage')
  const dom = await client.send('Memory.getDOMCounters')
  const result = {
    usedSize: usage.usedSize,
    totalSize: usage.totalSize,
    embedderHeapUsedSize: usage.embedderHeapUsedSize ?? 0,
    backingStorageSize: usage.backingStorageSize ?? 0,
    documents: dom.documents,
    nodes: dom.nodes,
    jsEventListeners: dom.jsEventListeners
  }
  for (const [name, value] of Object.entries(result)) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Invalid renderer heap ${name}: ${String(value)}`)
    }
  }
  return result
}
