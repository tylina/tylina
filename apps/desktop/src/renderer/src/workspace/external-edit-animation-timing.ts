const EXTERNAL_EDIT_MINIMUM_DURATION_MS = 1_000
const EXTERNAL_EDIT_MAXIMUM_DURATION_MS = 3_000
const EXTERNAL_EDIT_FULL_DURATION_SOURCE_UNITS = 1_200

export interface ExternalEditAnimationTiming {
  durationMs: number
  targetFrameMs: number
}

export function createExternalEditAnimationTiming({
  changedSourceUnits,
  frameCount
}: {
  changedSourceUnits: number
  frameCount: number
}): ExternalEditAnimationTiming {
  const normalizedSourceUnits = Number.isFinite(changedSourceUnits)
    ? Math.max(0, changedSourceUnits)
    : 0
  const progress = Math.min(
    1,
    normalizedSourceUnits / EXTERNAL_EDIT_FULL_DURATION_SOURCE_UNITS
  )
  const durationMs = Math.round(
    EXTERNAL_EDIT_MINIMUM_DURATION_MS +
      progress *
        (EXTERNAL_EDIT_MAXIMUM_DURATION_MS - EXTERNAL_EDIT_MINIMUM_DURATION_MS)
  )

  return {
    durationMs,
    targetFrameMs: durationMs / Math.max(1, Math.floor(frameCount))
  }
}
