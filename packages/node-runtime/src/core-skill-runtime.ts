import {
  CORE_SKILL_COLLECTION_MANIFEST_URL,
  readCoreSkillCollectionArchiveResponse,
  readCoreSkillCollectionManifestResponse,
  selectCoreSkillCollectionRelease
} from '@tylina/agent-tools/core-skill-collection'
import {
  resolveCoreSkillCollectionSelection
} from './core-skill-selection'
import { createCoreSkillCollectionUpdateService } from './core-skill-update'

const UPDATE_TIMEOUT_MS = 60_000

export function createNodeCoreSkillCollectionRuntime({
  packagedSkillsRootPath,
  collectionsDirPath,
  tylinaVersion,
  enabled,
  request = fetch,
  manifestUrl = CORE_SKILL_COLLECTION_MANIFEST_URL
}: {
  packagedSkillsRootPath: string
  collectionsDirPath: string
  tylinaVersion: string
  enabled: boolean
  request?: typeof fetch
  manifestUrl?: string
}) {
  const lifetime = new AbortController()
  const selection = resolveCoreSkillCollectionSelection({
    packagedSkillsRootPath,
    collectionsDirPath,
    tylinaVersion,
    allowUpdatedCollection: enabled
  })
  const service = createCoreSkillCollectionUpdateService({
    collectionsDirPath,
    current: selection.descriptor,
    tylinaVersion,
    loadRelease: async () => {
      const response = await request(manifestUrl, {
        method: 'GET',
        redirect: 'follow',
        cache: 'no-cache',
        headers: { accept: 'application/json' },
        signal: operationSignal(lifetime.signal)
      })
      const index = await readCoreSkillCollectionManifestResponse(response)
      return selectCoreSkillCollectionRelease({
        index,
        current: selection.descriptor,
        tylinaVersion
      })
    },
    loadArchive: async (release) => readCoreSkillCollectionArchiveResponse(
      await request(release.archive.url, {
        method: 'GET',
        redirect: 'follow',
        cache: 'no-cache',
        headers: { accept: 'application/zip' },
        signal: operationSignal(lifetime.signal)
      }),
      release.archive.bytes
    )
  })
  return {
    selection,
    checkForUpdate: () => enabled && !lifetime.signal.aborted
      ? service.check()
      : Promise.resolve(false),
    dispose: () => lifetime.abort()
  }
}

function operationSignal(lifetime: AbortSignal): AbortSignal {
  return AbortSignal.any([
    lifetime,
    AbortSignal.timeout(UPDATE_TIMEOUT_MS)
  ])
}
