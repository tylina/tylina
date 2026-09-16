import { Zip, ZipPassThrough, strToU8, zipSync, type Zippable } from 'fflate'
import { describe, expect, test } from 'vitest'

import {
  createManagedSkillKey,
  type ManagedSkillDescriptor,
  type ManagedSkillIdentity
} from '@tylina/editor-host/managed-skills'
import {
  assertManagedSkillInstallCapacity,
  createManagedSkillService,
  managedSkillDescriptorsEqual,
  MAX_STORED_MANAGED_SKILLS,
  MAX_VISIBLE_MANAGED_SKILLS,
  type ManagedSkillStorage,
  type StoredManagedSkill,
  verifyStoredManagedSkill
} from '../src/managed-skills'

const ROOT_A = '/workspace/a'
const ROOT_B = '/workspace/b'
describe('managed Skills', () => {
  test('accepts standard SKILL.md packages and rejects unsafe archives', async () => {
    const service = createService().service
    await expect(service.prepareArchive(request(createArchive())))
      .resolves.toMatchObject({
        id: 'citation-helper',
        description: 'Review supplied citation records.',
        files: ['SKILL.md']
      })
    await expect(service.prepareArchive(request(createWrappedArchiveWithDirectory())))
      .resolves.toMatchObject({
      id: 'citation-helper',
      files: ['SKILL.md', 'references/guide.md']
    })
    await expect(service.prepareArchive(request(zipSync({
      'README.md': strToU8('Not a Skill')
    })))).rejects.toThrow('root SKILL.md')
    await expect(service.prepareArchive(request(createArchive({
      extra: { '../outside.md': strToU8('outside') }
    })))).rejects.toThrow('invalid path')
    await expect(service.prepareArchive(request(createDuplicatePathArchive())))
      .rejects.toThrow('duplicate path')
    await expect(service.prepareArchive(request(createArchive({
      markdown: '---\nname: citation-helper\nname: replaced\ndescription: Duplicate.\n---\n'
    })))).rejects.toThrow('valid YAML metadata')
    await expect(service.prepareArchive(request(createArchive({
      markdown: '---\nname: Citation Helper\ndescription: Invalid name.\n---\n'
    })))).rejects.toThrow('lowercase letters')
    await expect(service.prepareArchive(request(createArchive({
      markdown: '---\nname: citation-helper\ndescription: Review records.\nlicense: MIT\n---\n'
    })))).resolves.toMatchObject({ id: 'citation-helper' })
  })

  test('keeps installation, review, trust and enablement as separate states', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive({
      extra: { 'references/checklist.md': strToU8('# Checklist') }
    })))
    expect(review).toMatchObject({
      operation: 'install',
      scope: 'user',
      archiveFileName: 'citation-helper.zip',
      files: ['SKILL.md', 'references/checklist.md']
    })
    expect(review).not.toHaveProperty('revision')
    expect(review).not.toHaveProperty('trusted')
    expect(review).not.toHaveProperty('enabled')

    const installed = await fixture.service.commitArchive({
      reviewId: review.reviewId,
      trust: false
    })
    expect(installed).not.toHaveProperty('archiveFileName')
    await expect(fixture.service.setEnabled({
      ...identity(installed),
      revision: installed.revision,
      enabled: true
    })).rejects.toThrow('Review and trust')
    const trustReview = await fixture.service.review({
      ...identity(installed),
      revision: installed.revision
    })
    expect(trustReview.entrypointPreview).toBe(skillMarkdown())
    expect(trustReview).not.toHaveProperty('reviewId')
    expect(trustReview).not.toHaveProperty('archiveFileName')
    const trusted = await fixture.service.setTrust({
      ...identity(installed),
      revision: installed.revision,
      trusted: true
    })
    const enabled = await fixture.service.setEnabled({
      ...identity(trusted),
      revision: trusted.revision,
      enabled: true
    })
    await expect(fixture.service.listActive(ROOT_A)).resolves.toEqual([
      expect.objectContaining({ id: 'citation-helper', enabled: true })
    ])
    const resource = await fixture.service.readResource(
      ROOT_A,
      'user/citation-helper/SKILL.md'
    )
    expect(resource).toEqual(strToU8(skillMarkdown()))
    resource[0] = 0
    await expect(fixture.service.readResource(
      ROOT_A,
      'user/citation-helper/SKILL.md'
    )).resolves.toEqual(strToU8(skillMarkdown()))
    expect(fixture.storage.loadCount).toBe(0)
    expect(fixture.storage.updateCount).toBe(2)
    expect(enabled.trusted).toBe(true)
  })

  test('updates trust and enablement without loading or replacing archive content', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({ reviewId: review.reviewId, trust: false })
    const loadCount = fixture.storage.loadCount
    const putCount = fixture.storage.putCount

    const trusted = await fixture.service.setTrust({
      ...identity(installed),
      revision: installed.revision,
      trusted: true
    })
    await fixture.service.setEnabled({
      ...identity(trusted),
      revision: trusted.revision,
      enabled: true
    })

    expect(fixture.storage.loadCount).toBe(loadCount)
    expect(fixture.storage.putCount).toBe(putCount)
    expect(fixture.storage.updateCount).toBe(2)
  })

  test('keeps old content active until a reviewed update commits', async () => {
    const fixture = createService()
    const firstReview = await fixture.service.prepareArchive(request(createArchive()))
    const first = await fixture.service.commitArchive({
      reviewId: firstReview.reviewId,
      trust: true
    })

    await expect(fixture.service.prepareArchive(request(strToU8('not a zip'))))
      .rejects.toThrow()
    await expect(fixture.service.listActive(ROOT_A)).resolves.toHaveLength(1)

    const updateReview = await fixture.service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Updated instructions\n')
    })))
    expect(updateReview).toMatchObject({
      operation: 'update'
    })
    expect(updateReview).not.toHaveProperty('previousRevision')
    expect(updateReview).not.toHaveProperty('revision')
    await expect(fixture.service.listActive(ROOT_A)).resolves.toEqual([
      expect.objectContaining({ revision: first.revision, enabled: true })
    ])

    const updated = await fixture.service.commitArchive({
      reviewId: updateReview.reviewId,
      trust: false
    })
    expect(updated).toMatchObject({ trusted: false, enabled: false })
    await expect(fixture.service.listActive(ROOT_A)).resolves.toEqual([])
    await expect(fixture.service.setEnabled({
      ...identity(updated),
      revision: first.revision,
      enabled: true
    })).rejects.toThrow('changed')
  })

  test('prevents an older review from replacing a newer committed update', async () => {
    const fixture = createService()
    const initialReview = await fixture.service.prepareArchive(request(createArchive()))
    await fixture.service.commitArchive({
      reviewId: initialReview.reviewId,
      trust: true
    })
    const older = await fixture.service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Older update\n')
    })))
    const newer = await fixture.service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Newer update\n')
    })))
    const installed = await fixture.service.commitArchive({
      reviewId: newer.reviewId,
      trust: true
    })
    await expect(fixture.service.commitArchive({
      reviewId: older.reviewId,
      trust: true
    })).rejects.toThrow('changed after this review')
    await expect(fixture.service.listActive(ROOT_A)).resolves.toEqual([
      expect.objectContaining({ revision: installed.revision })
    ])
  })

  test('rechecks the reviewed revision inside the storage write', async () => {
    const fixture = createService()
    const initialReview = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({
      reviewId: initialReview.reviewId,
      trust: true
    })
    const update = await fixture.service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Reviewed update\n')
    })))
    fixture.storage.replaceRevisionBeforeNextPut(
      identity(installed),
      'other-tab-revision'
    )

    await expect(fixture.service.commitArchive({
      reviewId: update.reviewId,
      trust: true
    })).rejects.toThrow('changed after this review')
    expect(fixture.storage.candidate(identity(installed)).descriptor.revision)
      .toBe('other-tab-revision')
  })

  test('rejects a concurrent trust change without inventing another state version', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({
      reviewId: review.reviewId,
      trust: true
    })
    fixture.storage.replaceStateBeforeNextUpdate(identity(installed), {
      trusted: false,
      enabled: false
    })

    await expect(fixture.service.setEnabled({
      ...identity(installed),
      revision: installed.revision,
      enabled: false
    })).rejects.toThrow('changed')
    expect(fixture.storage.candidate(identity(installed)).descriptor)
      .toMatchObject({ trusted: false, enabled: false })
  })

  test('does not return a resource after trust is revoked while its content loads', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({
      reviewId: review.reviewId,
      trust: true
    })
    const reader = createManagedSkillService({ storage: fixture.storage })
    const paused = fixture.storage.pauseNextLoad()

    const reading = reader.readResource(ROOT_A, 'user/citation-helper/SKILL.md')
    await paused.started
    await fixture.service.setTrust({
      ...identity(installed),
      revision: installed.revision,
      trusted: false
    })
    paused.release()

    await expect(reading).rejects.toThrow('changed while its resource was being read')
  })

  test('rejects oversized managed resources before returning their bytes', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive({
      extra: { 'references/large.txt': new Uint8Array(128 * 1024 + 1) }
    })))
    await fixture.service.commitArchive({ reviewId: review.reviewId, trust: true })

    await expect(fixture.service.readResource(
      ROOT_A,
      'user/citation-helper/references/large.txt'
    )).rejects.toThrow('exceeds its read limit')
  })

  test('bounds both visible and retained installed Skill descriptors', () => {
    const userSkills = Array.from({ length: MAX_VISIBLE_MANAGED_SKILLS }, (_, index) =>
      descriptor('user', `user-${index}`))
    expect(() => assertManagedSkillInstallCapacity(
      userSkills,
      descriptor('workspace', 'workspace-extra', ROOT_A)
    )).toThrow('Remove an installed Skill')

    const mixed = [
      ...userSkills.slice(0, MAX_VISIBLE_MANAGED_SKILLS - 1),
      descriptor('workspace', 'workspace-existing', ROOT_A)
    ]
    expect(() => assertManagedSkillInstallCapacity(
      mixed,
      descriptor('user', 'user-extra')
    )).toThrow('Remove an installed Skill')

    const retained = Array.from({ length: MAX_STORED_MANAGED_SKILLS }, (_, index) =>
      descriptor('workspace', `stored-${index}`, `/workspace/${index}`))
    expect(() => assertManagedSkillInstallCapacity(
      retained,
      descriptor('workspace', 'stored-extra', '/workspace/extra')
    )).toThrow('Remove an installed Skill')
  })

  test('isolates workspace Skills and expires reviews without changing installed content', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive(), 'workspace'))
    const installed = await fixture.service.commitArchive({
      reviewId: review.reviewId,
      trust: true
    })
    await expect(fixture.service.list({ workspaceRootPath: ROOT_A })).resolves.toEqual([
      expect.objectContaining({ id: installed.id, workspaceRootPath: ROOT_A })
    ])
    await expect(fixture.service.list({ workspaceRootPath: ROOT_B })).resolves.toEqual([])
    await expect(fixture.service.readResource(
      ROOT_B,
      'workspace/citation-helper/SKILL.md'
    )).rejects.toThrow('unavailable')

    const expiring = await fixture.service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Later\n')
    }), 'workspace'))
    fixture.advance(10 * 60 * 1000)
    await expect(fixture.service.commitArchive({
      reviewId: expiring.reviewId,
      trust: true
    })).rejects.toThrow('expired')
    await expect(fixture.service.list({ workspaceRootPath: ROOT_A })).resolves.toEqual([
      expect.objectContaining({ revision: installed.revision, enabled: true })
    ])
  })

  test('revalidates persisted metadata and archive content', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({
      reviewId: review.reviewId,
      trust: true
    })
    const stored = fixture.storage.candidate(identity(installed))
    await expect(verifyStoredManagedSkill(structuredClone(stored))).resolves.toMatchObject({
      descriptor: { id: 'citation-helper' }
    })

    const descriptorWithIgnoredMetadata = structuredClone(stored)
    Object.assign(descriptorWithIgnoredMetadata.descriptor, {
      archiveFileName: 'old-persisted-label.zip',
      inventedMetadata: true
    })
    await expect(verifyStoredManagedSkill(descriptorWithIgnoredMetadata)).resolves.not.toHaveProperty(
      'descriptor.archiveFileName'
    )

    const changedMetadata = structuredClone(stored)
    changedMetadata.descriptor.description = 'Unreviewed description'
    await expect(verifyStoredManagedSkill(changedMetadata)).rejects.toThrow('invalid')

    const changedArchive = structuredClone(stored)
    changedArchive.archiveBytes[0] ^= 0xff
    await expect(verifyStoredManagedSkill(changedArchive)).rejects.toThrow()
  })

  test('keeps review read-only and rejects trust changes against a stale revision', async () => {
    const fixture = createService()
    const installReview = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({
      reviewId: installReview.reviewId,
      trust: false
    })
    const reviewed = await fixture.service.review({
      ...identity(installed),
      revision: installed.revision
    })
    expect(reviewed).toMatchObject({
      revision: installed.revision,
      entrypointPreview: skillMarkdown()
    })
    const update = await fixture.service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Updated\n')
    })))
    const updated = await fixture.service.commitArchive({ reviewId: update.reviewId, trust: false })
    await expect(fixture.service.setTrust({
      ...identity(installed),
      revision: installed.revision,
      trusted: true
    })).rejects.toThrow('changed')
    await expect(fixture.service.setTrust({
      ...identity(updated),
      revision: updated.revision,
      trusted: true
    })).resolves.toMatchObject({ trusted: true })
  })

  test('copies caller bytes and bounds concurrent archive preparation', async () => {
    const bytes = createArchive()
    const copied = createService().service.prepareArchive(request(bytes))
    bytes.fill(0)
    await expect(copied).resolves.toMatchObject({ id: 'citation-helper' })

    const service = createManagedSkillService({
      storage: new MemoryManagedSkillStorage()
    })
    const first = service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# First\n')
    })))
    const second = service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Second\n')
    })))
    await expect(service.prepareArchive(request(createArchive({
      markdown: skillMarkdown('# Third\n')
    })))).rejects.toThrow('current Skill archive reviews')
    await expect(Promise.all([first, second])).resolves.toHaveLength(2)
  })

  test('rejects new and in-flight operations after disposal', async () => {
    const fixture = createService()
    const review = await fixture.service.prepareArchive(request(createArchive()))
    const installed = await fixture.service.commitArchive({
      reviewId: review.reviewId,
      trust: true
    })
    const reader = createManagedSkillService({ storage: fixture.storage })
    const paused = fixture.storage.pauseNextLoad()
    const reading = reader.readResource(ROOT_A, 'user/citation-helper/SKILL.md')
    await paused.started

    reader.dispose()
    paused.release()

    await expect(reading).rejects.toThrow('closed')
    await expect(reader.list({ workspaceRootPath: ROOT_A })).rejects.toThrow('closed')
    await expect(reader.setEnabled({
      ...identity(installed),
      revision: installed.revision,
      enabled: false
    })).rejects.toThrow('closed')
  })
})

