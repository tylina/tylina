import type { SourceEditorDocument } from '../model'

type Snapshot = Pick<SourceEditorDocument, 'version' | 'text'>

/** A language query must observe the exact source snapshot it was requested for. */
export function createDocumentReadiness(getOpenDocument: (uri: string) => Snapshot | undefined) {
  const pending = new Map<string, { document: SourceEditorDocument; ready: Promise<boolean>; cancel(): void }>()
  let disposed = false
  const matches = (document: SourceEditorDocument) => {
    const open = getOpenDocument(document.uri)
    return !disposed && open?.version === document.version && open.text === document.text
  }

  function invalidate(uri?: string): void {
    if (uri !== undefined) {
      pending.get(uri)?.cancel()
      pending.delete(uri)
    } else {
      for (const entry of pending.values()) entry.cancel()
      pending.clear()
    }
  }

  return {
    track(document: SourceEditorDocument, synchronization: Promise<boolean>): void {
      invalidate(document.uri)
      let cancel!: () => void
      const cancelled = new Promise<boolean>((resolve) => { cancel = () => resolve(false) })
      const entry = { document, cancel, ready: Promise.race([
        synchronization.then((current) => current && matches(document), () => false), cancelled
      ]) }
      pending.set(document.uri, entry)
      void entry.ready.then(() => { if (pending.get(document.uri) === entry) pending.delete(document.uri) })
    },
    async wait(document: SourceEditorDocument): Promise<boolean> {
      if (disposed) return false
      const entry = pending.get(document.uri)
      if (entry) {
        if (entry.document.version !== document.version || entry.document.text !== document.text) return false
        if (!await entry.ready) return false
      }
      return matches(document)
    },
    invalidate,
    dispose(): void { disposed = true; invalidate() }
  }
}
