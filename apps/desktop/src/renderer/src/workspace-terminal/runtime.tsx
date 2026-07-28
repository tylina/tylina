import {
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconChevronDown,
  IconChevronRight,
  IconLayoutBottombar,
  IconLayoutSidebarRight,
  IconPlus,
  IconSparkles,
  IconTerminal2,
  IconX
} from '@tabler/icons-react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import '@xterm/xterm/css/xterm.css'

import { createWorkspacePathBasename } from '../../../shared/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentSelectionAttachment,
  WorkspaceAgentSessionStatus
} from '../../../shared/workspace-agent'
import type { WorkspaceTerminalApi } from '../../../shared/workspace-terminal'
import { useI18n } from '../app/locale'
import {
  WorkspaceAgentSurface,
  type WorkspaceAgentContextRequest
} from '../workspace-agent/runtime'
import type {
  WorkspaceAgentAttachmentCandidate
} from '../workspace-agent/attachments'
import {
  clampTerminalPanelHeight,
  clampTerminalPanelWidth,
  createDefaultTerminalPanelWidth,
  createTerminalSessionView,
  revealTerminalTabScrollLeft,
  selectAdjacentTerminalId,
  selectTerminalAfterClose,
  type WorkspaceTerminalPlacement,
  type WorkspaceTerminalSessionView
} from './model'

const DEFAULT_TERMINAL_COLS = 100
const DEFAULT_TERMINAL_ROWS = 28
const TERMINAL_HEIGHT_STORAGE_KEY = 'tylina.workspaceTerminal.height'
const TERMINAL_WIDTH_STORAGE_KEY = 'tylina.workspaceTerminal.width'
const TERMINAL_PLACEMENT_STORAGE_KEY = 'tylina.workspaceTerminal.placement'
const MAX_RENDERER_PENDING_OUTPUT_LENGTH = 1024 * 1024

type OutputSink = (data: string) => void

