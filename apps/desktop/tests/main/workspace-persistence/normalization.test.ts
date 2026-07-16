import { describe, expect, test } from 'vitest'

import { normalizeWorkspaceRecord } from '../../../src/main/workspace-persistence/normalization'

describe('workspace persistence normalization', () => {
  test('keeps only valid managed Typst paths in the Document navigation policy', () => {
    const mainFilePath = '/project/main.typ'
    const focusFilePath = '/project/chapter.typ'
    const templateFilePath = '/project/template.typ'

    expect(normalizeWorkspaceRecord({
      rootPath: '/project',
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      documentFileNavigationPolicy: {
        focusFilePath,
        visibilityOverrides: {
          [focusFilePath]: 'invisible',
          [templateFilePath]: 'visible',
          '/project/image.svg': 'invisible',
          '/outside.typ': 'invisible',
          '/project/other.typ': 'invalid'
        }
      },
      files: {
        [mainFilePath]: { path: mainFilePath, contents: 'Main' },
        [focusFilePath]: { path: focusFilePath, contents: 'Chapter' },
        [templateFilePath]: { path: templateFilePath, contents: 'Template' }
      },
      resources: {
        '/project/image.svg': { path: '/project/image.svg', kind: 'image' }
      }
    })?.documentFileNavigationPolicy).toEqual({
      focusFilePath,
      visibilityOverrides: { [templateFilePath]: 'visible' }
    })
  })

  test('retains a visible override for the Focus file while rejecting an invisible one', () => {
    const mainFilePath = '/project/main.typ'
    const focusFilePath = '/project/template.typ'
    const files = {
      [mainFilePath]: { path: mainFilePath, contents: 'Main' },
      [focusFilePath]: { path: focusFilePath, contents: 'Template' }
    }
    const normalize = (visibility: 'visible' | 'invisible') => normalizeWorkspaceRecord({
      rootPath: '/project',
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      documentFileNavigationPolicy: {
        focusFilePath,
        visibilityOverrides: { [focusFilePath]: visibility }
      },
      files,
      resources: {}
    })?.documentFileNavigationPolicy

    expect(normalize('visible')).toEqual({
      focusFilePath,
      visibilityOverrides: { [focusFilePath]: 'visible' }
    })
    expect(normalize('invisible')).toEqual({
      focusFilePath,
      visibilityOverrides: {}
    })
  })
})
