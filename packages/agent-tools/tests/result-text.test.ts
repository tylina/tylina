import { expect, test } from 'vitest'

import {
  MAX_TYLINA_TOOL_TEXT_CODE_UNITS,
  renderReadableValue,
  renderToolInvocation,
  renderTylinaToolResult
} from '@tylina/agent-tools/result-text'

test('package discovery exposes exact routes without dumping the protocol envelope', () => {
  const result = {
    available: true,
    source: 'typst-universe',
    sourceUrl: 'https://packages.typst.org/preview/index.json',
    catalogCount: 1_594,
    matchedCount: 1,
    offset: 0,
    limit: 12,
    returnedCount: 1,
    packages: [{
      spec: '@preview/scoryst:0.2.0',
      description: 'Render ABC notation through Verovio.',
      compiler: '0.15.0',
      license: 'MIT',
      universeUrl: 'https://typst.app/universe/package/scoryst',
      repository: 'https://github.com/bernsteining/scoryst',
      homepage: 'https://example.test/scoryst',
      skillPaths: ['typst-music/SKILL.md'],
      recipePath: '_shared/packages/scoryst/README.md',
      demoPath: '_shared/packages/scoryst/demo.typ'
    }]
  }

  const text = renderTylinaToolResult('tylina_list_packages', result)
  expect(text).toContain('@preview/scoryst:0.2.0 — Render ABC notation')
  expect(text).toContain('Universe: https://typst.app/universe/package/scoryst')
  expect(text).toContain('Compiler: 0.15.0')
  expect(text).toContain('License: MIT')
  expect(text).toContain('Homepage: https://example.test/scoryst')
  expect(text).toContain('Recipe: _shared/packages/scoryst/README.md')
  expect(text).toContain('Demo: _shared/packages/scoryst/demo.typ')
  expect(text).not.toContain('"available":true')
  expect(text).not.toContain('"packages"')
})

test('exact package inspection preserves selected documentation and source as readable evidence', () => {
  const result = {
    available: true,
    package: {
      spec: '@preview/example:1.0.0',
      description: 'Example package.',
      universeUrl: 'https://typst.app/universe/package/example',
      repository: 'https://github.com/example/example'
    },
    documentation: {
      path: 'README.md',
      bytes: 20,
      content: '# Usage\nUse `demo()`.',
      truncated: false
    },
    source: {
      path: 'src/lib.typ',
      bytes: 22,
      content: '#let demo() = [Hello]',
      truncated: false
    }
  }

  const text = renderTylinaToolResult('tylina_inspect_package', result)
  expect(text).toContain('Documentation — README.md (20 bytes)\n---\n# Usage')
  expect(text).toContain('Source — src/lib.typ (22 bytes)\n---\n#let demo() = [Hello]')
  expect(text).not.toContain('\\n')
})

test('validation and evaluation are concise while structured values stay legible', () => {
  expect(renderTylinaToolResult('tylina_validate_document', {
    valid: false,
    mainFile: 'main.typ',
    diagnosticCount: 1,
    diagnostics: [{
      severity: 'error',
      message: 'expected expression',
      hints: ['complete the binding'],
      location: { file: 'main.typ', start: { line: 3, column: 8 } }
    }]
  })).toBe([
    'Compilation failed: main.typ.',
    '- main.typ:3:8: expected expression',
    '  Hint: complete the binding'
  ].join('\n'))

  const evaluation = renderTylinaToolResult('tylina_evaluate_document', {
    valid: true,
    mainFile: 'main.typ',
    value: [{ title: 'Introduction', level: 1 }]
  })
  expect(evaluation).toContain('Typst evaluation succeeded against main.typ:')
  expect(evaluation).toContain('Title: Introduction')
  expect(evaluation).not.toContain('[{"title"')
})

test('legacy Skill envelopes render their authored body instead of an unavailable error', () => {
  const text = renderTylinaToolResult('tylina_read_skill_resource', {
    available: true,
    path: 'typst-music/SKILL.md',
    mediaType: 'text/markdown',
    bytes: 18,
    content: '# Music\nUse Scoryst first.'
  })
  expect(text).toBe('# Music\nUse Scoryst first.')
  expect(text).not.toContain('unavailable')
})

test('tool presentation keeps arguments readable and bounds verbose structured values', () => {
  expect(renderToolInvocation('tylina', JSON.stringify({
    command: 'package.list',
    args: { query: '二维码', limit: 12 }
  }))).toBe([
    'Command: package.list',
    'Arguments:',
    'Query: 二维码',
    'Limit: 12'
  ].join('\n'))
  expect(renderToolInvocation('edit', {
    file_path: 'main.typ',
    old_string: 'Old',
    new_string: 'New'
  })).toContain('File path: main.typ')

  const rendered = renderTylinaToolResult('tylina_evaluate_document', {
    valid: true,
    mainFile: 'main.typ',
    value: 'x'.repeat(MAX_TYLINA_TOOL_TEXT_CODE_UNITS * 2)
  })
  expect(rendered.length).toBeLessThanOrEqual(MAX_TYLINA_TOOL_TEXT_CODE_UNITS)
  expect(rendered).toContain('[Readable tool output truncated.')
})

