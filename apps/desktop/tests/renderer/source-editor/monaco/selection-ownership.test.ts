import { describe, expect, test } from 'vitest'

import {
  shouldReportMonacoSourceSelection
} from '../../../../../../packages/editor/src/source-editor/monaco/selection-ownership'

describe('Monaco source selection ownership', () => {
  test('ignores a cursor restoration in the passive side of Split', () => {
    expect(shouldReportMonacoSourceSelection({
      isActive: false,
      hasTextFocus: false
    })).toBe(false)
  })

  test('reports an active or directly focused source selection', () => {
    expect(shouldReportMonacoSourceSelection({
      isActive: true,
      hasTextFocus: false
    })).toBe(true)
    expect(shouldReportMonacoSourceSelection({
      isActive: false,
      hasTextFocus: true
    })).toBe(true)
  })
})
