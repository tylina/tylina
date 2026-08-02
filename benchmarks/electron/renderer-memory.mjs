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

export function assertRendererMemoryCyclesBounded(checkpoints, {
  names = [
    'slidesAfterExit',
    'slidesAfterExitCycle2',
    'slidesAfterExitCycle3'
  ]
} = {}) {
  const samples = names.map((name) => [name, checkpoints[name]])
  if (samples.some(([, sample]) => !sample)) {
    throw new Error(`Missing renderer memory cycle checkpoint: ${names.join(', ')}`)
  }
  const [, baseline] = samples[0]
  for (const [name, sample] of samples.slice(1)) {
    assertBounded(name, 'usedSize', sample.usedSize, baseline.usedSize, 4 * 1024 * 1024)
    assertBounded(
      name,
      'backingStorageSize',
      sample.backingStorageSize,
      baseline.backingStorageSize,
      1024 * 1024
    )
    assertBounded(name, 'documents', sample.documents, baseline.documents, 0)
    assertBounded(name, 'nodes', sample.nodes, baseline.nodes, 64)
    assertBounded(
      name,
      'jsEventListeners',
      sample.jsEventListeners,
      baseline.jsEventListeners,
      16
    )
  }
}

function assertBounded(name, field, actual, baseline, allowance) {
  if (actual <= baseline + allowance) return
  throw new Error(
    `Renderer memory grew across Slides cycles: ${name}.${field}=${actual}, ` +
    `baseline=${baseline}, allowance=${allowance}`
  )
}
