import { describe, expect, test } from 'vitest'

import desktopPackage from '../../../package.json'

describe('Desktop release metadata', () => {
  test('provides the homepage and maintainer required by Linux packages', () => {
    expect(desktopPackage.homepage).toBe('https://tylina.github.io/')
    expect(desktopPackage.author).toEqual({
      name: 'OrangeX4',
      email: 'orangex4@users.noreply.github.com'
    })
  })
})
