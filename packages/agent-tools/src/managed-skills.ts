import type {
  ManagedSkillCommitArchiveRequest,
  ManagedSkillDescriptor,
  ManagedSkillIdentity,
  ManagedSkillInstallReview,
  ManagedSkillListRequest,
  ManagedSkillMutationRequest,
  ManagedSkillPrepareArchiveRequest,
  ManagedSkillReview,
  ManagedSkillsApi,
  ManagedSkillSetEnabledRequest,
  ManagedSkillSetTrustRequest
} from '@tylina/editor-host/managed-skills'
import {
  createManagedSkillKey
} from '@tylina/editor-host/managed-skills'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

import {
  prepareManagedSkillArchive,
  type ManagedSkillArchiveFile,
  type PreparedManagedSkillArchive
} from './managed-skill-archive'
import { MAX_MCP_SKILL_RESOURCE_BYTES } from './skills'

const MAX_PENDING_INSTALLS = 2
const MAX_PENDING_INSTALL_BYTES = 64 * 1024 * 1024
const MAX_QUEUED_PREPARATIONS = 2
const REVIEW_TTL_MS = 10 * 60 * 1000
const MAX_CACHED_SKILLS = 4
const MAX_CACHED_SKILL_BYTES = 32 * 1024 * 1024

export const MAX_VISIBLE_MANAGED_SKILLS = 64
export const MAX_STORED_MANAGED_SKILLS = 4096

export interface LoadedManagedSkill {
  descriptor: ManagedSkillDescriptor
  files: ManagedSkillArchiveFile[]
}

export interface StoredManagedSkill extends LoadedManagedSkill {
  archiveBytes: Uint8Array<ArrayBuffer>
}

export interface ManagedSkillStorage {
  list(workspaceRootPath: string): Promise<ManagedSkillDescriptor[]>
  get(identity: ManagedSkillIdentity): Promise<ManagedSkillDescriptor | null>
  load(identity: ManagedSkillIdentity): Promise<LoadedManagedSkill | null>
  put(skill: StoredManagedSkill, expected: ManagedSkillDescriptor | null): Promise<void>
  update(descriptor: ManagedSkillDescriptor, expected: ManagedSkillDescriptor): Promise<void>
  remove(request: ManagedSkillMutationRequest): Promise<void>
}

export function parseStoredManagedSkillDescriptor(value: unknown): ManagedSkillDescriptor {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidStoredSkill()
  const descriptor = value as ManagedSkillDescriptor
  try {
    validateIdentity(descriptor)
  } catch {
    throw invalidStoredSkill()
  }
  if (
    !isBoundedTrimmedString(descriptor.description, 1024) ||
    !isManagedSkillRevision(descriptor.revision) ||
    typeof descriptor.trusted !== 'boolean' ||
    typeof descriptor.enabled !== 'boolean' ||
    (descriptor.enabled && !descriptor.trusted) ||
    !Number.isSafeInteger(descriptor.fileCount) ||
    descriptor.fileCount < 1 ||
    descriptor.fileCount > 512 ||
    !Number.isSafeInteger(descriptor.totalBytes) ||
    descriptor.totalBytes < 1 ||
    descriptor.totalBytes > 32 * 1024 * 1024
  ) {
    throw invalidStoredSkill()
  }
  return cloneDescriptor(descriptor)
}

export async function verifyStoredManagedSkill(
  value: unknown
): Promise<LoadedManagedSkill> {
  if (!value || typeof value !== 'object') throw invalidStoredSkill()
  const candidate = value as Partial<StoredManagedSkill>
  const descriptor = parseStoredManagedSkillDescriptor(candidate.descriptor)
  if (!(candidate.archiveBytes instanceof Uint8Array)) throw invalidStoredSkill()
  const prepared = await prepareManagedSkillArchive({ bytes: candidate.archiveBytes })
  if (
    descriptor.id !== prepared.id ||
    descriptor.description !== prepared.description ||
    descriptor.fileCount !== prepared.files.length ||
    descriptor.totalBytes !== prepared.totalBytes
  ) {
    throw invalidStoredSkill()
  }
  return {
    descriptor,
    files: prepared.files
  }
}

