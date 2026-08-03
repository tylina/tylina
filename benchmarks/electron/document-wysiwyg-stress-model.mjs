export const DEFAULT_DOCUMENT_STRESS_SEED = 20260803

const OPERATION_GROUPS = Object.freeze([
  Object.freeze([
    operation('click', 'click', 'Stress click target')
  ]),
  Object.freeze([
    operation('double-click', 'double-click', 'Stress double click target')
  ]),
  Object.freeze([
    operation('arrow-left', 'arrow', 'Stress arrow target', { key: 'ArrowLeft' }),
    operation('arrow-right', 'arrow', 'Stress arrow target', { key: 'ArrowRight' }),
    operation('arrow-up', 'arrow', 'Stress arrow target', { key: 'ArrowUp' }),
    operation('arrow-down', 'arrow', 'Stress arrow target', { key: 'ArrowDown' })
  ]),
  Object.freeze([
    operation('pointer-selection', 'selection', 'Stress selection target')
  ]),
  Object.freeze([
    operation('text-input', 'canonical', 'Stress input target', {
      action: 'input'
    })
  ]),
  Object.freeze([
    operation('backspace', 'canonical', 'Stress backspace target', {
      action: 'backspace'
    })
  ]),
  Object.freeze([
    operation('delete', 'canonical', 'Stress delete target', {
      action: 'delete'
    })
  ]),
  Object.freeze([
    operation('enter', 'canonical', 'Stress enter target', {
      action: 'enter'
    })
  ]),
  Object.freeze([
    operation('clipboard-copy', 'clipboard-copy', 'Stress clipboard copy target'),
    operation('clipboard-paste', 'canonical', 'Stress clipboard paste target', {
      action: 'paste'
    })
  ]),
  Object.freeze([
    operation('ime', 'draft-transaction', 'Stress IME target', {
      action: 'ime'
    })
  ]),
  Object.freeze([
    operation('lens', 'draft-transaction', 'Stress Lens target', {
      action: 'lens'
    })
  ]),
  Object.freeze([
    operation('preamble', 'draft-transaction', 'Document WYSIWYG stress', {
      action: 'preamble'
    })
  ])
])

export function createDocumentStressTrace(
  seed = DEFAULT_DOCUMENT_STRESS_SEED,
  { prefixLength } = {}
) {
  const normalizedSeed = normalizeDocumentStressSeed(seed)
  const groups = OPERATION_GROUPS.map((group) => [...group])
  const random = createSeededRandom(normalizedSeed)
  for (let index = groups.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1))
    ;[groups[index], groups[target]] = [groups[target], groups[index]]
  }
  const trace = groups.flat().map((entry, index) => ({
    ...entry,
    index
  }))
  const normalizedPrefixLength = normalizeDocumentStressPrefixLength(
    prefixLength,
    trace.length
  )
  return normalizedPrefixLength === null
    ? trace
    : trace.slice(0, normalizedPrefixLength)
}

export function normalizeDocumentStressSeed(value) {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_DOCUMENT_STRESS_SEED
  }
  const parsed = typeof value === 'number'
    ? value
    : Number.parseInt(String(value), 0)
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 0xffff_ffff) {
    throw new Error('Document stress seed must be an unsigned 32-bit integer')
  }
  return parsed >>> 0
}

export function normalizeDocumentStressPrefixLength(value, traceLength) {
  if (value === undefined || value === null || value === '') return null
  const parsed = typeof value === 'number'
    ? value
    : Number.parseInt(String(value), 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > traceLength) {
    throw new Error(
      `Document stress prefix must be between 1 and ${traceLength}`
    )
  }
  return parsed
}

export function createDocumentStressFailure({
  seed,
  mode,
  trace,
  stepIndex,
  error,
  source,
  state,
  electronOutput
}) {
  const step = trace[stepIndex]
  if (!step) throw new Error(`Missing failing stress step ${stepIndex}`)
  const prefix = trace.slice(0, stepIndex + 1).map(compactOperation)
  return {
    schemaVersion: 1,
    seed: normalizeDocumentStressSeed(seed),
    mode,
    firstFailure: {
      stepIndex,
      operation: compactOperation(step),
      message: error instanceof Error ? error.message : String(error)
    },
    shortestFailingPrefix: prefix,
    replay: {
      seed: normalizeDocumentStressSeed(seed),
      prefixLength: prefix.length,
      mode
    },
    source,
    state: state ?? null,
    electronOutput: electronOutput ?? ''
  }
}

function operation(id, kind, marker, extra = {}) {
  return Object.freeze({ id, kind, marker, ...extra })
}

function compactOperation({ index, id, kind, key, action }) {
  return {
    index,
    id,
    kind,
    ...(key ? { key } : {}),
    ...(action ? { action } : {})
  }
}

function createSeededRandom(seed) {
  let state = seed || 0x6d2b79f5
  return () => {
    state |= 0
    state = state + 0x6d2b79f5 | 0
    let value = Math.imul(state ^ state >>> 15, 1 | state)
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value
    return ((value ^ value >>> 14) >>> 0) / 4_294_967_296
  }
}
