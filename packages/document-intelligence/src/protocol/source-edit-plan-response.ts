import type { SourceEditPlan, WorkspaceState } from '../index'
import {
  sourceContentsForPath,
  utf8OffsetToUtf16Offset
} from './source-offset'

export function convertSourceEditPlanResponse(
  workspace: WorkspaceState,
  filePath: string,
  value: unknown
): SourceEditPlan {
  const sourceEditPlan = expectSourceEditPlan(value)
  const convertedPlan: SourceEditPlan = {
    ...sourceEditPlan,
    ...(sourceEditPlan.selectionOffset === undefined
      ? {}
      : {
          selectionOffset: utf8OffsetToUtf16Offset(
            sourceEditPlan.replacement,
            sourceEditPlan.selectionOffset
          )
        })
  }
  if (
    sourceEditPlan.replaceStartOffset === undefined ||
    sourceEditPlan.replaceEndOffset === undefined
  ) {
    return convertedPlan
  }

  const source = sourceContentsForPath(workspace, filePath)
  const replaceStartOffset = utf8OffsetToUtf16Offset(
    source,
    sourceEditPlan.replaceStartOffset
  )
  const replaceEndOffset = utf8OffsetToUtf16Offset(
    source,
    sourceEditPlan.replaceEndOffset
  )
  if (replaceStartOffset > replaceEndOffset) {
    throw invalidSourceEditPlan()
  }

  return {
    ...convertedPlan,
    replaceStartOffset,
    replaceEndOffset
  }
}

function expectSourceEditPlan(value: unknown): SourceEditPlan {
  if (!isRecord(value) || !isRecord(value.sourceEditPlan)) {
    throw invalidSourceEditPlan()
  }
  const plan = value.sourceEditPlan
  if (
    typeof plan.replacement !== 'string' ||
    (plan.blankPreviewSource !== undefined &&
      typeof plan.blankPreviewSource !== 'string') ||
    (plan.trailingSeparator !== undefined && typeof plan.trailingSeparator !== 'string') ||
    (plan.selectionOffset !== undefined &&
      (typeof plan.selectionOffset !== 'number' ||
        !Number.isInteger(plan.selectionOffset) ||
        plan.selectionOffset < 0)) ||
    (plan.documentInputState !== undefined &&
      plan.documentInputState !== 'continue' &&
      plan.documentInputState !== 'complete' &&
      plan.documentInputState !== 'cancel') ||
    !hasValidOptionalOffsetPair(plan, 'replaceStartOffset', 'replaceEndOffset')
  ) {
    throw invalidSourceEditPlan()
  }

  return plan as unknown as SourceEditPlan
}

function hasValidOptionalOffsetPair(
  value: Record<string, unknown>,
  startKey: string,
  endKey: string
): boolean {
  const start = value[startKey]
  const end = value[endKey]
  if (start === undefined && end === undefined) return true
  return Boolean(
    typeof start === 'number' &&
      Number.isInteger(start) &&
      start >= 0 &&
      typeof end === 'number' &&
      Number.isInteger(end) &&
      end >= start
  )
}

function invalidSourceEditPlan(): Error {
  return new Error('Tinymist sidecar returned an invalid source edit plan')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
