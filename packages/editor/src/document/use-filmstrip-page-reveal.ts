import { useLayoutEffect, type RefObject } from 'react'

import type { SlidesModeController, SlidesModePage } from './slides-mode'

export function useFilmstripPageReveal({
  documentSurfaceRef,
  navigation
}: {
  documentSurfaceRef: RefObject<HTMLElement | null>
  navigation: SlidesModeController<SlidesModePage>
}): void {
  const request = navigation.pageRevealRequest
  useLayoutEffect(() => {
    if (navigation.enabled || !request) return
    const page = documentSurfaceRef.current?.querySelector<HTMLElement>(
      `.typstPage[data-page-index="${request.pageIndex}"]`
    )
    page?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [documentSurfaceRef, navigation.enabled, request?.key, request?.pageIndex])
}
