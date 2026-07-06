export function parseSampleCount(value) {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
}

export function createDurationSummary(values) {
  if (values.length === 0) {
    throw new Error('Cannot summarize an empty benchmark sample set')
  }

  const sorted = [...values].sort((left, right) => left - right)
  return {
    count: sorted.length,
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95)
  }
}

export function formatDurationSummary(summary) {
  return [
    `n=${summary.count}`,
    `p50=${formatMs(summary.p50Ms)}`,
    `p95=${formatMs(summary.p95Ms)}`,
    `min=${formatMs(summary.minMs)}`,
    `max=${formatMs(summary.maxMs)}`
  ].join(', ')
}

export function formatMs(value) {
  return `${value.toFixed(1)}ms`
}

function percentile(sortedValues, percentileRank) {
  if (sortedValues.length === 1) {
    return sortedValues[0]
  }

  const rank = (percentileRank / 100) * (sortedValues.length - 1)
  const lowerIndex = Math.floor(rank)
  const upperIndex = Math.ceil(rank)
  if (lowerIndex === upperIndex) {
    return sortedValues[lowerIndex]
  }

  const lower = sortedValues[lowerIndex]
  const upper = sortedValues[upperIndex]
  return lower + (upper - lower) * (rank - lowerIndex)
}
