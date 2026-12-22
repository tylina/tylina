export const MANAGED_SKILL_SCOPES = ['user', 'workspace'] as const
export type ManagedSkillScope = (typeof MANAGED_SKILL_SCOPES)[number]
export const MAX_MANAGED_SKILL_ARCHIVE_BYTES = 8 * 1024 * 1024

export interface ManagedSkillIdentity {
  scope: ManagedSkillScope
  id: string
  workspaceRootPath: string | null
}

export interface ManagedSkillDescriptor extends ManagedSkillIdentity {
  description: string
  revision: string
  trusted: boolean
  enabled: boolean
  fileCount: number
  totalBytes: number
}

export interface ManagedSkillReview extends ManagedSkillIdentity {
  description: string
  fileCount: number
  totalBytes: number
  files: string[]
  entrypointPreview: string
  entrypointPreviewTruncated: boolean
}

export interface ManagedSkillContentReview extends ManagedSkillReview {
  revision: string
}

export interface ManagedSkillInstallReview extends ManagedSkillReview {
  archiveFileName: string
  operation: 'install' | 'update'
  reviewId: string
}

export interface ManagedSkillListRequest {
  workspaceRootPath: string
}

export interface ManagedSkillChooseArchiveRequest {
  scope: ManagedSkillScope
  workspaceRootPath: string
}

export interface ManagedSkillPrepareArchiveRequest extends ManagedSkillChooseArchiveRequest {
  archiveFileName: string
  bytes: Uint8Array<ArrayBuffer>
}

export interface ManagedSkillCommitArchiveRequest {
  reviewId: string
  trust: boolean
}

export interface ManagedSkillMutationRequest extends ManagedSkillIdentity {
  revision: string
}

export interface ManagedSkillSetEnabledRequest extends ManagedSkillMutationRequest {
  enabled: boolean
}

export interface ManagedSkillSetTrustRequest extends ManagedSkillMutationRequest {
  trusted: boolean
}

export interface ManagedSkillsApi {
  list(request: ManagedSkillListRequest): Promise<ManagedSkillDescriptor[]>
  review(request: ManagedSkillMutationRequest): Promise<ManagedSkillContentReview>
  // Desktop hosts may offer an owned native chooser. Null means the user cancelled.
  chooseArchive?(request: ManagedSkillChooseArchiveRequest): Promise<ManagedSkillInstallReview | null>
  prepareArchive(request: ManagedSkillPrepareArchiveRequest): Promise<ManagedSkillInstallReview>
  commitArchive(request: ManagedSkillCommitArchiveRequest): Promise<ManagedSkillDescriptor>
  setEnabled(request: ManagedSkillSetEnabledRequest): Promise<ManagedSkillDescriptor>
  setTrust(request: ManagedSkillSetTrustRequest): Promise<ManagedSkillDescriptor>
  remove(request: ManagedSkillMutationRequest): Promise<void>
}

export function createManagedSkillKey(identity: ManagedSkillIdentity): string {
  return identity.scope === 'user'
    ? `user/${identity.id}`
    : `workspace/${encodeURIComponent(identity.workspaceRootPath ?? '')}/${identity.id}`
}
