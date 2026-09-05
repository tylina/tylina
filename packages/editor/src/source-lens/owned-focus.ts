import { isMonacoOverflowWidgetOwnedBy } from '../source-editor/monaco/overflow-widgets'

const SOURCE_LENS_OWNED_SELECTOR = '[data-source-lens-owned="true"]'
let ownedPointerInteraction = 0

export function markSourceLensOwnedPointerInteraction(): void {
  ownedPointerInteraction += 1
  const interaction = ownedPointerInteraction
  window.setTimeout(() => {
    if (ownedPointerInteraction === interaction) {
      ownedPointerInteraction = 0
    }
  }, 0)
}

export function isSourceLensOwnedFocusTarget(target: EventTarget | null): boolean {
  if (ownedPointerInteraction > 0) {
    return true
  }
  if (isMonacoOverflowWidgetOwnedBy(target, 'source-lens')) {
    return true
  }
  return target instanceof Element && Boolean(target.closest(SOURCE_LENS_OWNED_SELECTOR))
}
