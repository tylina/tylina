const MIN_AGENT_DOCK_WIDTH = 220
const PREFERRED_MIN_AGENT_DOCK_WIDTH = 300
const MAX_AGENT_DOCK_WIDTH = 440
const MIN_PRIMARY_WIDTH = 300

export function createDefaultAgentDockWidth(viewportWidth: number): number {
  return Math.min(
    MAX_AGENT_DOCK_WIDTH,
    Math.max(320, Math.round(viewportWidth * 0.28))
  )
}

export function clampAgentDockWidth(
  desiredWidth: number,
  layoutWidth: number,
  occupiedRightWidth: number
): number {
  const availableWidth = Math.max(0, layoutWidth - occupiedRightWidth)
  const maximum = Math.max(
    MIN_AGENT_DOCK_WIDTH,
    Math.min(MAX_AGENT_DOCK_WIDTH, availableWidth - MIN_PRIMARY_WIDTH)
  )
  const minimum = Math.min(PREFERRED_MIN_AGENT_DOCK_WIDTH, maximum)
  return Math.round(Math.min(maximum, Math.max(minimum, desiredWidth)))
}
