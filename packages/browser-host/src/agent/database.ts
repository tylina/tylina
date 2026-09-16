/** Current Pi and legacy conversations share one transaction boundary for deletion and storage migration. */
export function openAgentDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`${name}-agent-sessions`, 2)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('Close other Tylina tabs using the old conversation store, then try again.'))
    }
    request.onupgradeneeded = () => {
      if (blocked) { request.transaction?.abort(); return }
      const db = request.result
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' })
        const summaries = db.createObjectStore('summaries', { keyPath: 'id' })
        summaries.createIndex('workspace', ['rootPath', 'connectionId'])
      }
      if (!db.objectStoreNames.contains('piFiles')) {
        const files = db.createObjectStore('piFiles', { keyPath: ['scope', 'path'] })
        files.createIndex('scope', 'scope'); files.createIndex('parent', ['scope', 'parent'])
        db.createObjectStore('piChunks', { keyPath: ['content', 'sequence'] })
        db.createObjectStore('piUsage', { keyPath: 'scope' })
      }
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result) }
  })
}
