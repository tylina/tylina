import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { DocumentContext } from '@tylina/document-intelligence'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type PointerEvent
} from 'react'

import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import { useI18n } from '../app/locale'
import {
  getWorkspaceAgentSkill,
  WorkspaceAgentSkillIcon
} from '../workspace-agent/skill-catalog'
import {
  createDocumentPopoverPlacement,
  intersectDocumentPopoverBoundaries
} from './popover-placement'
import type {
  SelectedVisualStructure
} from './selection-toolbar'

interface SelectionAgentMenuPlacement {
  left: number
  top: number
  width: number
  maxHeight: number
  placement: 'above' | 'below'
}

export function DocumentSelectionAgentControl({
  selectionKey,
  context,
  selectedVisualStructure,
  onAskAgent,
  onPointerDown
}: {
  selectionKey: string
  context: DocumentContext | null
  selectedVisualStructure: SelectedVisualStructure | null
  onAskAgent(skillId?: WorkspaceAgentSkillId): void
  onPointerDown(event: PointerEvent<HTMLButtonElement>): void
}): JSX.Element {
  const { t } = useI18n()
  const rootRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLSpanElement>(null)
  const pendingMenuFocusRef = useRef(false)
  const naturalMenuWidthRef = useRef<number | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [menuPlacement, setMenuPlacement] =
    useState<SelectionAgentMenuPlacement | null>(null)
  const skills = createDocumentSelectionSkillRecommendations({
    context,
    selectedVisualStructure
  })

  useEffect(() => {
    pendingMenuFocusRef.current = false
    setIsOpen(false)
    setMenuPlacement(null)
    naturalMenuWidthRef.current = null
  }, [selectionKey])

  useLayoutEffect(() => {
    if (!isOpen) return
    const root = rootRef.current
    const menu = menuRef.current
    const documentSurface = root?.closest('.documentSurface')
    const previewStack = root?.closest('.typstPreviewStack')
    if (
      !root ||
      !menu ||
      !(documentSurface instanceof HTMLElement) ||
      !(previewStack instanceof HTMLElement)
    ) return

    const measure = (): void => {
      const rootRect = root.getBoundingClientRect()
      const menuRect = menu.getBoundingClientRect()
      const boundaryRect = intersectDocumentPopoverBoundaries([
        documentSurface.getBoundingClientRect(),
        previewStack.getBoundingClientRect()
      ])
      if (!boundaryRect) return

      const scaleX = readElementScale(rootRect.width, root.offsetWidth)
      const scaleY = readElementScale(rootRect.height, root.offsetHeight)
      naturalMenuWidthRef.current = Math.max(
        naturalMenuWidthRef.current ?? 0,
        menuRect.width
      )
      const borderHeight = Math.max(
        0,
        menuRect.height - menu.clientHeight * scaleY
      )
      const naturalMenuHeight = Math.max(
        menuRect.height,
        menu.scrollHeight * scaleY + borderHeight
      )
      const placement = createDocumentPopoverPlacement({
        anchorRect: rootRect,
        boundaryRect,
        popoverSize: {
          width: naturalMenuWidthRef.current,
          height: naturalMenuHeight
        },
        horizontalAlignment: 'end'
      })
      const next = {
        left: (placement.left - rootRect.left) / scaleX,
        top: (placement.top - rootRect.top) / scaleY,
        width: placement.width / scaleX,
        maxHeight: placement.maxHeight / scaleY,
        placement: placement.placement
      }
      setMenuPlacement((current) =>
        isSameSelectionAgentMenuPlacement(current, next) ? current : next
      )
    }

    measure()
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure)
    observer?.observe(root)
    observer?.observe(menu)
    observer?.observe(documentSurface)
    observer?.observe(previewStack)
    documentSurface.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      documentSurface.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [isOpen, selectionKey])

  useEffect(() => {
    if (!isOpen || !pendingMenuFocusRef.current) return
    pendingMenuFocusRef.current = false
    selectionAgentMenuButtons(menuRef.current)[0]?.focus({
      preventScroll: true
    })
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const close = (): void => setIsOpen(false)
    const closeOutside = (event: globalThis.PointerEvent): void => {
      if (
        event.target instanceof Node &&
        rootRef.current?.contains(event.target)
      ) return
      close()
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setIsOpen(false)
      triggerRef.current?.focus({ preventScroll: true })
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('blur', close)
    }
  }, [isOpen])

  const runSkill = (skillId: WorkspaceAgentSkillId): void => {
    setIsOpen(false)
    onAskAgent(skillId)
  }
  const menuStyle: CSSProperties = menuPlacement
    ? {
        left: `${menuPlacement.left}px`,
        right: 'auto',
        top: `${menuPlacement.top}px`,
        width: `${menuPlacement.width}px`,
        maxHeight: `${menuPlacement.maxHeight}px`,
        overflowY: 'auto'
      }
    : {
        opacity: 0,
        pointerEvents: 'none'
      }

  return (
    <span
      ref={rootRef}
      className="documentSelectionAgentControl"
      data-open={isOpen ? 'true' : undefined}
    >
      <button
        type="button"
        className="documentSelectionAgentPrimary"
        data-selection-action="askAgent"
        aria-label={t('selection.askAgent')}
        title={t('selection.askAgent')}
        onPointerDown={onPointerDown}
        onClick={() => onAskAgent()}
      >
        <IconSparkles size={15} stroke={1.7} />
      </button>
      <button
        ref={triggerRef}
        type="button"
        className="documentSelectionAgentDisclosure"
        data-selection-action="agentSkills"
        aria-label={t('selection.agentSkills')}
        title={t('selection.agentSkills')}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        onPointerDown={onPointerDown}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          event.stopPropagation()
          pendingMenuFocusRef.current = true
          setIsOpen(true)
        }}
        onClick={(event) => {
          if (!isOpen && event.detail === 0) {
            pendingMenuFocusRef.current = true
          }
          setIsOpen((current) => !current)
        }}
      >
        <IconChevronDown size={11} stroke={1.9} />
      </button>
      {isOpen ? (
        <span
          ref={menuRef}
          className="documentSelectionAgentMenu"
          data-placement={menuPlacement?.placement}
          role="menu"
          aria-label={t('selection.agentSkills')}
          style={menuStyle}
          onKeyDown={handleSelectionAgentMenuKeyDown}
        >
          <span className="documentSelectionAgentMenuHeading">
            <span>
              <IconSparkles size={13} stroke={1.7} aria-hidden="true" />
              <strong>{t('selection.agentSkillsTitle')}</strong>
            </span>
            <small>{t('agent.skillTarget.selection')}</small>
          </span>
          <span className="documentSelectionAgentMenuItems">
            {skills.map((skillId) => {
              const skill = getWorkspaceAgentSkill(skillId)
              return (
                <button
                  key={skillId}
                  type="button"
                  role="menuitem"
                  data-selection-agent-skill={skillId}
                  onPointerDown={onPointerDown}
                  onClick={() => runSkill(skillId)}
                >
                  <span aria-hidden="true">
                    <WorkspaceAgentSkillIcon name={skill.icon} size={15} />
                  </span>
                  <span>
                    <strong>{t(skill.titleKey)}</strong>
                    <small>{t(skill.descriptionKey)}</small>
                  </span>
                </button>
              )
            })}
          </span>
          <small className="documentSelectionAgentMenuHint">
            {t('selection.agentSkillsHint')}
          </small>
        </span>
      ) : null}
    </span>
  )
}

