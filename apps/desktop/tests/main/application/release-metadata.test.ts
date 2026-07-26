import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import desktopPackage from '../../../package.json'

const electronBuilderConfigPath = fileURLToPath(
  new URL('../../../electron-builder.yml', import.meta.url)
)

describe('Desktop release metadata', () => {
  test('provides the homepage and maintainer required by Linux packages', () => {
    expect(desktopPackage.homepage).toBe('https://tylina.github.io/')
    expect(desktopPackage.author).toEqual({
      name: 'OrangeX4',
      email: 'orangex4@users.noreply.github.com'
    })
  })

  test('does not register Typst files without an explicit user choice', () => {
    const config = readFileSync(electronBuilderConfigPath, 'utf8')

    expect(config).not.toMatch(/^fileAssociations:/mu)
  })
})
