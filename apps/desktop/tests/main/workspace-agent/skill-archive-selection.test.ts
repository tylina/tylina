import { mkdtemp, mkdir, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_MANAGED_SKILL_ARCHIVE_BYTES } from '@tylina/editor-host/managed-skills'
import { chooseAndPrepareSkillArchive } from '../../../src/main/workspace-agent/skill-archive-selection'

describe('desktop native Skill archive selection', () => {
  let root: string
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'tylina-skill-selection-')) })
  afterEach(async () => { await rm(root, { recursive: true, force: true }) })

  const request = { scope: 'workspace' as const, workspaceRootPath: '/workspace/paper' }

  test('cancel performs no read or archive preparation', async () => {
    const prepareArchive = vi.fn()
    await expect(chooseAndPrepareSkillArchive(request, async () => null, { prepareArchive }))
      .resolves.toBeNull()
    expect(prepareArchive).not.toHaveBeenCalled()
  })

  test('prepares only the selected file with its basename and bounded bytes', async () => {
    const selected = join(root, 'lab-policy.ZIP')
    await writeFile(selected, new Uint8Array([1, 2, 3]))
    const review = { reviewId: 'review-one' }
    const prepareArchive = vi.fn().mockResolvedValue(review)
    await expect(chooseAndPrepareSkillArchive(request, async () => selected, { prepareArchive }))
      .resolves.toEqual(review)
    expect(prepareArchive).toHaveBeenCalledExactlyOnceWith({
      ...request, archiveFileName: 'lab-policy.ZIP', bytes: new Uint8Array([1, 2, 3])
    })
  })

  test('rejects a non-ZIP, empty archive, oversized archive and directory without preparing', async () => {
    const prepareArchive = vi.fn()
    const empty = join(root, 'empty.zip')
    await writeFile(empty, '')
    const large = join(root, 'large.zip')
    await writeFile(large, '')
    await truncate(large, MAX_MANAGED_SKILL_ARCHIVE_BYTES + 1)
    const directory = join(root, 'directory.zip')
    await mkdir(directory)
    for (const file of [join(root, 'unrelated.txt'), empty, large, directory]) {
      await expect(chooseAndPrepareSkillArchive(request, async () => file, { prepareArchive }))
        .rejects.toThrow()
    }
    expect(prepareArchive).not.toHaveBeenCalled()
  })
})
