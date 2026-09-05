import type { SourceRange } from '@tylina/document-intelligence'

import type {
  DocumentFileNavigationPolicy,
  DocumentFileVisibility
} from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import type { EditorState } from '../types'

const DEFAULT_INVISIBLE_TYPST_FILE_NAMES = new Set(['lib.typ', 'template.typ'])

export function createDefaultDocumentFileNavigationPolicy(): DocumentFileNavigationPolicy {
  return {
    focusFilePath: null,
    visibilityOverrides: {}
  }
}

export function normalizeDocumentFileNavigationPolicy({
  policy,
  filePaths
}: {
  policy: DocumentFileNavigationPolicy | null | undefined
  filePaths: Iterable<string>
}): DocumentFileNavigationPolicy {
  const typstFilePaths = new Set(
    Array.from(filePaths).filter((filePath) => filePath.endsWith('.typ'))
  )
  const focusFilePath =
    policy?.focusFilePath && typstFilePaths.has(policy.focusFilePath)
      ? policy.focusFilePath
      : null
  const visibilityOverrides: Record<string, DocumentFileVisibility> = {}
  for (const [filePath, visibility] of Object.entries(policy?.visibilityOverrides ?? {})) {
    if (
      typstFilePaths.has(filePath) &&
      (visibility === 'visible' || visibility === 'invisible') &&
      (filePath !== focusFilePath || visibility === 'visible')
    ) {
      visibilityOverrides[filePath] = visibility
    }
  }

  return { focusFilePath, visibilityOverrides }
}

export function isDocumentFileInvisible(
  policy: DocumentFileNavigationPolicy,
  filePath: string
): boolean {
  if (policy.focusFilePath === filePath) {
    return false
  }

  const override = policy.visibilityOverrides[filePath]
  if (override) {
    return override === 'invisible'
  }

  return DEFAULT_INVISIBLE_TYPST_FILE_NAMES.has(createPathBasename(filePath).toLowerCase())
}

export function canDocumentFileNavigationPolicyInteractWithRange(
  policy: DocumentFileNavigationPolicy,
  range: SourceRange
): boolean {
  return canDocumentFileNavigationPolicyInteractWithFilePath(policy, range.filePath)
}

export function canDocumentFileNavigationPolicyInteractWithFilePath(
  policy: DocumentFileNavigationPolicy,
  filePath: string
): boolean {
  return policy.focusFilePath
    ? filePath === policy.focusFilePath
    : !isDocumentFileInvisible(policy, filePath)
}

export function toggleDocumentFileInvisible(
  state: EditorState,
  filePath: string
): EditorState {
  if (!isWorkspaceTypstFile(state, filePath)) {
    return state
  }

  return {
    ...state,
    documentFileNavigationPolicy: toggleDocumentFileInvisiblePolicy(
      state.documentFileNavigationPolicy,
      filePath
    )
  }
}

export function toggleDocumentFileInvisiblePolicy(
  policy: DocumentFileNavigationPolicy,
  filePath: string
): DocumentFileNavigationPolicy {
  const currentlyInvisible = isDocumentFileInvisible(policy, filePath)
  return {
    focusFilePath: policy.focusFilePath === filePath ? null : policy.focusFilePath,
    visibilityOverrides: {
      ...policy.visibilityOverrides,
      [filePath]: currentlyInvisible ? 'visible' : 'invisible'
    }
  }
}

export function toggleDocumentFileFocus(
  state: EditorState,
  filePath: string
): EditorState {
  if (!isWorkspaceTypstFile(state, filePath)) {
    return state
  }

  return {
    ...state,
    documentFileNavigationPolicy: toggleDocumentFileFocusPolicy(
      state.documentFileNavigationPolicy,
      filePath
    )
  }
}

export function toggleDocumentFileFocusPolicy(
  policy: DocumentFileNavigationPolicy,
  filePath: string
): DocumentFileNavigationPolicy {
  const focusFilePath = policy.focusFilePath === filePath ? null : filePath
  const visibilityOverrides = {
    ...policy.visibilityOverrides
  }
  if (focusFilePath && isDocumentFileInvisible(policy, filePath)) {
    visibilityOverrides[filePath] = 'visible'
  }

  return {
    focusFilePath,
    visibilityOverrides
  }
}

function isWorkspaceTypstFile(state: EditorState, filePath: string): boolean {
  return filePath.endsWith('.typ') && (
    Boolean(state.workspace.files[filePath]) ||
    Boolean(state.workspace.filePaths?.includes(filePath))
  )
}

function createPathBasename(path: string): string {
  return createWorkspacePathBasename(path)
}
