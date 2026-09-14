import type {
  EditablePresentationRequest,
  PresentationArtifact,
  VisualPresentationRequest
} from './index'

type PresentationWorkerRequest =
  | { kind: 'visual'; request: VisualPresentationRequest }
  | { kind: 'editable'; request: EditablePresentationRequest }

type PresentationWorkerResponse =
  | { kind: 'result'; artifact: PresentationArtifact }
  | { kind: 'error'; message: string }

export function createVisualPptxOffMainThread(
  request: VisualPresentationRequest,
  signal?: AbortSignal
): Promise<PresentationArtifact> {
  return writePresentation({ kind: 'visual', request }, signal)
}

export function createEditablePptxOffMainThread(
  request: EditablePresentationRequest,
  signal?: AbortSignal
): Promise<PresentationArtifact> {
  return writePresentation({ kind: 'editable', request }, signal)
}

async function writePresentation(
  request: PresentationWorkerRequest,
  signal?: AbortSignal
): Promise<PresentationArtifact> {
  signal?.throwIfAborted()
  if (typeof Worker === 'undefined') {
    const writer = await import('./index')
    const artifact = request.kind === 'visual'
      ? await writer.createVisualPptx(request.request)
      : await writer.createEditablePptx(request.request)
    signal?.throwIfAborted()
    return artifact
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./writer-worker.ts', import.meta.url), {
      type: 'module',
      name: 'Tylina presentation export'
    })
    let finished = false
    const finish = (error?: unknown, artifact?: PresentationArtifact) => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
      if (error) reject(error)
      else resolve(artifact!)
    }
    const abort = () => finish(
      signal?.reason ?? new DOMException('Presentation export cancelled', 'AbortError')
    )
    const timeout = setTimeout(() => {
      finish(new Error('Presentation export did not finish within two minutes'))
    }, 120_000)
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      finish(new Error(event.message || 'The presentation export worker stopped'))
    }
    worker.onmessageerror = () => {
      finish(new Error('The presentation export worker returned an unreadable result'))
    }
    worker.onmessage = ({ data }: MessageEvent<PresentationWorkerResponse>) => {
      if (data.kind === 'result') finish(undefined, data.artifact)
      else finish(new Error(data.message))
    }
    if (signal?.aborted) {
      abort()
      return
    }
    try {
      worker.postMessage(request)
    } catch (error) {
      finish(error)
    }
  })
}
