import { describe, expect, test } from 'vitest'

import {
  createMonacoSourceEditorUriKey,
  createSourceEditorFileUri,
  isSameMonacoSourceEditorUri
} from '../../../../../packages/editor/src/source-editor/uri'

describe('source editor URI helpers', () => {
  test('matches Monaco normalized untitled URIs with source editor document URIs', () => {
    expect(createMonacoSourceEditorUriKey('untitled:///main.typ')).toBe(
      'untitled:/main.typ'
    )
    expect(createMonacoSourceEditorUriKey('untitled:/main.typ')).toBe(
      'untitled:/main.typ'
    )
    expect(createMonacoSourceEditorUriKey('untitled:main.typ')).toBe(
      'untitled:/main.typ'
    )
    expect(createMonacoSourceEditorUriKey('untitled:drafts/20260713/main.typ')).toBe(
      'untitled:/drafts/20260713/main.typ'
    )
  })

  test('keeps file URIs stable for Monaco source editor model identity checks', () => {
    expect(createMonacoSourceEditorUriKey('file:///Users/example/workspace/main.typ')).toBe(
      'file:///Users/example/workspace/main.typ'
    )
  })

  test('creates valid file URIs from Windows drive and UNC paths', () => {
    expect(createSourceEditorFileUri('C:\\Users\\Orange X\\main.typ')).toBe(
      'file:///c%3A/Users/Orange%20X/main.typ'
    )
    expect(createSourceEditorFileUri('\\\\server\\share\\main.typ')).toBe(
      'file://server/share/main.typ'
    )
  })

  test('delegates Unicode and reserved path encoding to the shared URI implementation', () => {
    expect(createSourceEditorFileUri('D:\\文档 工作区\\100% #1.typ')).toBe(
      'file:///d%3A/%E6%96%87%E6%A1%A3%20%E5%B7%A5%E4%BD%9C%E5%8C%BA/100%25%20%231.typ'
    )
  })

  test('matches Monaco-normalized Windows drive URIs with standard file URIs', () => {
    expect(
      isSameMonacoSourceEditorUri(
        'file:///c%3A/Projects/OrangeX4-Resume/resume.typ',
        'file:///C:/Projects/OrangeX4-Resume/resume.typ'
      )
    ).toBe(true)
  })

  test.each([
    {
      name: 'percent-escape casing',
      left: 'file:///C:/Projects/%E6%96%87%E6%A1%A3/main.typ',
      right: 'file:///c%3a/Projects/%e6%96%87%e6%a1%a3/main.typ'
    },
    {
      name: 'URI scheme casing',
      left: 'FILE:///C:/Projects/main.typ',
      right: 'file:///c%3A/Projects/main.typ'
    },
    {
      name: 'UNC host casing',
      left: 'file://BUILD-SERVER/team/main.typ',
      right: 'file://build-server/team/main.typ'
    }
  ])('normalizes equivalent $name at URI identity boundaries', ({ left, right }) => {
    expect(isSameMonacoSourceEditorUri(left, right)).toBe(true)
  })

  test('does not make POSIX paths or Windows path segments case-insensitive', () => {
    expect(
      isSameMonacoSourceEditorUri(
        'file:///home/example/Documents/main.typ',
        'file:///home/example/documents/main.typ'
      )
    ).toBe(false)
    expect(
      isSameMonacoSourceEditorUri(
        'file:///C:/Projects/Resume/main.typ',
        'file:///c%3A/Projects/resume/main.typ'
      )
    ).toBe(false)
  })
})
