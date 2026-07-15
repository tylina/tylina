import { isMonacoOverflowWidgetOwnedBy } from '../source-editor/monaco/overflow-widgets'

const SOURCE_LENS_OWNED_SELECTOR = '[data-source-lens-owned="true"]'

export function isSourceLensOwnedFocusTarget(target: EventTarget | null): boolean {
  if (isMonacoOverflowWidgetOwnedBy(target, 'source-lens')) {
    return true
  }
  return target instanceof Element && Boolean(target.closest(SOURCE_LENS_OWNED_SELECTOR))
}