export function ConnectedWorkspaceTerminalLayout({
  api,
  agentApi,
  agentSelectionContext,
  agentOpenRequestId = 0,
  workspaceAgentAttachmentCandidates = [],
  workspaceRootPath,
  resolvedTheme,
  onOpenChange,
  onMaximizedChange,
  primaryInteractionLocked = false,
  primaryOverlay,
  children
}: {
  api?: WorkspaceTerminalApi
  agentApi?: WorkspaceAgentApi
  agentSelectionContext?: WorkspaceAgentSelectionAttachment | null
  agentOpenRequestId?: number
  workspaceAgentAttachmentCandidates?: WorkspaceAgentAttachmentCandidate[]
  workspaceRootPath: string
  resolvedTheme: 'light' | 'dark'
  onOpenChange?: (isOpen: boolean) => void
  onMaximizedChange?: (isMaximized: boolean) => void
  primaryInteractionLocked?: boolean
  primaryOverlay?: ReactNode
  children: ReactNode
}): JSX.Element {
  const { t } = useI18n()
  const [sessions, setSessions] = useState<WorkspaceTerminalSessionView[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [activeTool, setActiveTool] = useState<'terminal' | 'agent'>('terminal')
  const [agentStatus, setAgentStatus] =
    useState<WorkspaceAgentSessionStatus | null>(null)
  const [agentNewConversationRequest, setAgentNewConversationRequest] = useState(0)
  const [agentContextRequest, setAgentContextRequest] =
    useState<WorkspaceAgentContextRequest | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [isMaximized, setIsMaximized] = useState(false)
  const [panelHeight, setPanelHeight] = useState(readInitialPanelHeight)
  const [panelWidth, setPanelWidth] = useState(readInitialPanelWidth)
  const [placement, setPlacement] = useState<WorkspaceTerminalPlacement>(
    readInitialPanelPlacement
  )
  const [startError, setStartError] = useState<string | null>(null)
  const layoutRef = useRef<HTMLDivElement>(null)
  const sessionListRef = useRef<HTMLDivElement>(null)
  const activeSessionTabRef = useRef<HTMLDivElement>(null)
  const sessionsRef = useRef(sessions)
  const activeSessionIdRef = useRef(activeSessionId)
  const activeToolRef = useRef(activeTool)
  const agentSelectionContextRef = useRef(agentSelectionContext ?? null)
  const agentContextRequestIdRef = useRef(0)
  const previousAgentOpenRequestRef = useRef(agentOpenRequestId)
  const isOpenRef = useRef(isOpen)
  const outputSinksRef = useRef(new Map<string, OutputSink>())
  const pendingOutputRef = useRef(new Map<string, string>())
  const workspaceRootPathRef = useRef(workspaceRootPath)
  const createQueueRef = useRef<Promise<void>>(Promise.resolve())
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const resizeStateRef = useRef<{
    placement: WorkspaceTerminalPlacement
    startPointer: number
    startSize: number
    currentSize: number
  } | null>(null)

  sessionsRef.current = sessions
  activeSessionIdRef.current = activeSessionId
  activeToolRef.current = activeTool
  agentSelectionContextRef.current = agentSelectionContext ?? null
  isOpenRef.current = isOpen
  workspaceRootPathRef.current = workspaceRootPath

  const revealPanel = useCallback(() => {
    if (!isOpenRef.current) {
      const activeElement = document.activeElement
      previousFocusRef.current = activeElement instanceof HTMLElement ? activeElement : null
    }
    isOpenRef.current = true
    setIsOpen(true)
  }, [])

  const hidePanel = useCallback(() => {
    isOpenRef.current = false
    setIsOpen(false)
    setIsMaximized(false)
    window.requestAnimationFrame(() => {
      const previousFocus = previousFocusRef.current
      if (previousFocus?.isConnected) previousFocus.focus()
    })
  }, [])

  const createSession = useCallback(() => {
    if (!api) return
    activeToolRef.current = 'terminal'
    setActiveTool('terminal')
    revealPanel()
    setStartError(null)
    const requestedRootPath = workspaceRootPathRef.current
    createQueueRef.current = createQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        try {
          const descriptor = await api.create({
            workspaceRootPath: requestedRootPath,
            cols: DEFAULT_TERMINAL_COLS,
            rows: DEFAULT_TERMINAL_ROWS
          })
          const nextSessions = [
            ...sessionsRef.current,
            createTerminalSessionView(descriptor)
          ]
          sessionsRef.current = nextSessions
          activeSessionIdRef.current = descriptor.id
          setSessions(nextSessions)
          setActiveSessionId(descriptor.id)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          setStartError(t('terminal.startFailed', { message }))
        }
      })
  }, [api, revealPanel, t])

  const setPanelOpen = useCallback((open: boolean) => {
    if (!open) {
      hidePanel()
      return
    }
    activeToolRef.current = 'terminal'
    setActiveTool('terminal')
    revealPanel()
    if (sessionsRef.current.length === 0) createSession()
  }, [createSession, hidePanel, revealPanel])

  const toggleMaximized = useCallback(() => {
    if (!isOpenRef.current) {
      activeToolRef.current = 'terminal'
      setActiveTool('terminal')
      revealPanel()
      setIsMaximized(true)
      if (sessionsRef.current.length === 0) createSession()
      return
    }
    setIsMaximized((current) => !current)
  }, [createSession, revealPanel])

  const togglePlacement = useCallback(() => {
    setPlacement((current) => {
      const next = current === 'bottom' ? 'right' : 'bottom'
      persistPanelPlacement(next)
      return next
    })
  }, [])

  const activateSession = useCallback((sessionId: string) => {
    activeToolRef.current = 'terminal'
    setActiveTool('terminal')
    activeSessionIdRef.current = sessionId
    setActiveSessionId(sessionId)
    revealPanel()
  }, [revealPanel])

  const closeSession = useCallback((sessionId: string) => {
    if (!api) return
    const currentSessions = sessionsRef.current
    const nextActiveId = selectTerminalAfterClose(
      currentSessions,
      sessionId,
      activeSessionIdRef.current
    )
    const nextSessions = currentSessions.filter((session) => session.id !== sessionId)
    sessionsRef.current = nextSessions
    activeSessionIdRef.current = nextActiveId
    setSessions(nextSessions)
    setActiveSessionId(nextActiveId)
    outputSinksRef.current.delete(sessionId)
    pendingOutputRef.current.delete(sessionId)
    void api.close(sessionId).catch((error) => {
      console.error('Failed to close workspace terminal', error)
    })
    if (nextSessions.length === 0 && activeToolRef.current === 'terminal') hidePanel()
  }, [api, hidePanel])

  const activateAgent = useCallback(() => {
    if (!agentApi) return
    activeToolRef.current = 'agent'
    setActiveTool('agent')
    revealPanel()
  }, [agentApi, revealPanel])

  const showAgentWithSelection = useCallback(() => {
    activateAgent()
    const context = agentSelectionContextRef.current
    if (!context) return
    agentContextRequestIdRef.current += 1
    setAgentContextRequest({
      id: agentContextRequestIdRef.current,
      workspaceRootPath: workspaceRootPathRef.current,
      attachment: context
    })
  }, [activateAgent])

  const closeActiveSession = useCallback(() => {
    const sessionId = activeSessionIdRef.current
    if (sessionId) closeSession(sessionId)
  }, [closeSession])

  const cycleSession = useCallback((direction: -1 | 1) => {
    const sessionId = selectAdjacentTerminalId(
      sessionsRef.current,
      activeSessionIdRef.current,
      direction
    )
    if (sessionId) activateSession(sessionId)
  }, [activateSession])

  const registerOutputSink = useCallback((sessionId: string, sink: OutputSink) => {
    outputSinksRef.current.set(sessionId, sink)
    const pendingOutput = pendingOutputRef.current.get(sessionId)
    if (pendingOutput) {
      pendingOutputRef.current.delete(sessionId)
      sink(pendingOutput)
    }
    return () => {
      if (outputSinksRef.current.get(sessionId) === sink) {
        outputSinksRef.current.delete(sessionId)
      }
    }
  }, [])

  const renameSession = useCallback((sessionId: string, title: string) => {
    const nextTitle = title.trim().slice(0, 120)
    if (!nextTitle) return
    const nextSessions = sessionsRef.current.map((session) =>
      session.id === sessionId ? { ...session, title: nextTitle } : session
    )
    sessionsRef.current = nextSessions
    setSessions(nextSessions)
  }, [])

  useEffect(() => {
    onOpenChange?.(isOpen && activeTool === 'terminal')
  }, [activeTool, isOpen, onOpenChange])

  useEffect(() => {
    onMaximizedChange?.(isMaximized)
  }, [isMaximized, onMaximizedChange])

  useEffect(() => {
    if (!isOpen || isMaximized || placement !== 'right') return
    const layout = layoutRef.current
    if (!layout) return
    const fitPanelToLayout = (): void => {
      if (layout.clientWidth <= 0) return
      setPanelWidth((current) => clampTerminalPanelWidth(current, layout.clientWidth))
    }
    fitPanelToLayout()
    const resizeObserver = new ResizeObserver(fitPanelToLayout)
    resizeObserver.observe(layout)
    return () => resizeObserver.disconnect()
  }, [isMaximized, isOpen, placement])

  useEffect(() => {
    if (!isOpen || placement !== 'right') return
    const list = sessionListRef.current
    const item = activeSessionTabRef.current
    if (!list || !item) return
    const revealActiveTab = (): void => {
      const listRect = list.getBoundingClientRect()
      const itemRect = item.getBoundingClientRect()
      const itemStart = list.scrollLeft + itemRect.left - listRect.left
      const nextScrollLeft = revealTerminalTabScrollLeft({
        currentScrollLeft: list.scrollLeft,
        viewportWidth: list.clientWidth,
        itemStart,
        itemWidth: itemRect.width
      })
      if (nextScrollLeft !== list.scrollLeft) list.scrollLeft = nextScrollLeft
    }
    revealActiveTab()
    const resizeObserver = new ResizeObserver(revealActiveTab)
    resizeObserver.observe(list)
    return () => resizeObserver.disconnect()
  }, [activeSessionId, activeTool, isOpen, placement, sessions.length])

  useEffect(() => {
    if (!primaryInteractionLocked) return
    const primary = layoutRef.current?.querySelector<HTMLElement>(
      '.workspaceTerminalPrimary'
    )
    const activeElement = document.activeElement
    if (primary && activeElement instanceof HTMLElement && primary.contains(activeElement)) {
      activeElement.blur()
    }
  }, [primaryInteractionLocked])

  useEffect(() => {
    if (!api) return
    const disposeData = api.onData((event) => {
      const sink = outputSinksRef.current.get(event.sessionId)
      if (sink) {
        sink(event.data)
      } else {
        const pendingOutput = `${pendingOutputRef.current.get(event.sessionId) ?? ''}${
          event.data
        }`
        pendingOutputRef.current.set(
          event.sessionId,
          pendingOutput.slice(-MAX_RENDERER_PENDING_OUTPUT_LENGTH)
        )
      }
    })
    const disposeExit = api.onExit((event) => {
      const nextSessions = sessionsRef.current.map((session) =>
        session.id === event.sessionId
          ? { ...session, status: 'exited' as const, exitCode: event.exitCode }
          : session
      )
      sessionsRef.current = nextSessions
      setSessions(nextSessions)
    })
    return () => {
      disposeData()
      disposeExit()
    }
  }, [api])

  useEffect(() => {
    if (!api) return
    const disposers = [
      api.onSetPanelOpen(setPanelOpen),
      api.onToggleMaximized(toggleMaximized),
      api.onNewSession(createSession),
      api.onCloseActiveSession(closeActiveSession),
      api.onNextSession(() => cycleSession(1)),
      api.onPreviousSession(() => cycleSession(-1))
    ]
    return () => disposers.forEach((dispose) => dispose())
  }, [api, closeActiveSession, createSession, cycleSession, setPanelOpen, toggleMaximized])

  useEffect(() => {
    if (!agentApi) return
    return agentApi.onShow(showAgentWithSelection)
  }, [agentApi, showAgentWithSelection])

  useEffect(() => {
    if (previousAgentOpenRequestRef.current === agentOpenRequestId) return
    previousAgentOpenRequestRef.current = agentOpenRequestId
    showAgentWithSelection()
  }, [agentOpenRequestId, showAgentWithSelection])

  const panelStyle = {
    '--workspace-terminal-height': `${panelHeight}px`,
    '--workspace-terminal-width': `${panelWidth}px`
  } as CSSProperties

  return (
    <div
      ref={layoutRef}
      className="workspaceTerminalLayout"
      data-terminal-open={isOpen ? 'true' : 'false'}
      data-terminal-maximized={isMaximized ? 'true' : 'false'}
      data-terminal-placement={placement}
      data-active-tool={activeTool}
      style={panelStyle}
    >
      <div
        className="workspaceTerminalPrimary"
        aria-busy={primaryInteractionLocked || undefined}
        aria-hidden={isMaximized ? 'true' : undefined}
        data-interaction-locked={primaryInteractionLocked ? 'true' : undefined}
      >
        {children}
        {primaryOverlay}
      </div>
      <div
        className="workspaceTerminalResizeHandle"
        aria-hidden={!isOpen}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
      />
      <section
        className="workspaceTerminalPanel"
        aria-label={activeTool === 'agent' ? t('agent.title') : t('terminal.title')}
        aria-hidden={!isOpen}
      >
        <div className="workspaceTerminalViewport">
          {sessions.map((session) => (
            <TerminalSurface
              key={session.id}
              api={api}
              session={session}
              isActive={activeTool === 'terminal' && session.id === activeSessionId}
              isVisible={isOpen}
              resolvedTheme={resolvedTheme}
              registerOutputSink={registerOutputSink}
              onTitleChange={renameSession}
            />
          ))}
          {agentApi ? (
            <WorkspaceAgentSurface
              api={agentApi}
              workspaceRootPath={workspaceRootPath}
              workspaceAttachmentCandidates={workspaceAgentAttachmentCandidates}
              isActive={activeTool === 'agent'}
              isVisible={isOpen}
              newConversationRequest={agentNewConversationRequest}
              contextRequest={agentContextRequest}
              onStatusChange={setAgentStatus}
            />
          ) : null}
          {activeTool === 'terminal' && sessions.length === 0 ? (
            <div className="workspaceTerminalEmpty" role={startError ? 'alert' : undefined}>
              <IconTerminal2 size={25} stroke={1.5} aria-hidden="true" />
              <span>{startError ?? t('terminal.title')}</span>
            </div>
          ) : null}
        </div>
        <aside className="workspaceTerminalRail">
          <div className="workspaceTerminalRailHeader">
            <strong>
              {activeTool === 'agent' ? t('agent.title') : t('terminal.title')}
            </strong>
            <div className="workspaceTerminalActions">
              {activeTool === 'agent' ? (
                <TerminalActionButton
                  label={t('agent.newConversation')}
                  onClick={() => setAgentNewConversationRequest((current) => current + 1)}
                >
                  <IconPlus size={15} stroke={1.8} />
                </TerminalActionButton>
              ) : (
                <TerminalActionButton label={t('terminal.new')} onClick={createSession}>
                  <IconPlus size={15} stroke={1.8} />
                </TerminalActionButton>
              )}
              <TerminalActionButton
                label={placement === 'bottom'
                  ? t('terminal.moveRight')
                  : t('terminal.moveBottom')}
                onClick={togglePlacement}
              >
                {placement === 'bottom' ? (
                  <IconLayoutSidebarRight size={15} stroke={1.8} />
                ) : (
                  <IconLayoutBottombar size={15} stroke={1.8} />
                )}
              </TerminalActionButton>
              <TerminalActionButton
                label={isMaximized ? t('terminal.restore') : t('terminal.maximize')}
                onClick={toggleMaximized}
              >
                {isMaximized ? (
                  <IconArrowsMinimize size={15} stroke={1.8} />
                ) : (
                  <IconArrowsMaximize size={15} stroke={1.8} />
                )}
              </TerminalActionButton>
              <TerminalActionButton label={t('terminal.hide')} onClick={hidePanel}>
                {placement === 'bottom' ? (
                  <IconChevronDown size={16} stroke={1.8} />
                ) : (
                  <IconChevronRight size={16} stroke={1.8} />
                )}
              </TerminalActionButton>
            </div>
          </div>
          <div
            ref={sessionListRef}
            className="workspaceTerminalSessionList"
            role="tablist"
            aria-orientation={placement === 'right' ? 'horizontal' : 'vertical'}
            onWheel={(event) => {
              if (
                placement !== 'right' ||
                event.currentTarget.scrollWidth <= event.currentTarget.clientWidth ||
                Math.abs(event.deltaX) >= Math.abs(event.deltaY)
              ) return
              event.currentTarget.scrollLeft += event.deltaY
              event.preventDefault()
            }}
          >
            {agentApi ? (
              <div
                ref={activeTool === 'agent' ? activeSessionTabRef : undefined}
                className="workspaceTerminalSessionItem workspaceAgentTabItem"
                data-active={activeTool === 'agent' ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className="workspaceTerminalSessionButton"
                  role="tab"
                  aria-selected={activeTool === 'agent'}
                  onClick={activateAgent}
                >
                  <IconSparkles size={14} stroke={1.8} aria-hidden="true" />
                  <span className="workspaceTerminalSessionText">
                    <span className="workspaceTerminalSessionTitle">
                      {t('agent.title')}
                    </span>
                    <span className="workspaceTerminalSessionMeta">
                      {agentStatus === 'running' || agentStatus === 'cancelling'
                        ? t('agent.working')
                        : agentStatus === 'connecting'
                          ? t('agent.connecting')
                          : agentStatus === 'auth-required'
                            ? t('agent.statusAuthRequired')
                            : agentStatus === 'error'
                              ? t('agent.statusError')
                        : pathBasename(workspaceRootPath)}
                    </span>
                  </span>
                </button>
              </div>
            ) : null}
            {sessions.map((session) => (
              <div
                ref={
                  activeTool === 'terminal' && session.id === activeSessionId
                    ? activeSessionTabRef
                    : undefined
                }
                key={session.id}
                className="workspaceTerminalSessionItem"
                data-active={
                  activeTool === 'terminal' && session.id === activeSessionId
                    ? 'true'
                    : 'false'
                }
              >
                <button
                  type="button"
                  className="workspaceTerminalSessionButton"
                  role="tab"
                  aria-selected={
                    activeTool === 'terminal' && session.id === activeSessionId
                  }
                  title={`${session.title}\n${session.cwd}`}
                  onClick={() => activateSession(session.id)}
                >
                  <IconTerminal2 size={14} stroke={1.8} aria-hidden="true" />
                  <span className="workspaceTerminalSessionText">
                    <span className="workspaceTerminalSessionTitle">{session.title}</span>
                    <span className="workspaceTerminalSessionMeta">
                      {session.status === 'exited'
                        ? t('terminal.exited', { code: session.exitCode ?? 0 })
                        : pathBasename(session.cwd)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="workspaceTerminalSessionClose"
                  aria-label={`${t('terminal.close')}: ${session.title}`}
                  onClick={() => closeSession(session.id)}
                >
                  <IconX size={13} stroke={1.9} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </aside>
      </section>
    </div>
  )

  function handleResizePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!isOpen || isMaximized) return
    const startSize = placement === 'bottom' ? panelHeight : panelWidth
    resizeStateRef.current = {
      placement,
      startPointer: placement === 'bottom' ? event.clientY : event.clientX,
      startSize,
      currentSize: startSize
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  function handleResizePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const resizeState = resizeStateRef.current
    const layout = layoutRef.current
    if (!resizeState || !layout) return
    const pointer = resizeState.placement === 'bottom' ? event.clientY : event.clientX
    const desiredSize =
      resizeState.startSize + resizeState.startPointer - pointer
    const nextSize = resizeState.placement === 'bottom'
      ? clampTerminalPanelHeight(desiredSize, layout.clientHeight)
      : clampTerminalPanelWidth(desiredSize, layout.clientWidth)
    resizeState.currentSize = nextSize
    if (resizeState.placement === 'bottom') {
      setPanelHeight(nextSize)
    } else {
      setPanelWidth(nextSize)
    }
  }

  function handleResizePointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    const resizeState = resizeStateRef.current
    if (!resizeState) return
    resizeStateRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (resizeState.placement === 'bottom') {
      persistPanelHeight(resizeState.currentSize)
    } else {
      persistPanelWidth(resizeState.currentSize)
    }
  }
}

function TerminalSurface({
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
  registerOutputSink: (sessionId: string, sink: OutputSink) => () => void
  onTitleChange: (sessionId: string, title: string) => void
}): JSX.Element {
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
      fontFamily: '"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, monospace',
      fontSize: 13,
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
    const unregisterOutput = registerOutputSink(session.id, (data) => terminal.write(data))
    const inputDisposable = terminal.onData((data) => {
      api.write({ sessionId: session.id, data })
    })
    const resizeDisposable = terminal.onResize(({ cols, rows }) => {
      api.resize({ sessionId: session.id, cols, rows })
    })
    const titleDisposable = terminal.onTitleChange((title) => onTitleChange(session.id, title))
    terminal.attachCustomKeyEventHandler((event) => {
      const isCopy = event.key.toLocaleLowerCase() === 'c' &&
        (event.metaKey || event.ctrlKey) && terminal.hasSelection()
      if (!isCopy || event.type !== 'keydown') return true
      void navigator.clipboard.writeText(terminal.getSelection()).catch((error) => {
        console.error('Failed to copy terminal selection', error)
      })
      return false
    })
    const resizeObserver = new ResizeObserver(() => {
      if (isActiveRef.current && isVisibleRef.current) fitTerminal(terminal, fitAddon)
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

function TerminalActionButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: ReactNode
}): JSX.Element {
  return (
    <button
      type="button"
      className="workspaceTerminalAction"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function fitTerminal(terminal: Terminal, fitAddon: FitAddon): void {
  if (terminal.element?.clientWidth === 0 || terminal.element?.clientHeight === 0) return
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

function readInitialPanelHeight(): number {
  try {
    const storedHeight = Number(window.localStorage.getItem(TERMINAL_HEIGHT_STORAGE_KEY))
    if (Number.isFinite(storedHeight) && storedHeight > 0) return storedHeight
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
  return Math.min(360, Math.max(240, Math.round(window.innerHeight * 0.34)))
}

function readInitialPanelWidth(): number {
  try {
    const storedWidth = Number(window.localStorage.getItem(TERMINAL_WIDTH_STORAGE_KEY))
    if (Number.isFinite(storedWidth) && storedWidth > 0) return storedWidth
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
  return createDefaultTerminalPanelWidth(window.innerWidth)
}

function readInitialPanelPlacement(): WorkspaceTerminalPlacement {
  try {
    if (window.localStorage.getItem(TERMINAL_PLACEMENT_STORAGE_KEY) === 'right') {
      return 'right'
    }
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
  return 'bottom'
}

function persistPanelHeight(height: number): void {
  try {
    window.localStorage.setItem(TERMINAL_HEIGHT_STORAGE_KEY, String(height))
  } catch {
    // Resizing should remain usable when localStorage is unavailable.
  }
}

function persistPanelWidth(width: number): void {
  try {
    window.localStorage.setItem(TERMINAL_WIDTH_STORAGE_KEY, String(width))
  } catch {
    // Resizing should remain usable when localStorage is unavailable.
  }
}

function persistPanelPlacement(placement: WorkspaceTerminalPlacement): void {
  try {
    window.localStorage.setItem(TERMINAL_PLACEMENT_STORAGE_KEY, placement)
  } catch {
    // Layout switching should remain usable when localStorage is unavailable.
  }
}

function pathBasename(path: string): string {
  return createWorkspacePathBasename(path) || path
}
