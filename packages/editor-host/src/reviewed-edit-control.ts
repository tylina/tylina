import { isCanonicalVirtualWorkspaceRelativePath } from './virtual-workspace-path'

export type ReviewedEditRequest =
  | { kind: 'request-edit-review'; file: string; source: string; expectedVersion: string; expectedSourceRevision: number }
  | { kind: 'get-edit-review'; proposalId: string }

export type ReviewedEditStatus =
  | { state: 'pending' | 'applying' | 'declined' | 'expired' | 'failed' }
  | { state: 'applied'; saved: boolean }

export function isReviewId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)
}

export function normalizeReviewedEditRequest(candidate: Record<string, unknown>): ReviewedEditRequest | null {
  if (candidate.kind === 'get-edit-review') {
    return isReviewId(candidate.proposalId) ? { kind: candidate.kind, proposalId: candidate.proposalId } : null
  }
  const { file, source, expectedVersion, expectedSourceRevision } = candidate
  if (candidate.kind !== 'request-edit-review' || typeof file !== 'string' || file.length > 4096 ||
    !file.toLowerCase().endsWith('.typ') || !isCanonicalVirtualWorkspaceRelativePath(file) ||
    typeof source !== 'string' || source.length > 128 * 1024 ||
    typeof expectedVersion !== 'string' || !/^[a-f0-9]{64}$/.test(expectedVersion) ||
    typeof expectedSourceRevision !== 'number' || !Number.isSafeInteger(expectedSourceRevision) || expectedSourceRevision < 0) return null
  return { kind: candidate.kind, file, source, expectedVersion, expectedSourceRevision }
}

export function normalizeReviewedEditStatus(value: unknown): ReviewedEditStatus | null {
  if (!value || typeof value !== 'object') return null
  const { state, saved } = value as Record<string, unknown>
  switch (state) {
    case 'pending': case 'applying': case 'declined': case 'expired': case 'failed': return { state }
    case 'applied': return typeof saved === 'boolean' ? { state, saved } : null
    default: return null
  }
}