function createService() {
  const storage = new MemoryManagedSkillStorage()
  let timestamp = 1_000
  let reviewSequence = 0
  let revisionSequence = 0
  const service = createManagedSkillService({
    storage,
    now: () => timestamp,
    createReviewId: () => `review-${reviewSequence += 1}`,
    createRevision: () => `revision-${revisionSequence += 1}`
  })
  return {
    service,
    storage,
    advance(milliseconds: number) { timestamp += milliseconds }
  }
}

function request(
  bytes: Uint8Array<ArrayBuffer>,
  scope: 'user' | 'workspace' = 'user'
) {
  return {
    scope,
    workspaceRootPath: ROOT_A,
    archiveFileName: 'citation-helper.zip',
    bytes
  }
}

function identity(skill: ManagedSkillDescriptor): ManagedSkillIdentity {
  return {
    scope: skill.scope,
    id: skill.id,
    workspaceRootPath: skill.workspaceRootPath
  }
}

function descriptor(
  scope: 'user' | 'workspace',
  id: string,
  workspaceRootPath: string | null = null
): ManagedSkillDescriptor {
  return {
    scope,
    id,
    workspaceRootPath: scope === 'workspace' ? workspaceRootPath : null,
    description: 'Test Skill.',
    revision: `revision-${id}`,
    trusted: false,
    enabled: false,
    fileCount: 1,
    totalBytes: 1
  }
}