function readElementScale(clientSize: number, layoutSize: number): number {
  return layoutSize > 0 && clientSize > 0 ? clientSize / layoutSize : 1
}

function isSameSelectionAgentMenuPlacement(
  current: SelectionAgentMenuPlacement | null,
  next: SelectionAgentMenuPlacement
): boolean {
  return Boolean(
    current &&
    current.left === next.left &&
    current.top === next.top &&
    current.width === next.width &&
    current.maxHeight === next.maxHeight &&
    current.placement === next.placement
  )
}

export function createDocumentSelectionSkillRecommendations({
  context,
  selectedVisualStructure
}: {
  context: DocumentContext | null
  selectedVisualStructure: SelectedVisualStructure | null
}): WorkspaceAgentSkillId[] {
  if (selectedVisualStructure?.kind === 'table') {
    return ['clarify-table', 'summarize-content', 'improve-writing']
  }
  if (context?.kind === 'math') {
    return ['review-math-proof', 'summarize-content', 'typst-diagnostics']
  }
  if (
    selectedVisualStructure?.kind === 'mermaid' ||
    context?.kind === 'raw' ||
    context?.kind === 'mixed' ||
    context?.semanticSelection
  ) {
    return ['typst-diagnostics', 'summarize-content', 'improve-writing']
  }
  if (
    context?.kind === 'heading' ||
    context?.kind === 'bulletList' ||
    context?.kind === 'numberedList' ||
    context?.kind === 'termList'
  ) {
    return ['organize-notes', 'improve-writing', 'summarize-content']
  }
  return ['improve-writing', 'summarize-content', 'organize-notes']
}

function selectionAgentMenuButtons(
  menu: HTMLSpanElement | null
): HTMLButtonElement[] {
  return menu
    ? Array.from(menu.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)'
      ))
    : []
}

function handleSelectionAgentMenuKeyDown(
  event: KeyboardEvent<HTMLSpanElement>
): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  const buttons = selectionAgentMenuButtons(event.currentTarget)
  if (buttons.length === 0) return
  const currentIndex = buttons.indexOf(
    document.activeElement as HTMLButtonElement
  )
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? buttons.length - 1
      : event.key === 'ArrowDown'
        ? (currentIndex + 1 + buttons.length) % buttons.length
        : (currentIndex - 1 + buttons.length) % buttons.length
  buttons[nextIndex]?.focus({ preventScroll: true })
}
