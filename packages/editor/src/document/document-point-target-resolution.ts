import {
  resolveDocumentTargetForHit,
  type DocumentHitTarget,
  type RenderedHitResolutionMode
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  canDocumentInteractWithSourceRange,
  canResolveDocumentCompileTarget,
  createDocumentInteractableFilePaths,
  createEditorCompileWorkspace,
  createRenderedHitForPagePoint,
  restoreDocumentCompileHitTarget,
  type EditorState
} from '../editor/state'
import type { PreviewPagePoint } from './preview-pane'

type DocumentPointTargetProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForHit'
>

export type DocumentPointTargetResolution =
  | { blocked: true }
  | ({ blocked: false } & DocumentHitTarget)

export async function resolveDocumentPointTarget({
  provider,
  state,
  point,
  mode = 'nearest',
  shouldContinue = () => true
}: {
  provider: DocumentPointTargetProvider | undefined
  state: EditorState
  point: PreviewPagePoint
  mode?: RenderedHitResolutionMode
  shouldContinue?: () => boolean
}): Promise<DocumentPointTargetResolution | null> {
  if (!provider || !canResolveDocumentCompileTarget(state)) return null
  const workspace = createEditorCompileWorkspace(state)
  const hit = createRenderedHitForPagePoint(state, point)
  if (
    hit.renderGeneration !== workspace.renderGeneration ||
    hit.sourceRevision !== workspace.sourceRevision
  ) {
    return null
  }
  const allowedFilePaths = mode === 'nearest'
    ? createDocumentInteractableFilePaths(state)
    : undefined
  const resolution = await resolveDocumentTargetForHit({
    provider: {
      documentTargetForHit(providerHit, resolutionMode, providerAllowedFilePaths) {
        return provider.documentTargetForHit({
          workspace,
          hit: providerHit,
          mode: resolutionMode,
          ...(providerAllowedFilePaths
            ? { allowedFilePaths: [...providerAllowedFilePaths] }
            : {})
        })
      }
    },
    hit,
    mode,
    allowedFilePaths,
    currentRenderGeneration: workspace.renderGeneration,
    currentSourceRevision: workspace.sourceRevision
  })
  if (!shouldContinue() || resolution.status !== 'resolved') return null

  const restored = restoreDocumentCompileHitTarget(state, resolution.result)
  if (!restored) return null
  if (
    !canDocumentInteractWithSourceRange(state, restored.hitRange) ||
    !canDocumentInteractWithSourceRange(state, restored.target.range)
  ) {
    return { blocked: true }
  }
  return { blocked: false, ...restored }
}
