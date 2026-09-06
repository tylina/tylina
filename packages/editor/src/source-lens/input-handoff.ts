import {
  isPrimaryModifier,
  type KeyboardShortcutEvent,
  type KeyboardShortcutPlatform
} from '../document/keyboard-shortcuts'

export type SourceLensHandoffInput =
  | { kind: 'text'; text: string }
  | { kind: 'key'; event: KeyboardEventInit }

export function isNativeSourceHandoffKey(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform
): boolean {
  return ['Dead', 'Shift', 'Alt', 'Control', 'Meta', 'AltGraph'].includes(event.key) ||
    (event.key.length === 1 && event.altKey && !event.ctrlKey && !event.metaKey) ||
    (isPrimaryModifier(event, platform) && ['c', 'x', 'v'].includes(event.key.toLowerCase()))
}

/** Retains accepted input until this Lens session can own native editor focus. */
export class SourceLensInputHandoff {
  #active = false
  #session: number | string | null = null
  #generation = 0
  #target: ((input: SourceLensHandoffInput) => void) | null = null
  #pending: SourceLensHandoffInput[] = []
  #draining = false

  readonly isActive = (): boolean => this.#active
  isSession(session: number | string): boolean { return this.#active && this.#session === session }

  begin(): void { this.cancel(); this.#active = true }
  open(session: number | string): void {
    if (!this.#active || (this.#session !== null && this.#session !== session)) this.begin()
    this.#session = session
  }
  insertText(text: string): boolean {
    if (!this.#active || !text) return false
    this.#accept({ kind: 'text', text })
    return true
  }
  handleKey(
    event: KeyboardShortcutEvent,
    platform: KeyboardShortcutPlatform
  ): 'prevent-default' | 'allow-native' | null {
    if (!this.#active || event.key === 'Escape') return null
    if (isNativeSourceHandoffKey(event, platform)) return 'allow-native'
    if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      this.insertText(event.key)
    } else {
      // Preserve the original browser key identity. The mounted editor resolves its own
      // platform keybindings and Lens commands, including navigation and local history.
      this.#accept({ kind: 'key', event: {
        key: event.key, code: event.code, keyCode: event.nativeEvent?.keyCode,
        altKey: event.altKey, ctrlKey: event.ctrlKey,
        metaKey: event.metaKey, shiftKey: event.shiftKey
      } })
    }
    return 'prevent-default'
  }
  #accept(input: SourceLensHandoffInput): void {
    this.#pending.push(input)
    this.#drain()
  }
  #drain(): void {
    if (this.#draining) return
    this.#draining = true
    try {
      while (this.#active && this.#target && this.#pending.length) {
        this.#target(this.#pending.shift()!)
      }
    } finally {
      this.#draining = false
    }
  }
  attach(session: number | string, target: (input: SourceLensHandoffInput) => void): () => void {
    if (!this.#active || this.#session !== session) return () => {}
    this.#target = target
    const generation = this.#generation
    this.#drain()
    return () => {
      if (this.#generation === generation && this.#target === target) this.#target = null
    }
  }
  cancel(): void {
    this.#generation++
    this.#active = false; this.#session = null; this.#target = null; this.#pending = []
  }
}