function skillMarkdown(body = '# Citation Helper\n'): string {
  return '---\nname: citation-helper\n' +
    'description: Review supplied citation records.\n---\n\n' + body
}

function createArchive({
  markdown = skillMarkdown(),
  extra = {}
}: {
  markdown?: string
  extra?: Zippable
} = {}): Uint8Array<ArrayBuffer> {
  return zipSync({ 'SKILL.md': strToU8(markdown), ...extra })
}

function createDuplicatePathArchive(): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = []
  const archive = new Zip((error, chunk) => {
    if (error) throw error
    chunks.push(chunk)
  })
  const add = (path: string, value: string) => {
    const file = new ZipPassThrough(path)
    archive.add(file)
    file.push(strToU8(value), true)
  }
  add('SKILL.md', skillMarkdown())
  add('SKILL.md', skillMarkdown('# Replaced\n'))
  archive.end()
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

function createWrappedArchiveWithDirectory(): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = []
  const archive = new Zip((error, chunk) => {
    if (error) throw error
    chunks.push(chunk)
  })
  const add = (path: string, bytes: Uint8Array) => {
    const file = new ZipPassThrough(path)
    archive.add(file)
    file.push(bytes, true)
  }
  add('wrapped/', new Uint8Array())
  add('wrapped/SKILL.md', strToU8(skillMarkdown()))
  add('wrapped/references/guide.md', strToU8('# Guide'))
  archive.end()
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

