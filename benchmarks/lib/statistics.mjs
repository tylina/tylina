export function parseSampleCount(value, {
  defaultValue = 8,
  minimum = 5
} = {}) {
  const parsed = value === undefined ? defaultValue : Number(value)
  if (!Number.isInteger(parsed) || parsed < minimum) {
    throw new Error(`Benchmark sample count must be an integer of at least ${minimum}`)
  }
  return parsed
}

export function createDurationSummary(values) {
  return createValueSummary(values, 'ms')
}

export function createValueSummary(values, unit) {
  if (values.length === 0) {
    throw new Error('Cannot summarize an empty benchmark sample set')
  }
  if (values.some((value) => !Number.isFinite(value))) {
    throw new Error('Benchmark samples must contain only finite numbers')
  }

  const sorted = [...values].sort((left, right) => left - right)
  const total = sorted.reduce((sum, value) => sum + value, 0)
  return {
    unit,
    count: sorted.length,
    min: roundMetric(sorted[0]),
    max: roundMetric(sorted.at(-1)),
    mean: roundMetric(total / sorted.length),
    p50: roundMetric(percentile(sorted, 0.5)),
    p95: roundMetric(percentile(sorted, 0.95))
  }
}

export function formatDurationSummary(summary) {
  return [
    `n=${summary.count}`,
    `p50=${formatMilliseconds(summary.p50)}`,
    `p95=${formatMilliseconds(summary.p95)}`,
    `min=${formatMilliseconds(summary.min)}`,
    `max=${formatMilliseconds(summary.max)}`
  ].join(', ')
}

export function percentile(sortedValues, ratio) {
  if (sortedValues.length === 0) {
    throw new Error('Cannot calculate a percentile for an empty sample set')
  }
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
    throw new Error('Percentile ratio must be between zero and one')
  }

  const rank = ratio * (sortedValues.length - 1)
  const lowerIndex = Math.floor(rank)
  const upperIndex = Math.ceil(rank)
  const lower = sortedValues[lowerIndex]
  const upper = sortedValues[upperIndex]
  return lower + (upper - lower) * (rank - lowerIndex)
}

export function roundMetric(value) {
  return Number(value.toFixed(3))
}

function formatMilliseconds(value) {
  return `${value.toFixed(1)}ms`
}
