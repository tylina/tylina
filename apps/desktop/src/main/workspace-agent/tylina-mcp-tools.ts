import type { DocumentIntelligenceService } from '../document-intelligence/service'
import { createTylinaMcpToolService as createPortableService } from '@tylina/agent-tools/tools'
import type { TylinaMcpToolServiceOptions } from '@tylina/agent-tools/ports'
import { loadTylinaMcpWorkspaceSnapshot } from '@tylina/node-runtime/workspace'
import { loadCanonicalTylinaMcpSnapshot } from './tylina-mcp-canonical-snapshot'
export * from '@tylina/agent-tools/tools'

/** Connected editors own canonical snapshots; a standalone runtime reads its scoped filesystem. */
export function createTylinaMcpToolService(options: Omit<TylinaMcpToolServiceOptions,
  'loadSnapshot' | 'dispose' | 'intelligence'> & {
  intelligence: DocumentIntelligenceService
}) {
  return createPortableService({ ...options,
    loadSnapshot: (request) => options.appControl?.getWorkspaceSnapshot
      ? loadCanonicalTylinaMcpSnapshot(request, options.appControl.getWorkspaceSnapshot.bind(options.appControl))
      : loadTylinaMcpWorkspaceSnapshot(request),
    dispose: () => options.intelligence.dispose?.()
  })
}