export interface ManagedSkillService extends ManagedSkillsApi {
  listActive(workspaceRootPath: string): Promise<ManagedSkillDescriptor[]>
  readResource(workspaceRootPath: string, path: string): Promise<Uint8Array<ArrayBuffer>>
  dispose(): void
}

interface PendingInstall {
  expiresAt: number
  prepared: PreparedManagedSkillArchive
  descriptor: ManagedSkillDescriptor
  previousDescriptor: ManagedSkillDescriptor | null
}

export function createManagedSkillService({
  storage,
  now = Date.now,
  createReviewId = () => crypto.randomUUID(),
  createRevision = () => crypto.randomUUID()
}: {
  storage: ManagedSkillStorage
  now?: () => number
  createReviewId?: () => string
  createRevision?: () => string
}): ManagedSkillService {
  const pendingInstalls = new Map<string, PendingInstall>()
  const loadedSkills = new Map<string, LoadedManagedSkill>()
  const loadingSkills = new Map<string, Promise<LoadedManagedSkill | null>>()
  let mutationTail = Promise.resolve()
  let preparationTail = Promise.resolve()
  let queuedPreparations = 0
  let disposed = false

  const ensureOpen = (): void => {
    if (disposed) throw new Error('Managed Skill service is closed')
  }

  const mutate = <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      ensureOpen()
    } catch (error) {
      return Promise.reject(error)
    }
    const result = mutationTail.then(async () => {
      ensureOpen()
      const value = await operation()
      ensureOpen()
      return value
    })
    mutationTail = result.then(() => undefined, () => undefined)
    return result
  }
  const enqueuePreparation = <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      ensureOpen()
    } catch (error) {
      return Promise.reject(error)
    }
    const result = preparationTail.then(async () => {
      ensureOpen()
      const value = await operation()
      ensureOpen()
      return value
    })
    preparationTail = result.then(() => undefined, () => undefined)
    return result
  }
  const loadStored = (
    identity: ManagedSkillIdentity,
    revision?: string
  ): Promise<LoadedManagedSkill | null> => {
    ensureOpen()
    const key = createManagedSkillKey(identity)
    const cached = loadedSkills.get(key)
    if (cached && (!revision || cached.descriptor.revision === revision)) {
      loadedSkills.delete(key)
      loadedSkills.set(key, cached)
      return Promise.resolve(cached)
    }
    if (cached) loadedSkills.delete(key)
    const loading = loadingSkills.get(key)
    if (loading) return loading.then((skill) =>
      skill && revision && skill.descriptor.revision !== revision
        ? loadStored(identity, revision)
        : skill
    )
    const pending = storage.load(identity).then((skill) => {
      ensureOpen()
      if (skill && loadingSkills.get(key) === pending) rememberContent(skill)
      return skill
    }).finally(() => {
      if (loadingSkills.get(key) === pending) loadingSkills.delete(key)
    })
    loadingSkills.set(key, pending)
    return pending
  }
  const rememberContent = (skill: LoadedManagedSkill): void => {
    if (disposed) return
    const key = createManagedSkillKey(skill.descriptor)
    loadingSkills.delete(key)
    loadedSkills.delete(key)
    // StoredManagedSkill also carries the compressed archive. Keep only the
    // expanded files needed by resource reads so the cache budget is real.
    loadedSkills.set(key, {
      descriptor: skill.descriptor,
      files: skill.files
    })
    trimLoadedSkills()
  }
  const rememberDescriptor = (descriptor: ManagedSkillDescriptor): void => {
    if (disposed) return
    const key = createManagedSkillKey(descriptor)
    const loaded = loadedSkills.get(key)
    if (!loaded) return
    loadedSkills.delete(key)
    loadedSkills.set(key, { ...loaded, descriptor })
  }
  const list = async (request: ManagedSkillListRequest): Promise<ManagedSkillDescriptor[]> => {
    ensureOpen()
    if (!request || typeof request !== 'object') {
      throw new Error('The managed Skill list request is invalid')
    }
    requireWorkspaceRoot(request.workspaceRootPath)
    await mutationTail
    ensureOpen()
    const skills = await storage.list(request.workspaceRootPath)
    ensureOpen()
    return sortSkills(skills)
  }
  const loadCurrentContent = async (
    request: ManagedSkillMutationRequest
  ): Promise<LoadedManagedSkill> => {
    const descriptor = await loadCurrentDescriptor(request)
    const current = await loadStored(request, descriptor.revision)
    if (!current) throw new Error('The managed Skill is no longer installed')
    if (current.descriptor.revision !== descriptor.revision) {
      throw new Error('The managed Skill changed; review its current content before continuing')
    }
    return { ...current, descriptor }
  }
  const loadCurrentDescriptor = async (
    request: ManagedSkillMutationRequest
  ): Promise<ManagedSkillDescriptor> => {
    validateMutationRequest(request)
    const current = await storage.get(request)
    if (!current) throw new Error('The managed Skill is no longer installed')
    if (current.revision !== request.revision) {
      throw new Error('The managed Skill changed; review its current content before continuing')
    }
    return current
  }

  return {
    list,

    async review(request) {
      ensureOpen()
      await mutationTail
      ensureOpen()
      const current = await loadCurrentContent(request)
      ensureOpen()
      return {
        ...createContentReview(current.descriptor, current.files),
        revision: current.descriptor.revision
      }
    },

    async listActive(workspaceRootPath) {
      return (await list({ workspaceRootPath })).filter((skill) =>
        skill.enabled && skill.trusted
      )
    },

    async prepareArchive(request) {
      ensureOpen()
      validatePrepareRequest(request)
      if (queuedPreparations >= MAX_QUEUED_PREPARATIONS) {
        throw new Error('Wait for the current Skill archive reviews to finish')
      }
      const archiveBytes = new Uint8Array(request.bytes)
      queuedPreparations += 1
      try {
        return await enqueuePreparation(async () => {
          expirePending()
          const archiveFileName = request.archiveFileName.trim()
          const prepared = await prepareManagedSkillArchive({ bytes: archiveBytes })
          const identity: ManagedSkillIdentity = {
            scope: request.scope,
            id: prepared.id,
            workspaceRootPath: request.scope === 'workspace' ? request.workspaceRootPath : null
          }
          await mutationTail
          const previousDescriptor = await storage.get(identity)
          const previous = previousDescriptor
            ? await loadStored(identity, previousDescriptor.revision)
            : null
          ensureOpen()
          const timestamp = now()
          const sameContent = previous ? archiveFilesEqual(previous.files, prepared.files) : false
          const revision = sameContent ? previous!.descriptor.revision : createRevision()
          if (!isManagedSkillRevision(revision) ||
            (!sameContent && revision === previous?.descriptor.revision)) {
            throw new Error('The managed Skill revision provider returned an invalid revision')
          }
          const descriptor: ManagedSkillDescriptor = {
            ...identity,
            description: prepared.description,
            revision,
            trusted: sameContent ? previous!.descriptor.trusted : false,
            enabled: sameContent ? previous!.descriptor.enabled : false,
            fileCount: prepared.files.length,
            totalBytes: prepared.totalBytes
          }
          const reviewId = createReviewId()
          pendingInstalls.set(reviewId, {
            expiresAt: timestamp + REVIEW_TTL_MS,
            prepared,
            descriptor,
            previousDescriptor: previousDescriptor
              ? cloneDescriptor(previousDescriptor)
              : null
          })
          trimPendingInstalls()
          return {
            ...createContentReview(descriptor, prepared.files),
            archiveFileName,
            reviewId,
            operation: previous ? 'update' : 'install'
          } satisfies ManagedSkillInstallReview
        })
      } finally {
        queuedPreparations -= 1
      }
    },

    commitArchive(request: ManagedSkillCommitArchiveRequest) {
      if (
        typeof request?.reviewId !== 'string' ||
        request.reviewId.length === 0 ||
        request.reviewId.length > 256 ||
        typeof request.trust !== 'boolean'
      ) {
        return Promise.reject(new Error('The managed Skill install confirmation is invalid'))
      }
      return mutate(async () => {
        expirePending()
        const candidate = pendingInstalls.get(request.reviewId)
        if (!candidate) {
          throw new Error('The managed Skill review expired or no longer matches this content')
        }
        const current = await storage.get(candidate.descriptor)
        if (!managedSkillDescriptorsEqual(current, candidate.previousDescriptor)) {
          pendingInstalls.delete(request.reviewId)
          throw new Error('The installed Skill changed after this review; review it again')
        }
        const descriptor: ManagedSkillDescriptor = {
          ...candidate.descriptor,
          trusted: request.trust,
          enabled: request.trust
        }
        const stored = {
          descriptor,
          archiveBytes: candidate.prepared.archiveBytes,
          files: candidate.prepared.files
        }
        if (candidate.descriptor.revision !== candidate.previousDescriptor?.revision) {
          await storage.put(stored, candidate.previousDescriptor)
          rememberContent(stored)
        } else {
          await storage.update(descriptor, candidate.previousDescriptor!)
          rememberDescriptor(descriptor)
        }
        pendingInstalls.delete(request.reviewId)
        return cloneDescriptor(descriptor)
      })
    },

    setEnabled(request: ManagedSkillSetEnabledRequest) {
      if (typeof request?.enabled !== 'boolean') {
        return Promise.reject(new Error('The managed Skill enabled state is invalid'))
      }
      return mutate(async () => {
        const current = await loadCurrentDescriptor(request)
        if (request.enabled && !current.trusted) {
          throw new Error('Review and trust the current Skill content before enabling it')
        }
        const descriptor = {
          ...current,
          enabled: request.enabled
        }
        await storage.update(descriptor, current)
        rememberDescriptor(descriptor)
        return cloneDescriptor(descriptor)
      })
    },

    setTrust(request: ManagedSkillSetTrustRequest) {
      if (typeof request?.trusted !== 'boolean') {
        return Promise.reject(new Error('The managed Skill trust state is invalid'))
      }
      return mutate(async () => {
        const current = await loadCurrentDescriptor(request)
        const descriptor = {
          ...current,
          trusted: request.trusted,
          enabled: request.trusted ? current.enabled : false
        }
        await storage.update(descriptor, current)
        rememberDescriptor(descriptor)
        return cloneDescriptor(descriptor)
      })
    },

    remove(request: ManagedSkillMutationRequest) {
      return mutate(async () => {
        validateMutationRequest(request)
        await storage.remove(request)
        loadedSkills.delete(createManagedSkillKey(request))
        loadingSkills.delete(createManagedSkillKey(request))
      })
    },

    async readResource(workspaceRootPath, path) {
      ensureOpen()
      requireWorkspaceRoot(workspaceRootPath)
      await mutationTail
      ensureOpen()
      if (!isCanonicalVirtualWorkspaceRelativePath(path)) {
        throw new Error('The managed Skill resource path is invalid')
      }
      const [scope, id, ...resourceSegments] = path.split('/')
      if ((scope !== 'user' && scope !== 'workspace') || !id || resourceSegments.length === 0) {
        throw new Error('The managed Skill resource path is invalid')
      }
      const identity: ManagedSkillIdentity = {
        scope,
        id,
        workspaceRootPath: scope === 'workspace' ? workspaceRootPath : null
      }
      const descriptor = await storage.get(identity)
      ensureOpen()
      if (!descriptor || !descriptor.enabled || !descriptor.trusted) {
        throw new Error('The managed Skill is unavailable')
      }
      const skill = await loadStored(identity, descriptor.revision)
      ensureOpen()
      if (!skill || skill.descriptor.revision !== descriptor.revision) {
        throw new Error('The managed Skill changed while its resource was being read')
      }
      const current = await storage.get(identity)
      ensureOpen()
      if (!managedSkillDescriptorsEqual(current, descriptor) ||
        !current?.enabled || !current.trusted) {
        throw new Error('The managed Skill changed while its resource was being read')
      }
      const resourcePath = resourceSegments.join('/')
      const file = skill.files.find((candidate) => candidate.path === resourcePath)
      if (!file) throw new Error('The managed Skill resource is unavailable')
      if (file.bytes.byteLength > MAX_MCP_SKILL_RESOURCE_BYTES) {
        throw new Error('The managed Skill resource exceeds its read limit')
      }
      return new Uint8Array(file.bytes)
    },

    dispose() {
      if (disposed) return
      disposed = true
      pendingInstalls.clear()
      loadedSkills.clear()
      loadingSkills.clear()
      mutationTail = Promise.resolve()
      preparationTail = Promise.resolve()
    }
  }

  function expirePending(): void {
    const timestamp = now()
    for (const [reviewId, candidate] of pendingInstalls) {
      if (candidate.expiresAt <= timestamp) pendingInstalls.delete(reviewId)
    }
  }

  function trimPendingInstalls(): void {
    const retainedBytes = () => [...pendingInstalls.values()].reduce((total, candidate) =>
      total + candidate.prepared.archiveBytes.byteLength + candidate.prepared.totalBytes, 0)
    while (pendingInstalls.size > MAX_PENDING_INSTALLS ||
      retainedBytes() > MAX_PENDING_INSTALL_BYTES) {
      pendingInstalls.delete(pendingInstalls.keys().next().value!)
    }
  }

  function trimLoadedSkills(): void {
    let retainedBytes = [...loadedSkills.values()].reduce(
      (total, skill) => total + skill.descriptor.totalBytes,
      0
    )
    while (loadedSkills.size > MAX_CACHED_SKILLS ||
      retainedBytes > MAX_CACHED_SKILL_BYTES) {
      const oldestKey = loadedSkills.keys().next().value
      if (!oldestKey) break
      const oldest = loadedSkills.get(oldestKey)!
      loadedSkills.delete(oldestKey)
      retainedBytes -= oldest.descriptor.totalBytes
    }
  }
}

