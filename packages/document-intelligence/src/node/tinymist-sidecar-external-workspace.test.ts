import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))

test(
  'compiles an external workspace without copying sibling dependencies into the request',
  async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-sidecar-external-'))
    const externalMainPath = join(rootPath, 'main.typ')
    const dependencyPath = join(rootPath, 'dependency.typ')
    const assetPath = join(rootPath, 'asset.svg')
    await writeFile(dependencyPath, '#let value = [External dependency]\n', 'utf8')
    await writeFile(
      assetPath,
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
        '<rect width="10" height="10" fill="green"/></svg>',
      'utf8'
    )
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath: externalMainPath,
      rootAccess: 'filesystem',
      filePaths: [externalMainPath, dependencyPath, assetPath],
      files: {
        [externalMainPath]: '#import "dependency.typ": value\n#value\n#image("asset.svg")\n'
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      await expect(client.compileToSvgPages({ workspace })).resolves.toHaveLength(1)
    } finally {
      client.dispose()
      await rm(rootPath, { recursive: true, force: true })
    }
  },
  60_000
)
