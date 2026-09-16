import { describe, expect, test } from 'vitest'

import {
  filterSettingsSearchItems
} from '../../src/settings/model'
import { translate } from '@tylina/editor-host/locale'

describe('settings search model', () => {
  test('matches localized labels, descriptions, and categories', () => {
    const english = filterSettingsSearchItems({
      query: 'agent connection',
      translate: (key) => translate('en', key)
    })
    expect(english.map((item) => item.id)).toEqual(['agent-summary'])

    const chinese = filterSettingsSearchItems({
      query: '外部 修改',
      translate: (key) => translate('zh-CN', key)
    })
    expect(chinese.map((item) => item.id)).toEqual(['external-edits'])

    const integrations = filterSettingsSearchItems({
      query: 'local stdio',
      translate: (key) => translate('en', key)
    })
    expect(integrations.map((item) => item.id)).toEqual(['mcp-servers'])

    const installedSkills = filterSettingsSearchItems({
      query: 'installed skill zip',
      translate: (key) => translate('en', key)
    })
    expect(installedSkills.map((item) => item.id)).toEqual(['managed-skills'])
  })

  test('returns the complete stable index for an empty query', () => {
    const results = filterSettingsSearchItems({
      query: '  ',
      translate: (key) => translate('en', key)
    })
    expect(results[0]?.id).toBe('ui-scale')
    expect(results.at(-1)?.id).toBe('compiler-a11y-extras')
  })
})
