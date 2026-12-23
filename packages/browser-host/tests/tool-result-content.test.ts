import { expect, test } from 'vitest'

import {
  renderAgentToolContent,
  updateRenderedAgentToolImageDelivery
} from '@tylina/agent-harness/tool-result-content'

const renderedPage = [{ type: 'text' as const, text: 'Rendered page 1.' }, {
  type: 'image' as const,
  mimeType: 'image/png',
  data: 'private-image-bytes'
}]

test('does not claim image delivery before the provider confirms it', () => {
  const pending = renderAgentToolContent(renderedPage, 'pending')

  expect(pending).toContain('Rendered page 1.')
  expect(pending).toContain('Image delivery: not yet confirmed for 1 image')
  expect(pending).not.toContain('private-image-bytes')

  const included = updateRenderedAgentToolImageDelivery(pending, 'included')
  expect(included).toContain(
    'Image delivery: included 1 image in the immediate model request'
  )
  expect(included).not.toContain('not yet confirmed')
})

test('does not rewrite arbitrary tool output that mentions images', () => {
  expect(updateRenderedAgentToolImageDelivery(
    'The document contains 3 images.',
    'included'
  )).toBe('The document contains 3 images.')
})

test('keeps empty and oversized results readable and bounded', () => {
  const empty = renderAgentToolContent([], 'withheld')
  expect(empty).toBe('Tylina tool returned no readable content.')

  const oversized = renderAgentToolContent([{
    type: 'text', text: 'x'.repeat(300 * 1024)
  }], 'withheld')
  expect(oversized.length).toBeLessThanOrEqual(256 * 1024)
  expect(oversized).toContain('[Readable tool output truncated at the model result limit.]')

  const oversizedWithImage = renderAgentToolContent([{
    type: 'text', text: 'x'.repeat(300 * 1024)
  }, {
    type: 'image', mimeType: 'image/png', data: 'bytes'
  }], 'pending')
  expect(oversizedWithImage.length).toBeLessThanOrEqual(256 * 1024)
  expect(oversizedWithImage).toContain('Image delivery: not yet confirmed for 1 image')
  expect(oversizedWithImage).toContain('[Readable tool output truncated at the model result limit.]')
})