/** Storage owners call this inside the same transaction that creates a descriptor. */
export function assertManagedSkillInstallCapacity(
  installed: readonly ManagedSkillDescriptor[],
  candidate: ManagedSkillDescriptor
): void {
  const candidateKey = createManagedSkillKey(candidate)
  if (installed.some((skill) => createManagedSkillKey(skill) === candidateKey)) return
  if (installed.length >= MAX_STORED_MANAGED_SKILLS) throw managedSkillCapacityError()

  const userCount = installed.reduce(
    (count, skill) => count + (skill.scope === 'user' ? 1 : 0),
    0
  )
  if (candidate.scope === 'workspace') {
    const workspaceCount = installed.reduce((count, skill) =>
      count + (skill.scope === 'workspace' &&
        skill.workspaceRootPath === candidate.workspaceRootPath ? 1 : 0), 0)
    if (userCount + workspaceCount >= MAX_VISIBLE_MANAGED_SKILLS) {
      throw managedSkillCapacityError()
    }
    return
  }

  const workspaceCounts = new Map<string, number>()
  for (const skill of installed) {
    if (skill.scope !== 'workspace' || skill.workspaceRootPath === null) continue
    workspaceCounts.set(
      skill.workspaceRootPath,
      (workspaceCounts.get(skill.workspaceRootPath) ?? 0) + 1
    )
  }
  const largestWorkspace = Math.max(0, ...workspaceCounts.values())
  if (userCount + largestWorkspace >= MAX_VISIBLE_MANAGED_SKILLS) {
    throw managedSkillCapacityError()
  }
}

