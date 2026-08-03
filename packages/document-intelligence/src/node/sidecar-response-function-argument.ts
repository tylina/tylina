import type {
  DocumentFunctionArgument,
  DocumentFunctionArgumentKind,
  SourceRange,
  WorkspaceState
} from '../index'
import { convertSourceRangeFromUtf8Offsets } from './source-range-response'

const DOCUMENT_FUNCTION_ARGUMENT_KINDS = new Set<DocumentFunctionArgumentKind>([
  'positional',
  'named',
  'spread',
  'content'
])

export function convertDocumentFunctionArgument(
  workspace: WorkspaceState,
  value: unknown
): DocumentFunctionArgument {
  if (
    !isRecord(value) ||
    !DOCUMENT_FUNCTION_ARGUMENT_KINDS.has(
      value.kind as DocumentFunctionArgumentKind
    ) ||
    (value.name !== undefined && typeof value.name !== 'string') ||
    typeof value.preview !== 'string' ||
    typeof value.truncated !== 'boolean' ||
    typeof value.valuePreview !== 'string' ||
    typeof value.valueTruncated !== 'boolean' ||
    !isRecord(value.range) ||
    !isRecord(value.valueRange)
  ) {
    throw new Error('Tinymist sidecar returned an invalid function argument')
  }
  return {
    kind: value.kind as DocumentFunctionArgumentKind,
    ...(typeof value.name === 'string' ? { name: value.name } : {}),
    preview: value.preview,
    truncated: value.truncated,
    valuePreview: value.valuePreview,
    valueTruncated: value.valueTruncated,
    range: convertSourceRangeFromUtf8Offsets(
      workspace,
      value.range as unknown as SourceRange
    ),
    valueRange: convertSourceRangeFromUtf8Offsets(
      workspace,
      value.valueRange as unknown as SourceRange
    )
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
