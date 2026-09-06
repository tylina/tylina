import { useEffect, useRef, useState } from 'react'
import { changeWorkspaceCollections, collectionEntryId, emptyWorkspaceCollections, readWorkspaceCollections,
  type CollectionChange, type WorkspaceCollections } from './collections-model'

/** App-local library metadata; shared by Web and Electron, separate from source, Git and exported workspaces. */
export function createWorkspaceCollectionsStorage(name = 'tylina-workspace-library') {
  let opening: Promise<IDBDatabase> | null = null, closed = false
  const open = () => {
    if (closed) return Promise.reject(new Error('Workspace library was closed.'))
    return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('library')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); opening = null }
        if (closed) { db.close(); reject(new Error('Workspace library was closed.')) } else resolve(db)
      }
    }).catch((error) => { opening = null; throw error })
  }
  const access = async (change?: CollectionChange): Promise<WorkspaceCollections> => {
    const db = await open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('library', change ? 'readwrite' : 'readonly'), store = tx.objectStore('library')
      let state: WorkspaceCollections, failure: unknown
      tx.oncomplete = () => resolve(state)
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('Workspace groups could not be saved.'))
      tx.onerror = () => undefined
      const request = store.get('groups')
      request.onsuccess = () => {
        try {
          state = readWorkspaceCollections(request.result)
          if (change) { state = changeWorkspaceCollections(state, change); store.put(state, 'groups') }
        } catch (error) { failure = error; tx.abort() }
      }
    })
  }
  return { read: () => access(), change: (change: CollectionChange) => access(change),
    close() { closed = true; void opening?.then((db) => db.close()).catch(() => undefined) } }
}

export async function remapWorkspaceCollectionEntry(from: Parameters<typeof collectionEntryId>[0], to: Parameters<typeof collectionEntryId>[0]) {
  if (collectionEntryId(from) === collectionEntryId(to)) return
  const store = createWorkspaceCollectionsStorage()
  try {
    await store.change({ type: 'remap', from: collectionEntryId(from), to: collectionEntryId(to) })
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('tylina-workspace-library')
      channel.postMessage(null); channel.close()
    }
  } finally { store.close() }
}

export function useWorkspaceCollections() {
  const [state, setState] = useState(emptyWorkspaceCollections)
  const [error, setError] = useState<string | null>(null)
  const storage = useRef<ReturnType<typeof createWorkspaceCollectionsStorage> | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let alive = true
    const store = createWorkspaceCollectionsStorage(); storage.current = store
    const updates = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('tylina-workspace-library')
    channel.current = updates
    const refresh = () => void store.read().then((next) => {
      if (alive) { setState((current) => next.revision >= current.revision ? next : current); setReady(true); setError(null) }
    }).catch((error: Error) => { if (alive) { setError(error.message); setReady(true) } })
    if (updates) updates.onmessage = refresh
    window.addEventListener('focus', refresh)
    refresh()
    return () => { alive = false; window.removeEventListener('focus', refresh); updates?.close(); store.close(); storage.current = null; channel.current = null }
  }, [])
  return { state, error, ready, async change(change: CollectionChange) {
    try {
      const store = storage.current
      if (!store) return false
      const next = await store.change(change)
      if (storage.current !== store) return true
      setState((current) => next.revision >= current.revision ? next : current); setError(null)
      channel.current?.postMessage(null)
      return true
    } catch (error) { setError(error instanceof Error ? error.message : 'Workspace groups could not be saved.'); return false }
  } }
}
