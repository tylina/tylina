import { afterEach, expect, test } from 'vitest'
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareTemplateWorkspace } from '../../../src/main/template-gallery/prepare-workspace'

const directories: string[] = []
afterEach(async () => { for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true }) })
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'tylina-prepare-template-'))
  directories.push(root)
  await mkdir(join(root, 'template/assets'), { recursive: true })
  await writeFile(join(root, 'template/demo.typ'), '#image("assets/picture.png")')
  await writeFile(join(root, 'template/.config'), 'hidden but part of the template')
  await writeFile(join(root, 'template/assets/picture.png'), new Uint8Array([137, 80, 78, 71, 0, 1]))
  await writeFile(join(root, 'template/assets/font.ttf'), new Uint8Array([0, 1, 0, 0]))
  return { packageRootPath: root, templateRootPath: join(root, 'template'), entryPath: 'demo.typ' }
}

test('prepares the complete directory with text, dotfiles, images and fonts in memory', async () => {
  const input = await fixture()
  const result = await prepareTemplateWorkspace(input)
  expect(result.rootAccess).toBe('memory')
  expect(result.files[result.mainFilePath!].contents).toBe('#image("assets/picture.png")')
  expect(Object.values(result.files).some((file) => file.path.endsWith('/.config'))).toBe(true)
  expect(Object.values(result.resources).map((resource) => resource.kind).sort()).toEqual(['font', 'image'])
  expect(Object.values(result.resources).every((resource) => resource.contentsBase64)).toBe(true)
})

test('rejects missing entrypoints, external directories and symlinks', async () => {
  const input = await fixture()
  await expect(prepareTemplateWorkspace({ ...input, entryPath: 'missing.typ' })).rejects.toThrow('entrypoint')
  await expect(prepareTemplateWorkspace({ ...input, packageRootPath: input.templateRootPath, templateRootPath: input.packageRootPath })).rejects.toThrow('outside')
  await symlink(join(input.templateRootPath, 'demo.typ'), join(input.templateRootPath, 'linked.typ'))
  await expect(prepareTemplateWorkspace(input)).rejects.toThrow('unsupported filesystem entry')
})
