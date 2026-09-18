import { z } from 'zod'

const MAX_ARGUMENT_SOURCE_CHARACTERS = 256 * 1024
const MAX_ARGUMENT_NODES = 2_048
const MAX_ARGUMENT_DEPTH = 16
const MAX_OBJECT_ENTRIES = 256
const MAX_ARRAY_ITEMS = 256
const MAX_KEY_CHARACTERS = 512
const MAX_OMISSION_RECORDS = 64

export const MAX_CANONICAL_TOOL_INVOCATION_CHARACTERS = 2 * 1024 * 1024

const omissionSchema = z.object({
  path: z.string().max(1024),
  reason: z.enum(['image-bytes', 'binary-data', 'budget', 'unsupported']),
  omittedCharacters: z.number().int().nonnegative().optional()
})

export const canonicalToolInvocationSchema = z.object({
  name: z.string().min(1).max(256),
  argumentsJson: z.string().max(MAX_CANONICAL_TOOL_INVOCATION_CHARACTERS),
  truncated: z.boolean(),
  omissions: z.array(omissionSchema).max(MAX_OMISSION_RECORDS),
  omittedOmissionRecords: z.number().int().positive().optional()
})

export type CanonicalToolInvocation = z.infer<typeof canonicalToolInvocationSchema>
type CanonicalValue = null | boolean | number | string | CanonicalValue[] |
  { [key: string]: CanonicalValue }
type Omission = CanonicalToolInvocation['omissions'][number]

interface ProjectionState {
  remainingCharacters: number
  remainingNodes: number
  omissions: Omission[]
  omittedOmissionRecords: number
  seen: WeakSet<object>
}

/**
 * Preserve replayable JSON arguments separately from their readable card summary.
 * Binary and image payloads never enter the durable journal.
 */
export function createCanonicalToolInvocation(
  name: string,
  input: unknown
): CanonicalToolInvocation {
  const state: ProjectionState = {
    remainingCharacters: MAX_ARGUMENT_SOURCE_CHARACTERS,
    remainingNodes: MAX_ARGUMENT_NODES,
    omissions: [],
    omittedOmissionRecords: 0,
    seen: new WeakSet()
  }
  const projected = projectValue(input, '$', state, 0)
  let argumentsJson = JSON.stringify(projected ?? null)
  if (argumentsJson.length > MAX_CANONICAL_TOOL_INVOCATION_CHARACTERS) {
    omit(state, '$', 'budget', argumentsJson.length - MAX_CANONICAL_TOOL_INVOCATION_CHARACTERS)
    argumentsJson = JSON.stringify({ omitted: 'Invocation exceeded the canonical log limit.' })
  }
  return canonicalToolInvocationSchema.parse({
    name: name.slice(0, 256) || 'unknown',
    argumentsJson,
    truncated: state.omissions.length > 0 || state.omittedOmissionRecords > 0,
    omissions: state.omissions,
    ...(state.omittedOmissionRecords > 0
      ? { omittedOmissionRecords: state.omittedOmissionRecords }
      : {})
  })
}

function projectValue(
  value: unknown,
  path: string,
  state: ProjectionState,
  depth: number,
  imagePayload = false
): CanonicalValue | undefined {
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value
    omit(state, path, 'unsupported')
    return null
  }
  if (typeof value === 'string') {
    if (imagePayload || isImageDataUrl(value)) {
      omit(state, path, 'image-bytes', value.length)
      return '[omitted image bytes]'
    }
    const retained = Math.min(value.length, state.remainingCharacters)
    state.remainingCharacters -= retained
    if (retained < value.length) {
      omit(state, path, 'budget', value.length - retained)
    }
    return value.slice(0, retained)
  }
  if (typeof value !== 'object') {
    omit(state, path, 'unsupported')
    return null
  }
  if (isBinary(value)) {
    omit(state, path, 'binary-data')
    return '[omitted binary data]'
  }
  if (depth >= MAX_ARGUMENT_DEPTH || state.remainingNodes <= 0 || state.seen.has(value)) {
    omit(state, path, depth >= MAX_ARGUMENT_DEPTH || state.remainingNodes <= 0
      ? 'budget'
      : 'unsupported')
    return null
  }
  state.remainingNodes -= 1
  state.seen.add(value)
  let projected: CanonicalValue
  if (Array.isArray(value)) {
    projected = value.slice(0, MAX_ARRAY_ITEMS).map((item, index) =>
      projectValue(item, `${path}[${index}]`, state, depth + 1) ?? null)
    if (value.length > MAX_ARRAY_ITEMS) {
      omit(state, path, 'budget')
    }
  } else {
    const record = value as Record<string, unknown>
    const typedImage = record.type === 'image' ||
      (typeof record.mimeType === 'string' && record.mimeType.startsWith('image/'))
    const entries = Object.entries(record).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0)
    const output: { [key: string]: CanonicalValue } = {}
    for (const [index, [key, item]] of entries.entries()) {
      if (index >= MAX_OBJECT_ENTRIES || state.remainingCharacters <= 0) {
        omit(state, path, 'budget')
        break
      }
      if (key.length > MAX_KEY_CHARACTERS) {
        omit(state, childPath(path, key), 'budget', key.length - MAX_KEY_CHARACTERS)
        continue
      }
      state.remainingCharacters -= Math.min(key.length, state.remainingCharacters)
      const itemPath = childPath(path, key)
      const child = projectValue(
        item,
        itemPath,
        state,
        depth + 1,
        (typedImage && key === 'data') || isBase64PayloadKey(key)
      )
      if (child !== undefined) output[key] = child
    }
    projected = output
  }
  state.seen.delete(value)
  return projected
}

function omit(
  state: ProjectionState,
  path: string,
  reason: Omission['reason'],
  omittedCharacters?: number
): void {
  if (state.omissions.length >= MAX_OMISSION_RECORDS) {
    state.omittedOmissionRecords += 1
    return
  }
  state.omissions.push({
    path: path.slice(0, 1024),
    reason,
    ...(omittedCharacters === undefined ? {} : { omittedCharacters })
  })
}

function childPath(parent: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/u.test(key)
    ? `${parent}.${key}`
    : `${parent}[${JSON.stringify(key.slice(0, MAX_KEY_CHARACTERS))}]`
}

function isBase64PayloadKey(key: string): boolean {
  return ['base64', 'contentsbase64', 'imagebase64'].includes(key.toLocaleLowerCase())
}

function isImageDataUrl(value: string): boolean {
  return /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/iu.test(value)
}

function isBinary(value: object): boolean {
  return value instanceof ArrayBuffer || ArrayBuffer.isView(value)
}
