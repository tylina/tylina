import { useLayoutEffect, useRef } from 'react'

/** Reserve equal space on both sides of the window's center, including dynamic controls. */
export function useToolbarLayout() {
  const navigation = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const left = navigation.current!, right = controls.current!, toolbar = left.parentElement!
    const measure = () => {
      const bounds = toolbar.getBoundingClientRect()
      const inset = Math.ceil(Math.max(left.getBoundingClientRect().right - bounds.left,
        bounds.right - right.getBoundingClientRect().left) + 10)
      toolbar.style.setProperty('--web-title-inset', `${inset}px`)
    }
    const observer = new ResizeObserver(measure)
    for (const element of [toolbar, left, right]) observer.observe(element)
    measure()
    return () => { observer.disconnect(); toolbar.style.removeProperty('--web-title-inset') }
  }, [])
  return { navigation, controls }
}
