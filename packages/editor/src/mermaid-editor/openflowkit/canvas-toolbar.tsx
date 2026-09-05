import IconArrowBackUp from '@tabler/icons-react/dist/esm/icons/IconArrowBackUp.mjs'
import IconArrowForwardUp from '@tabler/icons-react/dist/esm/icons/IconArrowForwardUp.mjs'
import IconHandStop from '@tabler/icons-react/dist/esm/icons/IconHandStop.mjs'
import IconLayout from '@tabler/icons-react/dist/esm/icons/IconLayout.mjs'
import IconMaximize from '@tabler/icons-react/dist/esm/icons/IconMaximize.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconPointer from '@tabler/icons-react/dist/esm/icons/IconPointer.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconZoomIn from '@tabler/icons-react/dist/esm/icons/IconZoomIn.mjs'
import IconZoomOut from '@tabler/icons-react/dist/esm/icons/IconZoomOut.mjs'
import type { ComponentType, JSX } from 'react'

import { useI18n } from '../../app/locale'
import type { DiagramType, MermaidDirection } from './types'

const DIRECTIONS: MermaidDirection[] = ['TB', 'LR', 'BT', 'RL']

export function OpenFlowKitCanvasHeader({
  diagramType,
  direction,
  nodeCount,
  edgeCount,
  disabled,
  onDirectionChange
}: {
  diagramType: DiagramType
  direction: MermaidDirection
  nodeCount: number
  edgeCount: number
  disabled: boolean
  onDirectionChange(direction: MermaidDirection): void
}): JSX.Element {
  const { t } = useI18n()
  const hasDirection = diagramType === 'flowchart' || diagramType === 'stateDiagram'
  return (
    <div className="openFlowKitCanvasHeader">
      <div>
        <strong>{t(`mermaidEditor.family.${diagramType}`)}</strong>
        <span>{t('mermaidEditor.familySummary', { nodes: nodeCount, edges: edgeCount })}</span>
      </div>
      {hasDirection ? (
        <label>
          <span>{t('mermaidEditor.direction')}</span>
          <select
            value={direction}
            disabled={disabled}
            onChange={(event) => onDirectionChange(event.currentTarget.value as MermaidDirection)}
          >
            {DIRECTIONS.map((value) => (
              <option key={value} value={value}>
                {t(`mermaidEditor.direction.${value === 'TB' ? 'TD' : value}`)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  )
}

export function OpenFlowKitFloatingToolbar({
  mode,
  disabled,
  hasSelection,
  canUndo,
  canRedo,
  onModeChange,
  onAdd,
  onLayout,
  onUndo,
  onRedo,
  onDelete
}: {
  mode: 'select' | 'pan'
  disabled: boolean
  hasSelection: boolean
  canUndo: boolean
  canRedo: boolean
  onModeChange(mode: 'select' | 'pan'): void
  onAdd(): void
  onLayout(): void
  onUndo(): void
  onRedo(): void
  onDelete(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="openFlowKitFloatingToolbar" role="toolbar" aria-label={t('mermaidEditor.canvasTools')}>
      <ToolButton
        icon={IconPointer}
        action="select"
        label={t('mermaidEditor.selectMode')}
        active={mode === 'select'}
        disabled={disabled}
        onClick={() => onModeChange('select')}
      />
      <ToolButton
        icon={IconHandStop}
        action="pan"
        label={t('mermaidEditor.panMode')}
        active={mode === 'pan'}
        disabled={disabled}
        onClick={() => onModeChange('pan')}
      />
      <ToolbarDivider />
      <ToolButton icon={IconPlus} action="add" label={t('mermaidEditor.addNode')} disabled={disabled} onClick={onAdd} />
      <ToolButton icon={IconLayout} action="layout" label={t('mermaidEditor.autoLayout')} disabled={disabled} onClick={onLayout} />
      <ToolbarDivider />
      <ToolButton icon={IconArrowBackUp} action="undo" label={t('mermaidEditor.undo')} disabled={disabled || !canUndo} onClick={onUndo} />
      <ToolButton icon={IconArrowForwardUp} action="redo" label={t('mermaidEditor.redo')} disabled={disabled || !canRedo} onClick={onRedo} />
      <ToolButton icon={IconTrash} action="delete" label={t('mermaidEditor.deleteSelection')} disabled={disabled || !hasSelection} onClick={onDelete} />
    </div>
  )
}

export function OpenFlowKitNavigationControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onFit
}: {
  zoom: number
  onZoomIn(): void
  onZoomOut(): void
  onFit(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="openFlowKitNavigationControls" role="toolbar" aria-label={t('mermaidEditor.navigation')}>
      <ToolButton icon={IconZoomIn} label={t('mermaidEditor.zoomIn')} onClick={onZoomIn} />
      <span>{Math.round(zoom * 100)}%</span>
      <ToolButton icon={IconZoomOut} label={t('mermaidEditor.zoomOut')} onClick={onZoomOut} />
      <ToolbarDivider />
      <ToolButton icon={IconMaximize} label={t('mermaidEditor.fitView')} onClick={onFit} />
    </div>
  )
}

function ToolButton({
  icon: Icon,
  action,
  label,
  disabled = false,
  active = false,
  onClick
}: {
  icon: ComponentType<{ size?: number; stroke?: number }>
  action?: string
  label: string
  disabled?: boolean
  active?: boolean
  onClick(): void
}): JSX.Element {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      data-active={active ? 'true' : undefined}
      data-action={action}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={17} stroke={1.75} />
    </button>
  )
}

function ToolbarDivider(): JSX.Element {
  return <span className="openFlowKitToolbarDivider" aria-hidden="true" />
}
