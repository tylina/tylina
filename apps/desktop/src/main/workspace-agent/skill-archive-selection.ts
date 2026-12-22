import { open } from 'node:fs/promises'
import { basename, extname } from 'node:path'

import {
  MAX_MANAGED_SKILL_ARCHIVE_BYTES,
  type ManagedSkillChooseArchiveRequest,
  type ManagedSkillInstallReview
} from '@tylina/editor-host/managed-skills'
import type { ManagedSkillService } from '@tylina/agent-tools/managed-skills'

// A path is obtained only from the desktop's owned file dialog, never IPC.
export async function chooseAndPrepareSkillArchive(
  request: ManagedSkillChooseArchiveRequest,
  choose: () => Promise<string | null>,
  service: Pick<ManagedSkillService, 'prepareArchive'>
): Promise<ManagedSkillInstallReview | null> {
  if (!request || (request.scope !== 'user' && request.scope !== 'workspace') ||
      typeof request.workspaceRootPath !== 'string') {
    throw new Error('Invalid Skill archive selection request')
  }
  const path = await choose()
  if (!path) return null
  if (extname(path).toLowerCase() !== '.zip') throw new Error('Choose a Skill ZIP archive')
  const handle = await open(path, 'r')
  let bytes: Uint8Array<ArrayBuffer>
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_MANAGED_SKILL_ARCHIVE_BYTES) {
      throw new Error('Choose a non-empty Skill ZIP archive no larger than 8 MB')
    }
    // Read a bounded snapshot through the same handle used for the size check.
    // Reject a changing size, rather than reading unbounded or partial data.
    const snapshot = new Uint8Array(stat.size + 1)
    let offset = 0
    while (offset < snapshot.length) {
      const { bytesRead } = await handle.read(snapshot, offset, snapshot.length - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    if (offset !== stat.size) throw new Error('Skill archive changed while reading; choose it again')
    bytes = snapshot.subarray(0, offset)
  } finally {
    await handle.close()
  }
  return service.prepareArchive({
    scope: request.scope,
    workspaceRootPath: request.workspaceRootPath,
    archiveFileName: basename(path),
    bytes
  })
}
