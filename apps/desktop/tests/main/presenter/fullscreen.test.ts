import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createPresenterService } from '../../../src/main/presenter/service'

const mocks = vi.hoisted(() => ({ owner: vi.fn(), audience: vi.fn() }))
vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: mocks.owner } }))
vi.mock('../../../src/main/application/presenter-window', () => ({ createPresenterAudienceWindow: mocks.audience }))

let nextId = 0
class WindowFixture extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), { id: ++nextId, isDestroyed: () => this.destroyed, send: vi.fn() })
  fullscreen = false
  destroyed = false
  isFullScreen = () => this.fullscreen
  isDestroyed = () => this.destroyed
  setFullScreen = vi.fn<(value: boolean) => void>()
  completeAfterEvent(fullscreen: boolean) {
    this.emit(fullscreen ? 'enter-full-screen' : 'leave-full-screen')
    this.fullscreen = fullscreen
  }
  destroy() { this.destroyed = true; this.emit('closed') }
  complete(fullscreen: boolean) {
    this.fullscreen = fullscreen
    this.emit(fullscreen ? 'enter-full-screen' : 'leave-full-screen')
  }
}
const deck = { title: 'Slides', locale: 'en', notesByPageIndex: {}, pages: [0, 1].map((pageIndex) => ({
  pageIndex, pageSize: { width: 320, height: 180 }, svg: '<svg/>'
})) }
const services: ReturnType<typeof createPresenterService>[] = []
function setup() {
  const owner = new WindowFixture(), audience = new WindowFixture()
  mocks.owner.mockReturnValue(owner)
  mocks.audience.mockReturnValue(audience)
  const service = createPresenterService({ isDev: false, preloadPath: '', rendererHtmlPath: '' })
  services.push(service)
  const sender = owner.webContents as unknown as WebContents
  const begin = () => service.start(sender, deck)
  const state = () => service.getSession(sender)?.state
  const toggle = () => service.command(sender, { sessionId: state()?.sessionId, command: { kind: 'toggle-fullscreen' } })
  return { service, sender, owner, audience, begin, state, toggle }
}
afterEach(() => { services.splice(0).forEach((service) => service.dispose()); vi.useRealTimers(); vi.clearAllMocks() })

describe('native presenter fullscreen acknowledgements', () => {
  test('starts with observed state and waits for the window to enter fullscreen', async () => {
    const f = setup()
    const started = f.begin()
    expect(f.state()?.audienceFullscreen).toBe(false)
    expect(f.audience.setFullScreen).toHaveBeenCalledWith(true)
    let finished = false
    void Promise.resolve(started).then(() => { finished = true })
    await Promise.resolve()
    expect(finished).toBe(false)
    f.audience.complete(true)
    expect((await started).audienceFullscreen).toBe(true)
  })

  test('waits for native state when Windows emits its fullscreen event early', async () => {
    const f = setup(), started = f.begin()
    f.audience.completeAfterEvent(true)
    expect(f.state()?.audienceFullscreen).toBe(false)
    expect((await started).audienceFullscreen).toBe(true)

    const first = f.toggle(), second = f.toggle()
    f.audience.completeAfterEvent(false)
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true], [false]])
    expect((await first)?.audienceFullscreen).toBe(false)
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true], [false], [true]])
    f.audience.completeAfterEvent(true)
    expect((await second)?.audienceFullscreen).toBe(true)
  })

  test('serializes repeated toggles without blocking page navigation or fabricating state', async () => {
    const f = setup(), started = f.begin()
    f.audience.complete(true)
    await started
    const first = f.toggle(), second = f.toggle()
    const results = Promise.all([first, second])
    expect(f.state()?.audienceFullscreen).toBe(true)
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true], [false]])
    expect((await f.service.command(f.sender, {
      sessionId: f.state()?.sessionId, command: { kind: 'next' }
    }))?.currentPage).toBe(1)
    f.audience.complete(false)
    expect((await first)?.audienceFullscreen).toBe(false)
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true], [false], [true]])
    f.audience.complete(true)
    expect((await results).map((state) => [state?.audienceFullscreen, state?.currentPage])).toEqual([[false, 1], [true, 1]])
  })

  test('observes external native window changes', async () => {
    const f = setup(), started = f.begin()
    f.audience.complete(true)
    await started
    f.audience.complete(false)
    expect(f.state()?.audienceFullscreen).toBe(false)
    const toggle = f.toggle()
    expect(f.audience.setFullScreen).toHaveBeenLastCalledWith(true)
    f.audience.complete(true)
    expect((await toggle)?.audienceFullscreen).toBe(true)
  })

  test('releases in-flight and queued commands when stopped; old events cannot affect a new session', async () => {
    const f = setup(), started = f.begin()
    f.audience.complete(true)
    await started
    const commands = Promise.all([f.toggle(), f.toggle()])
    f.service.stop(f.sender, f.state()?.sessionId)
    expect(await commands).toEqual([null, null])
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true], [false]])
    const replacement = new WindowFixture()
    mocks.audience.mockReturnValue(replacement)
    const restarting = f.begin()
    f.audience.complete(true)
    expect(f.state()?.audienceFullscreen).toBe(false)
    replacement.complete(true)
    expect((await restarting).audienceFullscreen).toBe(true)
  })

  test('closing during startup rejects that start and releases its listeners', async () => {
    const f = setup()
    const result = Promise.resolve(f.begin()).catch((error: Error) => error)
    f.audience.destroy()
    expect(await result).toBeInstanceOf(Error)
    expect(f.state()).toBeUndefined()
    expect(f.audience.listenerCount('enter-full-screen')).toBe(0)
    expect(f.audience.listenerCount('leave-full-screen')).toBe(0)
  })

  test('times out without claiming success or admitting queued transitions after an unknown outcome', async () => {
    vi.useFakeTimers()
    const f = setup(), started = f.begin()
    f.audience.complete(true)
    await started
    const results = Promise.allSettled([f.toggle(), f.toggle()])
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await results).map((result) => result.status)).toEqual(['rejected', 'rejected'])
    expect(f.state()?.audienceFullscreen).toBe(true)
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true], [false]])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('rejects window API failures without leaving a pending transition', async () => {
    const f = setup()
    f.audience.setFullScreen.mockImplementation(() => { throw new Error('Window manager refused fullscreen') })
    await expect(f.begin()).rejects.toThrow('Window manager refused fullscreen')
    expect(f.state()).toBeUndefined()
    expect(f.audience.destroyed).toBe(true)
  })

  test('does not admit commands from another window or stale session', async () => {
    const f = setup(), started = f.begin()
    f.audience.complete(true)
    await started
    const request = { sessionId: f.state()?.sessionId, command: { kind: 'toggle-fullscreen' } }
    expect(await f.service.command(new WindowFixture().webContents as unknown as WebContents, request)).toBeNull()
    expect(await f.service.command(f.sender, { ...request, sessionId: 'old-session' })).toBeNull()
    expect(f.audience.setFullScreen.mock.calls).toEqual([[true]])
  })
})
