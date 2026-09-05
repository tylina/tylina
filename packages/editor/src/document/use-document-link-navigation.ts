import { useRef, type PointerEvent, type RefObject } from 'react'
import type { DocumentLinkTarget } from '@tylina/document-intelligence'

import {
  createDocumentPointerPagePoint,
  type DocumentPointerPagePoint
} from './use-document-context-pointer'
import { DOCUMENT_DRAG_CLICK_TOLERANCE_PX } from './pointer-interaction'
import type { SlidesModeController, SlidesModePage } from './slides-mode'

interface ModifiedLinkPointer {
  pointerId: number
  clientPoint: { x: number; y: number }
}

export function useDocumentLinkNavigation<T extends SlidesModePage>({
  documentSurfaceRef,
  pages,
  slidesModeController,
  onPageFollowLink
}: {
  documentSurfaceRef: RefObject<HTMLElement | null>
  pages: readonly T[]
  slidesModeController: SlidesModeController<T>
  onPageFollowLink?: (hit: DocumentPointerPagePoint) => Promise<DocumentLinkTarget | null>
}) {
  const pointerRef = useRef<ModifiedLinkPointer | null>(null)

  return {
    begin(event: PointerEvent<HTMLElement>): boolean {
      if (event.button !== 0 || (!event.metaKey && !event.ctrlKey) || !onPageFollowLink) {
        return false
      }
      pointerRef.current = {
        pointerId: event.pointerId,
        clientPoint: { x: event.clientX, y: event.clientY }
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
      return true
    },
    owns(pointerId: number): boolean {
      return pointerRef.current?.pointerId === pointerId
    },
    end(
      event: PointerEvent<HTMLElement>,
      pageIndex: number,
      pageSize: { width: number; height: number }
    ): boolean {
      const pointer = pointerRef.current
      if (!pointer || pointer.pointerId !== event.pointerId) return false
      pointerRef.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
      event.preventDefault()
      const distance = Math.hypot(
        event.clientX - pointer.clientPoint.x,
        event.clientY - pointer.clientPoint.y
      )
      if (event.button !== 0 || distance > DOCUMENT_DRAG_CLICK_TOLERANCE_PX) return true

      const hit = createDocumentPointerPagePoint(event, pageIndex, pageSize)
      const followPageLink = onPageFollowLink
      if (!followPageLink) return true
      void followPageLink(hit)
        .then((target) => {
          if (target) followDocumentLinkTarget({
            target,
            documentSurface: documentSurfaceRef.current,
            pages,
            slidesModeController
          })
        })
        .catch(() => undefined)
      return true
    },
    cancel(pointerId: number): void {
      if (pointerRef.current?.pointerId === pointerId) pointerRef.current = null
    }
  }
}

export function followDocumentLinkTarget<T extends SlidesModePage>({
  target,
  documentSurface,
  pages,
  slidesModeController
}: {
  target: DocumentLinkTarget
  documentSurface: HTMLElement | null
  pages: readonly T[]
  slidesModeController: SlidesModeController<T>
}): void {
  if (target.kind === 'url') {
    openDocumentExternalUrl(target.url)
    return
  }

  const pageOrdinal = pages.findIndex((page) => page.pageIndex === target.pageIndex)
  if (pageOrdinal < 0) return
  if (slidesModeController.enabled) {
    slidesModeController.jumpToOrdinal(pageOrdinal)
    return
  }
  if (!documentSurface) return

  const pageElement = [...documentSurface.querySelectorAll<HTMLElement>('[data-page-index]')]
    .find((element) => Number(element.dataset.pageIndex) === target.pageIndex)
  const page = pages[pageOrdinal]
  if (!pageElement || !page) return
  const destination = createDocumentLinkScrollDestination({
    target,
    pageRect: pageElement.getBoundingClientRect(),
    pageSize: page.pageSize,
    surfaceRect: documentSurface.getBoundingClientRect(),
    surfaceScroll: {
      left: documentSurface.scrollLeft,
      top: documentSurface.scrollTop
    },
    viewportSize: {
      width: documentSurface.clientWidth,
      height: documentSurface.clientHeight
    }
  })
  documentSurface.scrollTo({ left: destination.left, top: destination.top, behavior: 'auto' })
}

export function openDocumentExternalUrl(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function createDocumentLinkScrollDestination({
  target,
  pageRect,
  pageSize,
  surfaceRect,
  surfaceScroll,
  viewportSize
}: {
  target: Extract<DocumentLinkTarget, { kind: 'position' }>
  pageRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
  pageSize: { width: number; height: number }
  surfaceRect: Pick<DOMRect, 'left' | 'top'>
  surfaceScroll: { left: number; top: number }
  viewportSize: { width: number; height: number }
}): { left: number; top: number } {
  const scaleX = pageSize.width > 0 ? pageRect.width / pageSize.width : 1
  const scaleY = pageSize.height > 0 ? pageRect.height / pageSize.height : 1
  return {
    left: Math.max(0, surfaceScroll.left + pageRect.left - surfaceRect.left +
      target.x * scaleX - viewportSize.width / 2),
    top: Math.max(0, surfaceScroll.top + pageRect.top - surfaceRect.top +
      target.y * scaleY - viewportSize.height / 2)
  }
}
