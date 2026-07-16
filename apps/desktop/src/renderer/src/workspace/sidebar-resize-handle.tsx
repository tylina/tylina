import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'

import { useI18n } from '../app/locale'
import {
  DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX,
  MIN_WORKSPACE_SIDEBAR_WIDTH_PX,
  WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY,
  clampWorkspaceSidebarWidth,
  createWorkspaceSidebarMaximumWidth,
  createWorkspaceSidebarWidthFromPointer,
  parseStoredWorkspaceSidebarWidth,
  serializeWorkspaceSidebarWidth
} from './sidebar-layout'

const WORKSPACE_SIDEBAR_WIDTH_PROPERTY = '--workspace-sidebar-width'

export function WorkspaceSidebarResizeHandle(): JSX.Element {
  const { t } = useI18n()
  const handleRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(readInitialWorkspaceSidebarWidth)
  const [isResizing, setIsResizing] = useState(false)
  const containerWidth = findAppElement(handleRef.current)?.getBoundingClientRect().width ||
    window.innerWidth

  useLayoutEffect(() => {
    findAppElement(handleRef.current)?.style.setProperty(
      WORKSPACE_SIDEBAR_WIDTH_PROPERTY,
      `${width}px`
    )
    persistWorkspaceSidebarWidth(width)
  }, [width])

  useEffect(() => {
    const clampToWindow = (): void => {
      const nextContainerWidth =
        findAppElement(handleRef.current)?.getBoundingClientRect().width || window.innerWidth
      setWidth((currentWidth) =>
        clampWorkspaceSidebarWidth(currentWidth, nextContainerWidth)
      )
    }
    window.addEventListener('resize', clampToWindow)
    return () => window.removeEventListener('resize', clampToWindow)
  }, [])

  return (
    <div
      aria-label={t('workspace.resizeSidebar')}
      aria-orientation="vertical"
      aria-valuemax={createWorkspaceSidebarMaximumWidth(containerWidth)}
      aria-valuemin={MIN_WORKSPACE_SIDEBAR_WIDTH_PX}
      aria-valuenow={width}
      className="workspaceSidebarResizeHandle"
      data-resizing={isResizing ? 'true' : 'false'}
      onKeyDown={handleKeyDown}
      onPointerCancel={handlePointerEnd}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      ref={handleRef}
      role="separator"
      tabIndex={0}
    />
  )

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    event.preventDefault()
    event.stopPropagation()
    setIsResizing(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    updateWidthFromPointer(event.clientX)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }

    event.preventDefault()
    updateWidthFromPointer(event.clientX)
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setIsResizing(false)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = event.shiftKey ? 25 : 10
    let nextWidth: number | null = null
    if (event.key === 'ArrowLeft') nextWidth = width - step
    if (event.key === 'ArrowRight') nextWidth = width + step
    if (event.key === 'Home') nextWidth = MIN_WORKSPACE_SIDEBAR_WIDTH_PX
    if (event.key === 'End') nextWidth = createWorkspaceSidebarMaximumWidth(containerWidth)
    if (nextWidth === null) return

    event.preventDefault()
    event.stopPropagation()
    setWidth(clampWorkspaceSidebarWidth(nextWidth, containerWidth))
  }

  function updateWidthFromPointer(clientX: number): void {
    const rect = findAppElement(handleRef.current)?.getBoundingClientRect()
    if (!rect) return
    setWidth(createWorkspaceSidebarWidthFromPointer({
      clientX,
      containerLeft: rect.left,
      containerWidth: rect.width
    }))
  }
}

function findAppElement(handle: HTMLElement | null): HTMLElement | null {
  return handle?.closest('.app') as HTMLElement | null
}

function readInitialWorkspaceSidebarWidth(): number {
  try {
    return parseStoredWorkspaceSidebarWidth(
      window.localStorage.getItem(WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY),
      window.innerWidth
    )
  } catch {
    return DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX
  }
}

function persistWorkspaceSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(
      WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY,
      serializeWorkspaceSidebarWidth(width)
    )
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}
