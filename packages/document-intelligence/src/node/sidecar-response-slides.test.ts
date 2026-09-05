import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createSidecarRequest } from '../protocol/sidecar-request'
import { expectSlideConstructors, expectSlideDeckInspection } from '../protocol/sidecar-response'

describe('slide constructor sidecar contract', () => {
  test('retains the provider-backed section role in the slide outline', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '= Section\n' }
    })

    expect(expectSlideDeckInspection(workspace, {
      slideDeckInspection: {
        kind: 'touying',
        pages: [{ pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0 }],
        logicalSlides: [{
          logicalSlideIndex: 0,
          firstPageIndex: 0,
          lastPageIndex: 0,
          subslideCount: 1,
          canAddSubslide: false,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: false,
          canMoveLater: false,
          outlineKind: 'section'
        }],
        insertions: ['section', 'subsection', 'dividedSlide', 'slide'],
        supportsSpeakerNotes: true
      }
    }).logicalSlides[0]?.outlineKind).toBe('section')
  })

  test('converts the provider-backed slide entry caret to renderer offsets', () => {
    const mainFilePath = '/workspace/main.typ'
    const source = '= 中文\n\n#empty-slide[]'
    const caret = source.indexOf(']')
    const byteCaret = Buffer.byteLength(source.slice(0, caret), 'utf8')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })

    const inspection = expectSlideDeckInspection(workspace, {
      slideDeckInspection: {
        kind: 'touying',
        pages: [{ pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0 }],
        logicalSlides: [{
          logicalSlideIndex: 0,
          firstPageIndex: 0,
          lastPageIndex: 0,
          subslideCount: 1,
          canAddSubslide: false,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: false,
          canMoveLater: false,
          outlineKind: 'slide',
          entryCaret: {
            filePath: mainFilePath,
            start: { path: mainFilePath, line: 2, column: 13, offset: byteCaret },
            end: { path: mainFilePath, line: 2, column: 13, offset: byteCaret }
          }
        }],
        insertions: ['slide'],
        supportsSpeakerNotes: true
      }
    })

    expect(inspection.logicalSlides[0]?.entryCaret).toMatchObject({
      filePath: mainFilePath,
      start: { offset: caret, line: 2, column: 13 },
      end: { offset: caret, line: 2, column: 13 }
    })
  })

  test('requires explicit compiled subslide semantics and edit capability', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '= Slide\n' }
    })
    const response = {
      slideDeckInspection: {
        kind: 'touying',
        pages: [{ pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0 }],
        logicalSlides: [{
          logicalSlideIndex: 0,
          firstPageIndex: 0,
          lastPageIndex: 0,
          subslideCount: 3,
          canAddSubslide: true,
          canDuplicate: true,
          canDelete: true,
          canMoveEarlier: false,
          canMoveLater: true,
          outlineKind: 'slide'
        }],
        insertions: ['subsection'],
        supportsSpeakerNotes: true
      }
    }

    expect(expectSlideDeckInspection(workspace, response).logicalSlides[0]).toMatchObject({
      subslideCount: 3,
      canAddSubslide: true,
      canMoveLater: true
    })
  })

  test('converts constructor-local UTF-8 offsets into renderer UTF-16 offsets', () => {
    const source = '#幻灯片[Write here]'
    const start = source.indexOf('Write here')
    const end = start + 'Write here'.length
    expect(expectSlideConstructors({
      slideConstructors: [{
        label: '幻灯片',
        source,
        selectionStartOffset: Buffer.byteLength(source.slice(0, start), 'utf8'),
        selectionEndOffset: Buffer.byteLength(source.slice(0, end), 'utf8')
      }]
    })).toEqual([{
      label: '幻灯片',
      source,
      selectionStartOffset: start,
      selectionEndOffset: end
    }])
  })

  test('keeps a collapsed caret inside a compiled zero-argument constructor', () => {
    const source = '#title-slide()'
    const caret = source.indexOf(')')

    expect(expectSlideConstructors({
      slideConstructors: [{
        label: 'title-slide',
        source,
        selectionStartOffset: caret,
        selectionEndOffset: caret
      }]
    })).toEqual([{
      label: 'title-slide',
      source,
      selectionStartOffset: caret,
      selectionEndOffset: caret
    }])
  })

  test('converts constructor-local UTF-16 offsets back to UTF-8 for insertion', () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '= Slides\n' }
    })
    const source = '#幻灯片[Write here]'
    const selectionStartOffset = source.indexOf('Write here')
    const selectionEndOffset = selectionStartOffset + 'Write here'.length
    const request = createSidecarRequest(workspace, {
      kind: 'prepareSlideEdit',
      filePath: mainFilePath,
      action: {
        kind: 'insertConstructor',
        constructor: {
          label: '幻灯片',
          source,
          selectionStartOffset,
          selectionEndOffset
        },
        afterLogicalSlideIndex: 0
      }
    })

    expect(request.query).toMatchObject({
      action: {
        constructor: {
          selectionStartOffset: Buffer.byteLength(
            source.slice(0, selectionStartOffset),
            'utf8'
          ),
          selectionEndOffset: Buffer.byteLength(
            source.slice(0, selectionEndOffset),
            'utf8'
          )
        }
      }
    })
  })
})
