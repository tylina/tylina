import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import { useEffect, useRef, type JSX } from 'react'
import '@xterm/xterm/css/xterm.css'

import { useEditorHost } from '../app/editor-host'
import { useEditorTypographyPreferences } from '../app/typography'
import type { WorkspaceTerminalApi } from '@tylina/editor-host/workspace-terminal'
import type { WorkspaceTerminalSessionView } from './model'

export function WorkspaceTerminalSurface({
  api,
  session,
  isActive,
  isVisible,
  resolvedTheme,
  registerOutputSink,
  onTitleChange
}: {
  api?: WorkspaceTerminalApi
  session: WorkspaceTerminalSessionView
  isActive: boolean
  isVisible: boolean
  resolvedTheme: 'light' | 'dark'
  registerOutputSink: (
    sessionId: string,
    sink: (data: string) => void
  ) => () => void
  onTitleChange: (sessionId: string, title: string) => void
}): JSX.Element {
  const { preferences: typography } = useEditorTypographyPreferences(useEditorHost()?.editorSettings)
  const fontFamily = typography.terminalFontFamily
  const initialFontFamily = useRef(fontFamily)
  initialFontFamily.current = fontFamily
  const fontSize = 13 * typography.uiScale
  const initialFontSize = useRef(fontSize)
  initialFontSize.current = fontSize
  const hostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const isActiveRef = useRef(isActive)
  const isVisibleRef = useRef(isVisible)
  const initialThemeRef = useRef(resolvedTheme)
  isActiveRef.current = isActive
  isVisibleRef.current = isVisible

  useEffect(() => {
    if (!api || !hostRef.current) return
    const terminal = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: initialFontFamily.current,
      fontSize: initialFontSize.current,
      lineHeight: 1.24,
      macOptionIsMeta: true,
      rightClickSelectsWord: true,
      scrollback: 10_000,
      smoothScrollDuration: 100,
      theme: createTerminalTheme(initialThemeRef.current)
    })
    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(hostRef.current)
    terminalRef.current = terminal
    fitAddonRef.current = fitAddon
    const unregisterOutput = registerOutputSink(
      session.id,
      (data) => terminal.write(data)
    )
    const inputDisposable = terminal.onData((data) => {
      api.write({ sessionId: session.id, data })
    })
    const resizeDisposable = terminal.onResize(({ cols, rows }) => {
      api.resize({ sessionId: session.id, cols, rows })
    })
    const titleDisposable = terminal.onTitleChange(
      (title) => onTitleChange(session.id, title)
    )
    terminal.attachCustomKeyEventHandler((event) => {
      const isCopy =
        event.key.toLocaleLowerCase() === 'c' &&
        (event.metaKey || event.ctrlKey) &&
        terminal.hasSelection()
      if (!isCopy || event.type !== 'keydown') return true
      void navigator.clipboard.writeText(terminal.getSelection()).catch((error) => {
        console.error('Failed to copy terminal selection', error)
      })
      return false
    })
    const resizeObserver = new ResizeObserver(() => {
      if (isActiveRef.current && isVisibleRef.current) {
        fitTerminal(terminal, fitAddon)
      }
    })
    resizeObserver.observe(hostRef.current)
    const frame = window.requestAnimationFrame(() => {
      fitTerminal(terminal, fitAddon)
      if (isActiveRef.current && isVisibleRef.current) terminal.focus()
      void api.attach(session.id).catch((error) => {
        terminal.writeln(`\r\nUnable to attach terminal: ${String(error)}`)
      })
    })
    return () => {
      window.cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      unregisterOutput()
      inputDisposable.dispose()
      resizeDisposable.dispose()
      titleDisposable.dispose()
      terminal.dispose()
      terminalRef.current = null
      fitAddonRef.current = null
    }
  }, [api, onTitleChange, registerOutputSink, session.id])

  useEffect(() => {
    const terminal = terminalRef.current
    const fitAddon = fitAddonRef.current
    if (!terminal || !fitAddon) return
    terminal.options.fontFamily = fontFamily
    terminal.options.fontSize = fontSize
    if (isActive && isVisible) fitTerminal(terminal, fitAddon)
  }, [fontFamily, fontSize, isActive, isVisible])

  useEffect(() => {
    const terminal = terminalRef.current
    if (terminal) terminal.options.theme = createTerminalTheme(resolvedTheme)
  }, [resolvedTheme])

  useEffect(() => {
    const terminal = terminalRef.current
    const fitAddon = fitAddonRef.current
    if (!terminal || !fitAddon || !isActive || !isVisible) return
    const frame = window.requestAnimationFrame(() => {
      fitTerminal(terminal, fitAddon)
      terminal.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [isActive, isVisible])

  return (
    <div
      ref={hostRef}
      className="workspaceTerminalSurface"
      data-active={isActive ? 'true' : 'false'}
      role="tabpanel"
      aria-hidden={!isActive}
    />
  )
}

function fitTerminal(terminal: Terminal, fitAddon: FitAddon): void {
  if (
    terminal.element?.clientWidth === 0 ||
    terminal.element?.clientHeight === 0
  ) {
    return
  }
  try {
    fitAddon.fit()
  } catch {
    // Layout can change between ResizeObserver delivery and the animation frame.
  }
}

function createTerminalTheme(theme: 'light' | 'dark'): ITheme {
  return theme === 'dark'
    ? {
        background: '#17191d',
        foreground: '#e5e7eb',
        cursor: '#d7dce5',
        cursorAccent: '#17191d',
        selectionBackground: '#3a5575',
        black: '#23262c',
        brightBlack: '#777f8c',
        blue: '#7aa8e2',
        brightBlue: '#9ac0ee',
        red: '#ff8179',
        green: '#73c991',
        yellow: '#d7ba7d',
        magenta: '#c586c0',
        cyan: '#75beff',
        white: '#e5e7eb'
      }
    : {
        background: '#ffffff',
        foreground: '#191919',
        cursor: '#343b48',
        cursorAccent: '#ffffff',
        selectionBackground: '#cbdcf0',
        black: '#2f3540',
        brightBlack: '#7a8494',
        blue: '#3d6f9f',
        brightBlue: '#4f7fb3',
        red: '#bd332a',
        green: '#278148',
        yellow: '#8c6a1d',
        magenta: '#8f4c91',
        cyan: '#247a8a',
        white: '#f5f6f8'
      }
}
