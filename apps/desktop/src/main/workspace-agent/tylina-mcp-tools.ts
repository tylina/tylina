import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { DocumentIntelligenceService } from '../document-intelligence/service'
import { createTylinaMcpToolService as createPortableService } from '@tylina/agent-tools/tools'
import type { TylinaMcpToolServiceOptions } from '@tylina/agent-tools/ports'
import { loadTylinaMcpWorkspaceSnapshot } from './tylina-mcp-workspace-snapshot'
import { loadCanonicalTylinaMcpSnapshot } from './tylina-mcp-canonical-snapshot'
export * from '@tylina/agent-tools/tools'

/** Connected editors own canonical snapshots; a standalone runtime reads its scoped filesystem. */
export function createTylinaMcpToolService(options: Omit<TylinaMcpToolServiceOptions,
  'loadSnapshot' | 'sha256' | 'dispose' | 'bundledSlideThemesRoot' | 'intelligence'> & {
  intelligence: DocumentIntelligenceService
}) {
  const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
  return createPortableService({ ...options, sha256,
    bundledSlideThemesRoot: options.skillsRootPath ? join(options.skillsRootPath, '_shared', 'slides', 'themes') : null,
    loadSnapshot: (request) => options.appControl?.getWorkspaceSnapshot
      ? loadCanonicalTylinaMcpSnapshot(request, options.appControl.getWorkspaceSnapshot.bind(options.appControl), sha256)
      : loadTylinaMcpWorkspaceSnapshot({ ...request, sha256 }),
    dispose: () => options.intelligence.dispose?.()
  })
}
