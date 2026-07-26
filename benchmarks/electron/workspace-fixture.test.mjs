import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'

import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'

test('materializes an external multi-file workspace with resources', () => {
  const tempPath = mkdtempSync(join(tmpdir(), 'tylina-electron-fixture-'))
  try {
    const sourcePath = join(tempPath, 'source')
    const workspacePath = join(tempPath, 'workspace')
    mkdirSync(join(sourcePath, 'slides'), { recursive: true })
    mkdirSync(join(sourcePath, 'images'), { recursive: true })
    mkdirSync(workspacePath)
    writeFileSync(join(sourcePath, 'slides', 'main.typ'), '#import "../theme.typ"\n')
    writeFileSync(join(sourcePath, 'theme.typ'), '#let theme = (:)\n')
    writeFileSync(join(sourcePath, 'images', 'logo.png'), 'png')

    const mainFilePath = materializeElectronFixtureWorkspace({
      fixture: {
        path: join(sourcePath, 'slides', 'main.typ'),
        workspaceRoot: sourcePath
      },
      workspacePath
    })

    assert.equal(mainFilePath, join(workspacePath, 'slides', 'main.typ'))
    assert.equal(readFileSync(join(workspacePath, 'theme.typ'), 'utf8'), '#let theme = (:)\n')
    assert.equal(readFileSync(join(workspacePath, 'images', 'logo.png'), 'utf8'), 'png')
  } finally {
    rmSync(tempPath, { recursive: true, force: true })
  }
})

test('rejects an external fixture outside its workspace root', () => {
  const tempPath = mkdtempSync(join(tmpdir(), 'tylina-electron-fixture-outside-'))
  try {
    const workspacePath = join(tempPath, 'workspace')
    const sourcePath = join(tempPath, 'source')
    mkdirSync(workspacePath)
    mkdirSync(sourcePath)
    const mainFilePath = join(tempPath, 'main.typ')
    writeFileSync(mainFilePath, '= Outside\n')

    assert.throws(
      () => materializeElectronFixtureWorkspace({
        fixture: {
          path: mainFilePath,
          workspaceRoot: sourcePath
        },
        workspacePath
      }),
      /inside its workspace root/
    )
    assert.equal(existsSync(join(workspacePath, 'main.typ')), false)
  } finally {
    rmSync(tempPath, { recursive: true, force: true })
  }
})
