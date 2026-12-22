import type { BrowserWindow } from 'electron'

type FullscreenWindow = Pick<BrowserWindow, 'isFullScreen' | 'isDestroyed' | 'setFullScreen' | 'on' | 'removeListener'>
interface Request {
  value: boolean | 'toggle'
  resolve(): void
  reject(error: Error): void
}

/** Native transitions are asynchronous on macOS; only window events acknowledge a change. */
export function createPresenterFullscreen(window: FullscreenWindow, onChange: (fullscreen: boolean) => void) {
  let observed = window.isFullScreen()
  let active: (Request & { target: boolean }) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let deferredObservation: ReturnType<typeof setImmediate> | undefined
  let failure: Error | undefined
  const queue: Request[] = []
  const fail = (error: Error) => {
    failure ??= error
    clearTimeout(timer)
    timer = undefined
    const previous = active
    active = undefined
    previous?.reject(failure)
    queue.splice(0).forEach((request) => request.reject(failure!))
  }
  const drain = () => {
    if (active || failure || deferredObservation) return
    if (window.isDestroyed()) { fail(new Error('The audience window closed')); return }
    const request = queue.shift()
    if (!request) return
    const target = request.value === 'toggle' ? !observed : request.value
    if (target === observed) {
      request.resolve()
      queueMicrotask(drain)
      return
    }
    active = { ...request, target }
    timer = setTimeout(() => fail(new Error('The audience fullscreen transition timed out')), 10_000)
    try { window.setFullScreen(target) }
    catch (error) { fail(error instanceof Error ? error : new Error('The audience fullscreen transition failed')) }
  }
  const changed = () => {
    if (window.isDestroyed()) return
    observed = window.isFullScreen()
    onChange(observed)
    if (!active || active.target !== observed) return
    clearTimeout(timer)
    timer = undefined
    const previous = active
    active = undefined
    previous.resolve()
    queueMicrotask(drain)
  }
  const dispose = () => {
    fail(new Error('The audience window closed'))
    clearImmediate(deferredObservation)
    deferredObservation = undefined
    window.removeListener('enter-full-screen', entered)
    window.removeListener('leave-full-screen', left)
    window.removeListener('closed', dispose)
  }
  const observeEvent = (target: boolean) => {
    clearImmediate(deferredObservation)
    deferredObservation = undefined
    if (window.isDestroyed() || failure) return
    if (window.isFullScreen() === target) {
      changed()
      queueMicrotask(drain)
      return
    }
    // On Windows, Electron can emit the transition event before committing the
    // native state. Re-read on the next turn; never acknowledge the event alone.
    deferredObservation = setImmediate(() => {
      deferredObservation = undefined
      if (window.isDestroyed() || failure) return
      if (window.isFullScreen() === target) changed()
      queueMicrotask(drain)
    })
  }
  const entered = () => observeEvent(true)
  const left = () => observeEvent(false)
  window.on('enter-full-screen', entered)
  window.on('leave-full-screen', left)
  window.on('closed', dispose)
  return {
    request(value: Request['value']): Promise<void> {
      if (failure) return Promise.reject(failure)
      if (queue.length >= 32) return Promise.reject(new Error('Too many pending audience fullscreen requests'))
      return new Promise<void>((resolve, reject) => { queue.push({ value, resolve, reject }); drain() })
    },
    dispose
  }
}