function createContentReview(
  descriptor: ManagedSkillDescriptor,
  files: ManagedSkillArchiveFile[]
): ManagedSkillReview {
  const entrypoint = files.find((file) => file.path === 'SKILL.md')
  if (!entrypoint) throw invalidStoredSkill()
  const entrypointText = new TextDecoder('utf-8', {
    fatal: true,
    ignoreBOM: true
  }).decode(entrypoint.bytes)
  const entrypointPreview = entrypointText.slice(0, 32 * 1024)
  return {
    scope: descriptor.scope,
    id: descriptor.id,
    workspaceRootPath: descriptor.workspaceRootPath,
    description: descriptor.description,
    fileCount: descriptor.fileCount,
    totalBytes: descriptor.totalBytes,
    files: files.map((file) => file.path),
    entrypointPreview,
    entrypointPreviewTruncated: entrypointPreview.length < entrypointText.length
  }
}

function sortSkills(skills: ManagedSkillDescriptor[]): ManagedSkillDescriptor[] {
  return [...skills].map(cloneDescriptor).sort((left, right) =>
    left.scope.localeCompare(right.scope, 'en') ||
    left.id.localeCompare(right.id, 'en')
  )
}

function validatePrepareRequest(request: ManagedSkillPrepareArchiveRequest): void {
  if (!request || typeof request !== 'object') {
    throw new Error('The managed Skill install request is invalid')
  }
  requireWorkspaceRoot(request.workspaceRootPath)
  if (request.scope !== 'user' && request.scope !== 'workspace') {
    throw new Error('The managed Skill scope is invalid')
  }
  if (!isSafeLabel(request.archiveFileName)) {
    throw new Error('The managed Skill archive filename is invalid')
  }
  if (!(request.bytes instanceof Uint8Array)) {
    throw new Error('The managed Skill archive bytes are invalid')
  }
}

