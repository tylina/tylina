import type { MathConversionMode } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  prepareDocumentPasteSource,
  type DocumentPasteTargetSnapshot
} from './document-paste-plan'
import { isSameDocumentPasteTargetSnapshot } from './document-paste-target'

type DocumentPasteProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareContentPaste' | 'prepareSourceEdit' | 'validateWorkspace'
>

type PasteResources = NonNullable<
  Parameters<DocumentSourceCommands['pasteAtTrackedRange']>[0]['resources']
>

interface DocumentPasteApplicationOptions {
  provider: Pick<
    DocumentPasteProvider,
    'prepareSourceEdit' | 'validateWorkspace'
  >
  target: DocumentPasteTargetSnapshot
  sourceCommands: DocumentSourceCommands
  resources?: PasteResources
  isCurrent(): boolean
  currentTarget?(): DocumentPasteTargetSnapshot | null
}

export async function applyProviderPlannedDocumentPaste({
  provider,
  target,
  source,
  sourceCommands,
  resources = [],
  isCurrent,
  currentTarget
}: {
  provider: Pick<
    DocumentPasteProvider,
    'prepareSourceEdit' | 'validateWorkspace'
  >
  target: DocumentPasteTargetSnapshot
  source: string
  sourceCommands: DocumentSourceCommands
  resources?: PasteResources
  isCurrent(): boolean
  currentTarget?(): DocumentPasteTargetSnapshot | null
}): Promise<boolean> {
  return prepareAndApplyDocumentPaste({
    provider,
    target,
    sourceCommands,
    resources,
    isCurrent,
    currentTarget,
    prepareSource: async () => source
  })
}

export async function prepareAndApplyPlainTextDocumentPaste({
  provider,
  target,
  text,
  mathConversionMode,
  sourceCommands,
  isCurrent,
  currentTarget
}: {
  provider: DocumentPasteProvider
  target: DocumentPasteTargetSnapshot
  text: string
  mathConversionMode: MathConversionMode
  sourceCommands: DocumentSourceCommands
  isCurrent(): boolean
  currentTarget?(): DocumentPasteTargetSnapshot | null
}): Promise<boolean> {
  return prepareAndApplyDocumentPaste({
    provider,
    target,
    sourceCommands,
    isCurrent,
    currentTarget,
    prepareSource: async (current) => {
      const plan = await provider.prepareContentPaste({
        workspace: current.workspace,
        filePath: current.filePath,
        startOffset: current.start,
        endOffset: current.end,
        text,
        mathConversionMode
      })
      return plan.plainSource
    }
  })
}

export async function prepareAndApplyDocumentPaste({
  provider,
  target,
  sourceCommands,
  resources = [],
  isCurrent,
  currentTarget,
  prepareSource
}: DocumentPasteApplicationOptions & {
  prepareSource(target: DocumentPasteTargetSnapshot): Promise<string>
}): Promise<boolean> {
  let attempt = target
  while (true) {
    const source = await prepareSource(attempt)
    const prepared = await prepareDocumentPasteSource({
      provider,
      target: attempt,
      source
    })
    const current = currentTarget?.() ?? (isCurrent() ? attempt : null)
    if (!current) return false
    if (!isSameDocumentPasteTargetSnapshot(current, attempt)) {
      attempt = current
      continue
    }
    const request = {
      text: prepared.source,
      filePath: attempt.filePath,
      start: prepared.start,
      end: prepared.end,
      expectedSource: attempt.expectedSource,
      expectedRevision: attempt.expectedRevision,
      resources
    }
    const result = currentTarget
      ? sourceCommands.pasteAtTrackedRange(request)
      : sourceCommands.pasteAtCapturedRange(request)
    if (result?.status === 'applied') return true
    const retryTarget = currentTarget?.()
    if (
      !retryTarget ||
      isSameDocumentPasteTargetSnapshot(retryTarget, attempt)
    ) return false
    attempt = retryTarget
  }
}
