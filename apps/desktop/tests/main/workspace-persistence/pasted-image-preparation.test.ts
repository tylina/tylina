import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

test('preparing a clipboard image does not publish resources before its source edit is saved', async () => {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-paste-prepare-'))
  const sourceFilePath = join(rootPath, 'main.typ')
  const service = createWorkspacePersistenceService({ settingsFilePath: join(rootPath, 'settings.json'),
    recentFilePath: join(rootPath, 'recent.json'), draftsDirPath: join(rootPath, 'drafts') })
  try {
    await writeFile(sourceFilePath, '= Original')
    const result = await service.preparePastedWorkspaceImage({ rootPath, sourceFilePath,
      mimeType: 'image/png', contentsBase64: 'iVBORw0K' })
    expect(result.resource.contentsBase64).toBe('iVBORw0K')
    expect(await readdir(rootPath)).toEqual(['main.typ'])
  } finally { service.dispose(); await rm(rootPath, { recursive: true, force: true }) }
})