test('tool presentation bounds deep, wide, cyclic, and source-sized values before rendering', () => {
  let deep: unknown = 'leaf'
  for (let index = 0; index < 100; index++) deep = { child: deep }
  const wide = Array.from({ length: 10_000 }, (_, index) => ({ index, text: 'x'.repeat(10_000) }))
  const cyclic: Record<string, unknown> = { label: 'root' }
  cyclic.self = cyclic

  expect(renderReadableValue(deep)).toContain('[nested value omitted]')
  const wideText = renderReadableValue(wide)
  expect(wideText.length).toBeLessThanOrEqual(MAX_TYLINA_TOOL_TEXT_CODE_UNITS)
  expect(wideText).not.toContain('Index: 9999')
  expect(renderReadableValue(cyclic)).toContain('[circular value omitted]')

  const edit = renderToolInvocation('edit', {
    file_path: 'main.typ',
    old_string: 'old'.repeat(20_000),
    new_string: 'new'.repeat(20_000),
    replace_all: false,
    allow_compile_errors: false
  })
  expect(edit).toContain('File path: main.typ')
  expect(edit).toContain('Replacement length: 60000 code unit(s)')
  expect(edit).not.toContain('new'.repeat(1_000))
})

test('inspection shares readable attention across sections and gives an actionable retry', () => {
  const text = renderTylinaToolResult('tylina_inspect_package', {
    available: true,
    package: { spec: '@preview/example:1.0.0' },
    documentation: {
      path: 'README.md', bytes: 80_000, content: 'd'.repeat(80_000), truncated: false
    },
    entrypoint: {
      path: 'lib.typ', bytes: 80_000, content: 'e'.repeat(80_000), truncated: false
    }
  })
  expect(text).toContain('Documentation was shortened')
  expect(text).toContain('Entrypoint — lib.typ')
  expect(text).toContain('Entrypoint was shortened')
  expect(text).not.toContain('full structured data remains available')
})

test('import receipts distinguish applied-but-unsaved work and prevent replay', () => {
  const document = renderTylinaToolResult('tylina_import_document', {
    status: 'written', source: 'paper.pdf', destination: 'paper.md',
    receipt: { sourceFormat: 'pdf', pageCount: 1, textCharacters: 10, resourceCount: 0 },
    warnings: [], warningCount: 0,
    write: { applied: true, saved: false, persistenceError: 'Disk unavailable' }
  })
  expect(document).toContain('saving is incomplete')
  expect(document).toContain('do not repeat the import')
  expect(document).toContain('Disk unavailable')

  const image = renderTylinaToolResult('tylina_import_image', {
    destination: 'assets/photo.png', mimeType: 'image/png', bytes: 12,
    sourcePageUrl: 'https://example.test', attribution: 'Example',
    license: { code: 'cc0' },
    write: { applied: true, saved: false }
  })
  expect(image).toContain('saving is incomplete')
  expect(image).toContain('do not repeat the import')
})

test('large path and page lists summarize omissions instead of flooding model context', () => {
  const paths = Array.from({ length: 150 }, (_, index) => `page-${index + 1}.png`)
  const exported = renderTylinaToolResult('tylina_export_document', {
    format: 'png',
    mainFile: 'main.typ',
    paths
  })
  expect(exported).toContain('Created 150 file(s):')
  expect(exported).toContain('50 additional path(s) omitted')
  expect(exported).not.toContain('page-150.png')

  const summary = renderTylinaToolResult('tylina_render_summary', {
    valid: true,
    mainFile: 'main.typ',
    pageCount: 150,
    pages: paths.map((_, index) => ({ page: index + 1, width: 100, height: 100 }))
  })
  expect(summary).toContain('50 additional page(s) omitted')
})

test('template discovery reports incomplete sources and truncated metadata', () => {
  const rendered = renderTylinaToolResult('tylina_list_templates', {
    available: true,
    catalogCount: 1,
    matchedCount: 1,
    templates: [{
      spec: '@preview/example:1.0.0',
      description: 'Example.',
      categories: [],
      disciplines: [],
      repository: 'https://example.test/repository',
      metadataTruncated: true
    }],
    unavailableSources: ['typst-universe']
  })
  expect(rendered).toContain('metadata truncated')
  expect(rendered).toContain('Unavailable catalog sources: typst-universe.')
})

test('template materialization failures keep actionable conflict paths readable', () => {
  const rendered = renderTylinaToolResult('tylina_materialize_template', {
    available: false,
    spec: '@preview/example:1.0.0',
    error: 'Template conflicts with existing different workspace files.',
    conflicts: ['main.typ', 'assets/logo.svg']
  })

  expect(rendered).toContain(
    'Template materialization @preview/example:1.0.0 unavailable:'
  )
  expect(rendered).toContain('Conflicting files:\n- main.typ\n- assets/logo.svg')
  expect(rendered).not.toContain('"conflicts"')
})

test('relocated template materialization tells the model which entrypoint to select', () => {
  const rendered = renderTylinaToolResult('tylina_materialize_template', {
    available: true,
    template: { spec: '@preview/charged-ieee:0.1.0' },
    destination: 'templates/charged-ieee',
    entrypoint: 'templates/charged-ieee/main.typ',
    relocated: true,
    createdFiles: ['templates/charged-ieee/main.typ'],
    unchangedFiles: [],
    avoidedConflicts: ['main.typ']
  })

  expect(rendered).toContain(
    'Action: author the relocated scaffold in place, then call `document.setMain` with the returned entrypoint templates/charged-ieee/main.typ.'
  )
  expect(rendered).toContain(
    'Keep the existing main file; do not copy or recreate this scaffold there.'
  )
})
