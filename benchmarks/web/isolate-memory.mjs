/** CDP's backing storage includes ArrayBuffers and external strings, not just WASM. */
export async function measureWorkerIsolates(browserCdp) {
  const { targetInfos } = await browserCdp.send('Target.getTargets')
  const samples = []
  for (const target of targetInfos.filter(target => target.type === 'worker')) {
    const { sessionId } = await browserCdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: false })
    let sequence = 0
    const request = (method) => new Promise((resolve, reject) => {
      const id = ++sequence
      const finish = (error, value) => {
        clearTimeout(timer)
        browserCdp.off('Target.receivedMessageFromTarget', receive)
        if (error) reject(error); else resolve(value)
      }
      const receive = event => {
        if (event.sessionId !== sessionId) return
        const message = JSON.parse(event.message)
        if (message.id !== id) return
        finish(message.error ? new Error(`${method}: ${message.error.message}`) : null, message.result)
      }
      const timer = setTimeout(() => finish(new Error(`Timed out measuring Worker: ${method}`)), 5000)
      browserCdp.on('Target.receivedMessageFromTarget', receive)
      void browserCdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method }) })
        .catch(error => finish(error))
    })
    try {
      const isolate = await request('Runtime.getIsolateId')
      const heap = await request('Runtime.getHeapUsage')
      samples.push({ targetId: target.targetId, isolateId: isolate.id,
        heapUsedBytes: heap.usedSize, heapTotalBytes: heap.totalSize,
        backingStorageBytes: heap.backingStorageSize, embedderHeapUsedBytes: heap.embedderHeapUsedSize })
    } finally { await browserCdp.send('Target.detachFromTarget', { sessionId }) }
  }
  return samples
}
