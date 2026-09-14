/// <reference lib="webworker" />

import {
  createEditablePptx,
  createVisualPptx,
  type EditablePresentationRequest,
  type PresentationArtifact,
  type VisualPresentationRequest
} from './index'

type PresentationWorkerRequest =
  | { kind: 'visual'; request: VisualPresentationRequest }
  | { kind: 'editable'; request: EditablePresentationRequest }

const worker = self as unknown as DedicatedWorkerGlobalScope

worker.onmessage = async ({ data }: MessageEvent<PresentationWorkerRequest>) => {
  try {
    const artifact = data.kind === 'visual'
      ? await createVisualPptx(data.request)
      : await createEditablePptx(data.request)
    postArtifact(artifact)
  } catch (error) {
    worker.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : String(error)
    })
  }
}

function postArtifact(artifact: PresentationArtifact): void {
  worker.postMessage({
    kind: 'result',
    artifact
  }, [artifact.bytes.buffer])
}
