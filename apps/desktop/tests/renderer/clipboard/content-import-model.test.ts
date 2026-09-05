import { describe, expect, test } from 'vitest'

import {
  createContentImportCandidates,
  resolveDetectedContentFormat,
  resolvePreferredContentFormat
} from '../../../../../packages/editor/src/clipboard/content-import-model'

describe('content import model', () => {
  const plan = {
    detectedFormat: 'markdown' as const,
    plainSource: 'plain',
    markdownSource: '= Heading',
    typstSource: '# Heading',
    importedMath: { inline: false, display: false }
  }

  test('keeps a TeX MIME detection visible while using the available plain fallback', () => {
    const candidates = createContentImportCandidates({ plan })
    const input = {
      plan,
      candidates,
      formatHint: 'tex' as const,
      codeEditor: false,
      preferHtml: false
    }
    expect(resolveDetectedContentFormat(input)).toBe('tex')
    expect(resolvePreferredContentFormat(input)).toBe('plain')
  })

  test('lets semantic HTML win over plain text but never over editor metadata', () => {
    const candidates = createContentImportCandidates({ plan, htmlSource: '= Rich' })
    expect(resolvePreferredContentFormat({
      plan,
      candidates,
      codeEditor: false,
      preferHtml: true
    })).toBe('html')
    expect(resolvePreferredContentFormat({
      plan,
      candidates,
      codeEditor: true,
      codeEditorLanguage: 'typescript',
      preferHtml: true
    })).toBe('plain')
  })

  test('uses the provider-converted TeX candidate instead of raw LaTeX', () => {
    const texPlan = { ...plan, texSource: '= Converted' }
    const candidates = createContentImportCandidates({ plan: texPlan })

    expect(candidates.tex).toBe('= Converted')
    expect(resolvePreferredContentFormat({
      plan: texPlan,
      candidates,
      formatHint: 'tex',
      codeEditor: false,
      preferHtml: false
    })).toBe('tex')
  })

  test('falls back to the first validated candidate when plain is unavailable', () => {
    const candidates = {
      plain: null,
      markdown: '= Safe',
      typst: null,
      html: null,
      tex: null
    }

    expect(resolvePreferredContentFormat({
      plan,
      candidates,
      formatHint: 'typst',
      codeEditor: false,
      preferHtml: false
    })).toBe('markdown')
  })
})
