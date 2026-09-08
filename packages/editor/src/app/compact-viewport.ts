import { useEffect, useState } from 'react'

export const COMPACT_VIEWPORT_QUERY = '(max-width: 600px), (max-width: 960px) and (pointer: coarse)'

export function useCompactViewport(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia?.(COMPACT_VIEWPORT_QUERY).matches ?? false)
  useEffect(() => {
    if (!window.matchMedia) return
    const media = window.matchMedia(COMPACT_VIEWPORT_QUERY)
    const update = () => setCompact(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return compact
}

/** Panels follow the visible viewport when a mobile keyboard covers part of the page. */
export function useVisibleViewport(): void {
  useEffect(() => {
    const viewport = window.visualViewport
    const style = document.documentElement.style
    const update = () => {
      style.setProperty('--tylina-visual-height', `${viewport?.height ?? innerHeight}px`)
      style.setProperty('--tylina-visual-top', `${viewport?.offsetTop ?? 0}px`)
      style.setProperty('--tylina-visual-bottom', `${Math.max(0,
        innerHeight - (viewport?.height ?? innerHeight) - (viewport?.offsetTop ?? 0))}px`)
    }
    update()
    window.addEventListener('resize', update)
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    return () => {
      window.removeEventListener('resize', update)
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      for (const name of ['height', 'top', 'bottom']) style.removeProperty(`--tylina-visual-${name}`)
    }
  }, [])
}
