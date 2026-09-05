import { useLayoutEffect, useRef, type RefObject } from 'react'
import { isInteractiveDocumentControl } from './preview-fallback'

/** React delegates wheel events with a passive listener. The preview must own a
 * cancellable native event so a pinch cannot also zoom its browser or parent. */
export function usePreviewWheel({
  surfaceRef, zoom, slides
}: {
  surfaceRef: RefObject<HTMLElement | null>
  zoom(event: WheelEvent): boolean
  slides(event: WheelEvent): void
}) {
  const handlers = useRef({ zoom, slides })
  handlers.current = { zoom, slides }
  useLayoutEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const wheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return
      if (handlers.current.zoom(event)) return
      if (event.target && isInteractiveDocumentControl(event.target)) return
      handlers.current.slides(event)
    }
    surface.addEventListener('wheel', wheel, { passive: false })
    return () => surface.removeEventListener('wheel', wheel)
  }, [surfaceRef])
}
