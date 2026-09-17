import { strToU8, zipSync } from 'fflate'

import { createBrowserCoreSkillCollection } from '../../../../../packages/browser-host/src/agent/core-skill-collection'

const manifestUrl = 'https://updates.test/tylina-skill-release.json'

export async function verifyCoreSkillUpdate() {
  const storageName = `tylina-core-skill-test-${crypto.randomUUID()}`
  const databaseName = `${storageName}-core-skills`
  const archive = collectionArchive()
  const version = '0.15.1'
  const release = {
    version,
    minimumTylinaVersion: '0.15.0',
    archive: {
      url: `https://github.com/tylina/tylina-skill/releases/download/v${version}/tylina-skill-${version}.zip`,
      bytes: archive.byteLength,
      sha256: await digest(archive)
    }
  }
  const request = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url === manifestUrl) {
      return Response.json({
        schemaVersion: 1,
        channel: 'stable',
        releases: [
          { ...release, version: '0.16.0', minimumTylinaVersion: '0.16.0',
            archive: { ...release.archive,
              url: 'https://github.com/tylina/tylina-skill/releases/download/v0.16.0/tylina-skill-0.16.0.zip' } },
          release
        ]
      })
    }
    if (url === release.archive.url) {
      return new Response(archive, {
        headers: { 'content-length': String(archive.byteLength) }
      })
    }
    return fetch(input)
  }) as typeof fetch

  const first = await createBrowserCoreSkillCollection({
    baseUrl: new URL('/', location.href),
    storageName,
    tylinaVersion: '0.15.0',
    request,
    manifestUrl
  })
  const before = first.descriptor.version
  const installed = await first.checkForUpdate()
  const pinned = first.descriptor.version
  first.dispose()

  const second = await createBrowserCoreSkillCollection({
    baseUrl: new URL('/', location.href),
    storageName,
    tylinaVersion: '0.15.0',
    request,
    manifestUrl
  })
  const after = second.descriptor.version
  const discovered = (await second.list()).some(({ id }) => id === 'typst-future-domain')
  second.dispose()
  await deleteDatabase(databaseName)
  return { before, installed, pinned, after, discovered }
}

function collectionArchive(): Uint8Array<ArrayBuffer> {
  return zipSync({
    'skills/catalog.json': strToU8(JSON.stringify({
      version: 1,
      collection: { version: '0.15.1', minimumTylinaVersion: '0.15.0' },
      skills: [
        { id: 'typst-authoring', dependencies: [], source: [] },
        { id: 'typst-future-domain', dependencies: ['typst-authoring'], source: [] }
      ],
      entrypoints: []
    })),
    'skills/typst-authoring/SKILL.md': skill('typst-authoring'),
    'skills/typst-future-domain/SKILL.md': skill('typst-future-domain'),
    LICENSE: strToU8('MIT')
  }, { level: 6, mtime: new Date(1980, 0, 1) }) as Uint8Array<ArrayBuffer>
}

function skill(name: string): Uint8Array<ArrayBuffer> {
  return strToU8(
    `---\nname: ${name}\ndescription: Browser update fixture for ${name}.\n---\n`
  ) as Uint8Array<ArrayBuffer>
}

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const value = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...value].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Core Skill test database is still open'))
  })
}
