import type { SourceRange } from '@tylina/document-intelligence'

import {
  createSourceRangeForSelection,
  type DocumentStructureSelectionReturnTarget
} from '../editor/state'
import type { SourceLensDraft } from './model'

export type InlineFunctionArgumentDraft = SourceLensDraft & {
  ownerRange: SourceRange
  presentation: 'inline-function-argument'
}

export function isInlineFunctionArgumentDraft(
  draft: SourceLensDraft | null
): draft is InlineFunctionArgumentDraft {
  return Boolean(
    draft?.presentation === 'inline-function-argument' &&
    draft.ownerRange
  )
}

export function transformInlineFunctionArgumentOwner({
  draft,
  editRange = draft.range,
  nextSource,
  replacement
}: {
  draft: InlineFunctionArgumentDraft
  editRange?: SourceRange
  nextSource: string
  replacement: string
}): SourceRange | null {
  return transformSourceRangeForReplacement({
    range: draft.ownerRange,
    filePath: draft.range.filePath,
    nextSource,
    startOffset: editRange.start.offset,
    endOffset: editRange.end.offset,
    replacementLength: replacement.length
  })
}

export function transformInlineFunctionArgumentReturnTarget({
  target,
  draft,
  editRange = draft.range,
  nextSource,
  replacement
}: {
  target: DocumentStructureSelectionReturnTarget | null
  draft: InlineFunctionArgumentDraft
  editRange?: SourceRange
  nextSource: string
  replacement: string
}): DocumentStructureSelectionReturnTarget | null {
  if (!target || target.originRange.filePath !== draft.range.filePath) return target
  const originRange = transformSourceRangeForReplacement({
    range: target.originRange,
    filePath: draft.range.filePath,
    nextSource,
    startOffset: editRange.start.offset,
    endOffset: editRange.end.offset,
    replacementLength: replacement.length
  })
  return originRange ? { ...target, originRange } : null
}

function transformSourceRangeForReplacement({
  range,
  filePath,
  nextSource,
  startOffset,
  endOffset,
  replacementLength
}: {
  range: SourceRange
  filePath: string
  nextSource: string
  startOffset: number
  endOffset: number
  replacementLength: number
}): SourceRange | null {
  if (range.filePath !== filePath) return range
  return createSourceRangeForSelection({
    source: nextSource,
    mainFilePath: filePath,
    selection: {
      start: transformOffset(range.start.offset, startOffset, endOffset, replacementLength),
      end: transformOffset(range.end.offset, startOffset, endOffset, replacementLength)
    }
  })
}

function transformOffset(
  offset: number,
  startOffset: number,
  endOffset: number,
  replacementLength: number
): number {
  if (offset <= startOffset) return offset
  if (offset >= endOffset) {
    return offset + replacementLength - (endOffset - startOffset)
  }
  return startOffset + Math.min(offset - startOffset, replacementLength)
}