class MemoryManagedSkillStorage implements ManagedSkillStorage {
  readonly #skills = new Map<string, StoredManagedSkill>()
  #nextLoad: {
    started(): void
    wait: Promise<void>
  } | null = null
  #beforeNextPut: (() => void) | null = null
  #beforeNextUpdate: (() => void) | null = null
  loadCount = 0
  putCount = 0
  updateCount = 0

  async list(workspaceRootPath: string): Promise<ManagedSkillDescriptor[]> {
    return [...this.#skills.values()]
      .map((skill) => skill.descriptor)
      .filter((skill) => skill.scope === 'user' || skill.workspaceRootPath === workspaceRootPath)
  }

  async load(identityValue: ManagedSkillIdentity): Promise<StoredManagedSkill | null> {
    this.loadCount += 1
    const pending = this.#nextLoad
    this.#nextLoad = null
    pending?.started()
    await pending?.wait
    return this.#skills.get(createManagedSkillKey(identityValue)) ?? null
  }

  async get(identityValue: ManagedSkillIdentity): Promise<ManagedSkillDescriptor | null> {
    return this.#skills.get(createManagedSkillKey(identityValue))?.descriptor ?? null
  }

  async put(
    skill: StoredManagedSkill,
    expected: ManagedSkillDescriptor | null
  ): Promise<void> {
    const beforePut = this.#beforeNextPut
    this.#beforeNextPut = null
    beforePut?.()
    const key = createManagedSkillKey(skill.descriptor)
    const current = this.#skills.get(key)?.descriptor ?? null
    if (!managedSkillDescriptorsEqual(current, expected)) {
      throw new Error('The installed Skill changed after this review; review it again')
    }
    this.putCount += 1
    this.#skills.set(key, skill)
  }

  async update(
    descriptor: ManagedSkillDescriptor,
    expected: ManagedSkillDescriptor
  ): Promise<void> {
    const beforeUpdate = this.#beforeNextUpdate
    this.#beforeNextUpdate = null
    beforeUpdate?.()
    const key = createManagedSkillKey(descriptor)
    const current = this.#skills.get(key)
    if (!current) throw new Error('The managed Skill is no longer installed')
    if (!managedSkillDescriptorsEqual(current.descriptor, expected)) {
      throw new Error('The managed Skill changed; review its current content before continuing')
    }
    this.updateCount += 1
    current.descriptor = descriptor
  }

  candidate(identityValue: ManagedSkillIdentity): Pick<StoredManagedSkill, 'descriptor' | 'archiveBytes'> {
    const current = this.#skills.get(createManagedSkillKey(identityValue))
    if (!current) throw new Error('Missing managed Skill fixture')
    return { descriptor: current.descriptor, archiveBytes: current.archiveBytes }
  }

  replaceRevisionBeforeNextPut(
    identityValue: ManagedSkillIdentity,
    revision: string
  ): void {
    this.#beforeNextPut = () => {
      const current = this.#skills.get(createManagedSkillKey(identityValue))
      if (!current) throw new Error('Missing managed Skill fixture')
      current.descriptor = { ...current.descriptor, revision }
    }
  }

  replaceStateBeforeNextUpdate(
    identityValue: ManagedSkillIdentity,
    state: Pick<ManagedSkillDescriptor, 'trusted' | 'enabled'>
  ): void {
    this.#beforeNextUpdate = () => {
      const current = this.#skills.get(createManagedSkillKey(identityValue))
      if (!current) throw new Error('Missing managed Skill fixture')
      current.descriptor = { ...current.descriptor, ...state }
    }
  }

  pauseNextLoad(): { started: Promise<void>; release(): void } {
    let announceStarted: () => void = () => {}
    let release: () => void = () => {}
    const started = new Promise<void>((resolve) => { announceStarted = resolve })
    const wait = new Promise<void>((resolve) => { release = resolve })
    this.#nextLoad = { started: announceStarted, wait }
    return { started, release }
  }

  async remove(request: ManagedSkillIdentity & { revision: string }): Promise<void> {
    const key = createManagedSkillKey(request)
    const current = this.#skills.get(key)
    if (!current) throw new Error('The managed Skill is no longer installed')
    if (current.descriptor.revision !== request.revision) {
      throw new Error('The managed Skill changed; review its current content before continuing')
    }
    this.#skills.delete(key)
  }
}
