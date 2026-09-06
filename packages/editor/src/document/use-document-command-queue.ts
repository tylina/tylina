import { useRef, useSyncExternalStore } from 'react'
import { DocumentCommandQueue } from './document-command-queue'

/** Pointer resolution and native input share ordering and synchronous admission state. */
export function useDocumentCommandQueue() {
  const ref = useRef<DocumentCommandQueue | null>(null)
  const queue = ref.current ??= new DocumentCommandQueue((action) => window.setTimeout(action, 0))
  const pending = useSyncExternalStore(queue.subscribe, queue.isPending)
  return { queue, pending }
}
