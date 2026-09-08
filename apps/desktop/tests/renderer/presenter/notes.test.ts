import { expect, test } from 'vitest'
import { readPresenterNotesResponse } from '../../../../../packages/editor/src/presenter/notes'

const response = (value: unknown) => ({ data: Buffer.from(JSON.stringify(value)).toString('base64') })

test('only an empty query array represents absent notes', () => {
  expect([...readPresenterNotesResponse(response([]))]).toEqual([])
  expect([...readPresenterNotesResponse(response([{ value: { pages: [{ idx: 0, note: '你好 😀' }] } }]))]).toEqual([[0, '你好 😀']])
  expect([...readPresenterNotesResponse(response([{ value: { pages: [] } }]))]).toEqual([])
})

test.each([{}, { data: '' }, { data: null }, { data: 'not base64!' },
  { data: Buffer.from('{not JSON').toString('base64') }, { data: Buffer.from([0xff]).toString('base64') },
  response({ pages: [] }), response(null), response([null]), response([{ value: null }]),
  response([{ pages: [] }]), response([{ value: { pages: [] } }, { value: { pages: [] } }]),
  { items: [{ page: 0, data: 'W10=' }], totalPages: 1 }
])('rejects invalid or ambiguous notes responses instead of silently losing them: %j', (value) => {
  expect(() => readPresenterNotesResponse(value)).toThrow()
})
