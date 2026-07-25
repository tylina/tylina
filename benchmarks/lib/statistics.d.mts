export interface ValueSummary {
  unit: string
  count: number
  min: number
  max: number
  mean: number
  p50: number
  p95: number
}

export function parseSampleCount(
  value: string | undefined,
  options?: { defaultValue?: number; minimum?: number }
): number

export function createDurationSummary(values: readonly number[]): ValueSummary & {
  unit: 'ms'
}

export function createValueSummary(
  values: readonly number[],
  unit: string
): ValueSummary

export function formatDurationSummary(summary: ValueSummary): string

export function percentile(sortedValues: readonly number[], ratio: number): number

export function roundMetric(value: number): number
