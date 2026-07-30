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
})

test('external fixtures require an explicit marker', () => {
  assert.throws(
    () => readBenchmarkCatalog({ externalFixturePath: '/tmp/main.typ' }),
    /explicit edit marker/
  )
})
