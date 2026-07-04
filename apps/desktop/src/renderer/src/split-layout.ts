export const SPLIT_SOURCE_RATIO_STORAGE_KEY = 'tylina.split.sourceRatio'
export const DEFAULT_SPLIT_SOURCE_RATIO = 0.42

const MIN_SPLIT_SOURCE_WIDTH_PX = 280
const MIN_SPLIT_DOCUMENT_WIDTH_PX = 360
const MIN_SPLIT_SOURCE_RATIO = 0.2
const MAX_SPLIT_SOURCE_RATIO = 0.8

export function createSplitSourceRatioFromPointer({
  clientX,
  containerLeft,
  containerWidth
}: {
  clientX: number
  containerLeft: number
  containerWidth: number
}): number {
  return clampSplitSourceRatio((clientX - containerLeft) / containerWidth, containerWidth)
}

export function clampSplitSourceRatio(ratio: number, containerWidth: number): number {
  if (!Number.isFinite(ratio) || !Number.isFinite(containerWidth) || containerWidth <= 0) {
    return DEFAULT_SPLIT_SOURCE_RATIO
  }

  const minimumRatio = Math.min(
    0.5,
    Math.max(MIN_SPLIT_SOURCE_RATIO, MIN_SPLIT_SOURCE_WIDTH_PX / containerWidth)
  )
  const maximumRatio = Math.max(
    0.5,
    Math.min(MAX_SPLIT_SOURCE_RATIO, 1 - MIN_SPLIT_DOCUMENT_WIDTH_PX / containerWidth)
  )

  return Math.min(maximumRatio, Math.max(minimumRatio, ratio))
}

export function parseStoredSplitSourceRatio(
  storedRatio: string | null,
  containerWidth: number
): number {
  if (!storedRatio) {
    return DEFAULT_SPLIT_SOURCE_RATIO
  }

  const ratio = Number.parseFloat(storedRatio)
  if (!Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_SOURCE_RATIO
  }

  return clampSplitSourceRatio(ratio, containerWidth)
}

export function serializeSplitSourceRatio(ratio: number): string {
  if (!Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_SOURCE_RATIO.toFixed(4)
  }

  return Math.min(MAX_SPLIT_SOURCE_RATIO, Math.max(MIN_SPLIT_SOURCE_RATIO, ratio)).toFixed(4)
}