function validateIdentity(identity: ManagedSkillIdentity): void {
  if (
    (identity.scope !== 'user' && identity.scope !== 'workspace') ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(identity.id) ||
    identity.id.length > 64 ||
    (identity.scope === 'user' && identity.workspaceRootPath !== null) ||
    (identity.scope === 'workspace' && (
      typeof identity.workspaceRootPath !== 'string' ||
      identity.workspaceRootPath.length === 0 ||
      identity.workspaceRootPath.length > 8192 ||
      identity.workspaceRootPath.includes('\0')
    ))
  ) {
    throw new Error('The managed Skill identity is invalid')
  }
}

function validateMutationRequest(request: ManagedSkillMutationRequest): void {
  if (!request || typeof request !== 'object') {
    throw new Error('The managed Skill mutation request is invalid')
  }
  validateIdentity(request)
  if (!isManagedSkillRevision(request.revision)) {
    throw new Error('The managed Skill mutation revision is invalid')
  }
}

function isManagedSkillRevision(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(value)
}

function archiveFilesEqual(
  left: ManagedSkillArchiveFile[],
  right: ManagedSkillArchiveFile[]
): boolean {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    const file = left[index]!
    const candidate = right[index]
    if (!candidate || file.path !== candidate.path || file.bytes.byteLength !== candidate.bytes.byteLength) {
      return false
    }
    for (let offset = 0; offset < file.bytes.byteLength; offset += 1) {
      if (file.bytes[offset] !== candidate.bytes[offset]) return false
    }
  }
  return true
}

