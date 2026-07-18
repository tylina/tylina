import { describe, expect, test } from 'vitest'

import { collectTypstPathsFromArgv } from '../../../src/main/application/window-lifecycle'

describe('application window lifecycle', () => {
  test('extracts absolute and relative Typst document paths from system argv', () => {
    expect(collectTypstPathsFromArgv([
      '/Applications/Tylina.app',
      'paper.typ',
      '../shared/NOTES.TYP',
      '--inspect=9229',
      'image.svg'
    ], '/workspace/project')).toEqual([
      '/workspace/project/paper.typ',
      '/workspace/shared/NOTES.TYP'
    ])
  })
})
