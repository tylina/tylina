import assert from 'node:assert/strict'
import test from 'node:test'

import {
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from './catalog.mjs'

test('catalog fixtures have one explicit edit marker and stable metadata', () => {
  const fixtures = readBenchmarkCatalog().map(loadBenchmarkFixture)
  assert.deepEqual(
    fixtures.map((fixture) => fixture.id),
    [
      'small',
      'inline-markup',
      'multipage',
      'paper',
      'paper-generated',
      'touying',
      'lilaq',
      'generated-semantics',
      'custom-table-wrapper',
      'jacow-table',
      'fletcher'
    ]
  )
  for (const fixture of fixtures) {
    assert.ok(fixture.sourceBytes > 0)
    assert.match(fixture.sourceSha256, /^[a-f0-9]{64}$/u)
    assert.equal(
      fixture.source.indexOf(fixture.editMarker),
      fixture.editOffset
    )
    if (fixture.selectionStressMarker) {
      assert.equal(
        fixture.source.indexOf(fixture.selectionStressMarker),
        fixture.selectionStressOffset
      )
    }
  }
  assert.equal(
    fixtures.find((fixture) => fixture.id === 'inline-markup')
      ?.expectedCompileInputVariant,
    'inline-markup-source'
  )
  const generated = fixtures.find((fixture) => fixture.id === 'generated-semantics')
  assert.equal(
    generated?.source.indexOf(generated.semanticHitStartMarker),
    generated?.semanticHitStartOffset
  )
  assert.equal(
    generated?.source.indexOf(generated.semanticHitEndMarker),
    generated?.semanticHitEndOffset
  )
  assert.equal(
    generated?.source.indexOf(generated.standaloneCopyMarker),
    generated?.standaloneCopyOffset
  )
  assert.deepEqual(
    generated?.semanticInteractionTargets.map((target) => ({
      id: target.id,
      startOffset: target.startOffset,
      endOffset: target.endOffset,
      repeatCount: target.repeatCount,
      memoryCheckpoint: target.memoryCheckpoint
    })),
    [
      {
        id: 'generated-content-warm',
        startOffset: generated?.source.indexOf('#mitex('),
        endOffset: generated?.source.indexOf('\n\n  #v(0.25em)'),
        repeatCount: 5,
        memoryCheckpoint: 'afterGeneratedLensWarmCycles'
      },
      {
        id: 'generated-content-steady',
        startOffset: generated?.source.indexOf('#mitex('),
        endOffset: generated?.source.indexOf('\n\n  #v(0.25em)'),
        repeatCount: 5,
        memoryCheckpoint: 'afterGeneratedLensSteadyCycles'
      },
      {
        id: 'generated-content-long-run',
        startOffset: generated?.source.indexOf('#mitex('),
        endOffset: generated?.source.indexOf('\n\n  #v(0.25em)'),
        repeatCount: 10,
        memoryCheckpoint: 'afterGeneratedLensLongRun'
      },
      {
        id: 'theorem-frame',
        startOffset: generated?.source.indexOf('#theorem('),
        endOffset: generated?.source.indexOf('\n\n#diagram('),
        repeatCount: undefined,
        memoryCheckpoint: undefined
      },
      {
        id: 'diagram-surface',
        startOffset: generated?.source.indexOf('#diagram('),
        endOffset: generated?.source.indexOf('\n\n```mermaid'),
        repeatCount: undefined,
        memoryCheckpoint: undefined
      },
      {
        id: 'show-transformed-raw',
        startOffset: generated?.source.indexOf('```mermaid'),
        endOffset: generated?.source.indexOf('\n\n#rect('),
        repeatCount: undefined,
        memoryCheckpoint: undefined
      }
    ]
  )
  assert.deepEqual(
    generated?.documentCopyTargets.map((target) => ({
      id: target.id,
      startOffset: target.startOffset,
      endOffset: target.endOffset
    })),
    [
      {
        id: 'cross-table-cells',
        startOffset: generated?.source.indexOf('copy-test'),
        endOffset: generated?.source.indexOf('copy-text') + 'copy-text'.length
      },
      {
        id: 'heading-partial-quote',
        startOffset: generated?.source.indexOf('Copy heading'),
        endOffset: generated?.source.indexOf('Copy quote comp') +
          'Copy quote comp'.length
      }
    ]
  )
  assert.equal(generated?.customTableCellMarker, '75%')
  assert.equal(generated?.customTableCellReplacement, '80%')
  assert.equal(
    generated?.customTableExpandedColumnsMarker,
    'columns: (2fr, 1fr, 1fr, auto, 1.5fr)'
  )
  assert.equal(generated?.customTablePreservedMarkers.length, 5)
  assert.equal(
    generated?.source.indexOf(generated.customTableCellMarker),
    generated?.source.lastIndexOf(generated.customTableCellMarker)
  )
  const customWrapper = fixtures.find((fixture) =>
    fixture.id === 'custom-table-wrapper'
  )
  assert.equal(customWrapper?.customTableCellMarker, '75%')
  assert.equal(customWrapper?.customTableCellReplacement, '80%')
  assert.equal(
    customWrapper?.customTableExpandedColumnsMarker,
    'columns: (2fr, 1fr, 1fr, auto, 1.5fr)'
  )
  assert.ok(customWrapper?.customTablePreservedMarkers.includes(
    'project-table('
  ))
})

test('external fixtures require an explicit marker', () => {
  assert.throws(
    () => readBenchmarkCatalog({ externalFixturePath: '/tmp/main.typ' }),
    /explicit edit marker/
  )
})

test('external fixtures can define a generated semantic interaction range', () => {
  const [fixture] = readBenchmarkCatalog({
    externalFixturePath: '/tmp/main.typ',
    externalEditMarker: 'editable',
    externalSemanticHitStartMarker: '#mitex(',
    externalSemanticHitEndMarker: '\n\nAfter'
  })

  assert.equal(fixture?.semanticHitStartMarker, '#mitex(')
  assert.equal(fixture?.semanticHitEndMarker, '\n\nAfter')
})

test('external semantic ranges require both markers', () => {
  assert.throws(
    () => readBenchmarkCatalog({
      externalFixturePath: '/tmp/main.typ',
      externalEditMarker: 'editable',
      externalSemanticHitStartMarker: '#mitex('
    }),
    /both range markers/
  )
})