function requireWorkspaceRoot(value: string): void {
  if (typeof value !== 'string' || value.length === 0 ||
    value.length > 8192 || value.includes('\0')) {
    throw new Error('The managed Skill workspace is invalid')
  }
}

function isSafeLabel(value: unknown): value is string {
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= 256 &&
    !/[\u0000-\u001f\u007f]/u.test(value)
}

function isBoundedTrimmedString(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maximum &&
    value === value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
}

function cloneDescriptor(descriptor: ManagedSkillDescriptor): ManagedSkillDescriptor {
  return {
    scope: descriptor.scope,
    id: descriptor.id,
    workspaceRootPath: descriptor.workspaceRootPath,
    description: descriptor.description,
    revision: descriptor.revision,
    trusted: descriptor.trusted,
    enabled: descriptor.enabled,
    fileCount: descriptor.fileCount,
    totalBytes: descriptor.totalBytes
  }
}

export function managedSkillDescriptorsEqual(
  left: ManagedSkillDescriptor | null,
  right: ManagedSkillDescriptor | null
): boolean {
  return left === right || Boolean(left && right &&
    left.scope === right.scope &&
    left.id === right.id &&
    left.workspaceRootPath === right.workspaceRootPath &&
    left.description === right.description &&
    left.revision === right.revision &&
    left.trusted === right.trusted &&
    left.enabled === right.enabled &&
    left.fileCount === right.fileCount &&
    left.totalBytes === right.totalBytes)
}

function invalidStoredSkill(): Error {
  return new Error('The stored managed Skill is invalid or no longer matches its reviewed archive')
}

function managedSkillCapacityError(): Error {
  return new Error('Remove an installed Skill before adding another')
}
