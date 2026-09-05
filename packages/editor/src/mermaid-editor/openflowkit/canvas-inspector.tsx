import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconLayoutAlignBottom from '@tabler/icons-react/dist/esm/icons/IconLayoutAlignBottom.mjs'
import IconLayoutAlignCenter from '@tabler/icons-react/dist/esm/icons/IconLayoutAlignCenter.mjs'
import IconLayoutAlignLeft from '@tabler/icons-react/dist/esm/icons/IconLayoutAlignLeft.mjs'
import IconLayoutAlignMiddle from '@tabler/icons-react/dist/esm/icons/IconLayoutAlignMiddle.mjs'
import IconLayoutAlignRight from '@tabler/icons-react/dist/esm/icons/IconLayoutAlignRight.mjs'
import IconLayoutAlignTop from '@tabler/icons-react/dist/esm/icons/IconLayoutAlignTop.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import { useEffect, useRef, useState, type JSX, type ReactNode, type RefObject } from 'react'

import { useI18n } from '../../app/locale'
import {
  createDefaultErField,
  normalizeErFields
} from './entity-fields'
import type { OpenFlowKitAlignment } from './canvas-geometry'
import type { OpenFlowKitDiagram } from './model'
import { CLASS_RELATION_TOKENS, ER_RELATION_TOKENS } from './relations'
import type { EdgeData, ErField, FlowEdge, FlowNode, NodeData } from './types'

const FLOWCHART_SHAPES: NonNullable<NodeData['shape']>[] = [
  'rectangle', 'rounded', 'capsule', 'diamond', 'hexagon',
  'cylinder', 'ellipse', 'parallelogram', 'circle'
]

export function OpenFlowKitInspector({
  diagram,
  selectedNodeIds,
  selectedEdgeId,
  disabled,
  focusVersion,
  onSelectNode,
  onNodeChange,
  onNodeRename,
  onEdgeChange,
  onDuplicate,
  onDelete,
  onAlign,
  onDistribute
}: {
  diagram: OpenFlowKitDiagram
  selectedNodeIds: readonly string[]
  selectedEdgeId: string | null
  disabled: boolean
  focusVersion: number
  onSelectNode(nodeId: string): void
  onNodeChange(nodeId: string, updates: Partial<NodeData>): void
  onNodeRename(nodeId: string, nextId: string): void
  onEdgeChange(edgeId: string, updates: {
    source?: string
    target?: string
    label?: string
    data?: Partial<EdgeData>
  }): void
  onDuplicate(): void
  onDelete(): void
  onAlign(alignment: OpenFlowKitAlignment): void
  onDistribute(direction: 'horizontal' | 'vertical'): void
}): JSX.Element {
  const { t } = useI18n()
  const selectedNodes = diagram.nodes.filter((node) => selectedNodeIds.includes(node.id))
  const selectedNode = selectedNodes.length === 1 ? selectedNodes[0] : null
  const selectedEdge = selectedEdgeId
    ? diagram.edges.find((edge) => edge.id === selectedEdgeId) ?? null
    : null
  return (
    <aside className="openFlowKitInspector" aria-label={t('mermaidEditor.inspector')}>
      <header>
        <div>
          <strong>{selectedNodes.length > 1
            ? t('mermaidEditor.bulkEdit')
            : selectedEdge ? t('mermaidEditor.connectionProperties')
              : selectedNode ? t('mermaidEditor.nodeProperties')
                : t('mermaidEditor.inspector')}</strong>
          <span>{selectedNodes.length > 1
            ? t('mermaidEditor.itemsSelected', { count: selectedNodes.length })
            : selectedEdge?.id ?? selectedNode?.id ?? t('mermaidEditor.nothingSelected')}</span>
        </div>
      </header>
      <div className="openFlowKitInspectorBody">
        {selectedNodes.length > 1 ? (
          <BulkProperties
            count={selectedNodes.length}
            disabled={disabled}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onAlign={onAlign}
            onDistribute={onDistribute}
          />
        ) : selectedNode ? (
          <NodeProperties
            diagram={diagram}
            node={selectedNode}
            disabled={disabled}
            focusVersion={focusVersion}
            onChange={(updates) => onNodeChange(selectedNode.id, updates)}
            onRename={(nextId) => onNodeRename(selectedNode.id, nextId)}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        ) : selectedEdge ? (
          <EdgeProperties
            diagram={diagram}
            edge={selectedEdge}
            disabled={disabled}
            focusVersion={focusVersion}
            onChange={(updates) => onEdgeChange(selectedEdge.id, updates)}
            onDelete={onDelete}
          />
        ) : (
          <NodeNavigator diagram={diagram} onSelectNode={onSelectNode} />
        )}
      </div>
    </aside>
  )
}

function NodeNavigator({
  diagram,
  onSelectNode
}: {
  diagram: OpenFlowKitDiagram
  onSelectNode(nodeId: string): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <section className="openFlowKitNodeNavigator">
      <p>{t('mermaidEditor.selectHint')}</p>
      <h3>{t('mermaidEditor.nodes')}</h3>
      <div>
        {diagram.nodes.map((node) => (
          <button key={node.id} type="button" onClick={() => onSelectNode(node.id)}>
            <span>{String(node.data.label || node.id)}</span>
            <small>{node.type?.replaceAll('_', ' ') || 'node'}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

function NodeProperties({
  diagram,
  node,
  disabled,
  focusVersion,
  onChange,
  onRename,
  onDuplicate,
  onDelete
}: {
  diagram: OpenFlowKitDiagram
  node: FlowNode
  disabled: boolean
  focusVersion: number
  onChange(updates: Partial<NodeData>): void
  onRename(nextId: string): void
  onDuplicate(): void
  onDelete(): void
}): JSX.Element {
  const { t } = useI18n()
  const labelRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (focusVersion > 0) labelRef.current?.focus({ preventScroll: true })
  }, [focusVersion])
  const identifierIsLabel = diagram.diagramType === 'classDiagram' ||
    diagram.diagramType === 'erDiagram'
  const identifierIsCanonical = diagram.diagramType !== 'journey' &&
    diagram.diagramType !== 'mindmap'
  return (
    <>
      <PropertySection title={t('mermaidEditor.content')}>
        {identifierIsCanonical ? (
          <IdentifierField
            key={node.id}
            label={t('mermaidEditor.identifier')}
            value={node.id}
            disabled={disabled}
            onCommit={onRename}
          />
        ) : null}
        {!identifierIsLabel ? (
          <TextField
            inputRef={labelRef}
            label={t('mermaidEditor.label')}
            value={String(node.data.label ?? '')}
            disabled={disabled}
            onChange={(label) => onChange({ label })}
          />
        ) : null}
        <FamilyNodeFields diagram={diagram} node={node} disabled={disabled} onChange={onChange} />
      </PropertySection>
      <PropertyActions>
        <button type="button" disabled={disabled} onClick={onDuplicate}>
          <IconCopyPlus size={15} /> {t('mermaidEditor.duplicateNodes')}
        </button>
        <button className="isDanger" type="button" disabled={disabled || diagram.nodes.length <= 1} onClick={onDelete}>
          <IconTrash size={15} /> {t('mermaidEditor.deleteSelection')}
        </button>
      </PropertyActions>
    </>
  )
}

function FamilyNodeFields({
  diagram,
  node,
  disabled,
  onChange
}: {
  diagram: OpenFlowKitDiagram
  node: FlowNode
  disabled: boolean
  onChange(updates: Partial<NodeData>): void
}): JSX.Element | null {
  const { t } = useI18n()
  if (diagram.diagramType === 'flowchart') {
    return (
      <SelectField
        label={t('mermaidEditor.shape')}
        value={node.data.shape ?? 'rectangle'}
        options={FLOWCHART_SHAPES.map((shape) => ({
          value: shape,
          label: t(`mermaidEditor.shape.${shape}`)
        }))}
        disabled={disabled}
        onChange={(shape) => onChange({ shape: shape as NonNullable<NodeData['shape']> })}
      />
    )
  }
  if (diagram.diagramType === 'classDiagram') {
    return (
      <>
        <TextField label={t('mermaidEditor.stereotype')} value={node.data.classStereotype ?? ''} disabled={disabled} onChange={(classStereotype) => onChange({ classStereotype })} />
        <LinesField label={t('mermaidEditor.attributes')} value={node.data.classAttributes ?? []} disabled={disabled} onChange={(classAttributes) => onChange({ classAttributes })} />
        <LinesField label={t('mermaidEditor.methods')} value={node.data.classMethods ?? []} disabled={disabled} onChange={(classMethods) => onChange({ classMethods })} />
      </>
    )
  }
  if (diagram.diagramType === 'erDiagram') {
    return <ErFieldsEditor values={node.data.erFields} disabled={disabled} onChange={(erFields) => onChange({ erFields })} />
  }
  if (diagram.diagramType === 'journey') {
    return (
      <>
        <TextField label={t('mermaidEditor.journeyTitle')} value={node.data.journeyTitle ?? ''} disabled={disabled} onChange={(journeyTitle) => onChange({ journeyTitle })} />
        <TextField label={t('mermaidEditor.section')} value={node.data.journeySection ?? ''} disabled={disabled} onChange={(journeySection) => onChange({ journeySection })} />
        <TextField label={t('mermaidEditor.task')} value={node.data.journeyTask ?? ''} disabled={disabled} onChange={(journeyTask) => onChange({ journeyTask, label: journeyTask })} />
        <TextField label={t('mermaidEditor.actor')} value={node.data.journeyActor ?? ''} disabled={disabled} onChange={(journeyActor) => onChange({ journeyActor })} />
        <NumberField label={t('mermaidEditor.score')} value={node.data.journeyScore ?? 3} min={0} max={5} disabled={disabled} onChange={(journeyScore) => onChange({ journeyScore })} />
      </>
    )
  }
  if (diagram.diagramType === 'mindmap') {
    return (
      <>
        <SelectField
          label={t('mermaidEditor.wrapper')}
          value={node.data.mindmapWrapper ?? ''}
          options={[
            { value: '', label: t('mermaidEditor.wrapper.none') },
            ...(['double-circle', 'double-square', 'stadium', 'subroutine', 'square', 'rounded', 'hexagon'] as const)
              .map((value) => ({ value, label: t(`mermaidEditor.wrapper.${value}`) }))
          ]}
          disabled={disabled}
          onChange={(mindmapWrapper) => onChange({
            mindmapWrapper: mindmapWrapper
              ? mindmapWrapper as NonNullable<NodeData['mindmapWrapper']>
              : undefined
          })}
        />
        <SelectField
          label={t('mermaidEditor.side')}
          value={node.data.mindmapSide ?? ''}
          options={[
            { value: '', label: t('mermaidEditor.auto') },
            { value: 'left', label: t('mermaidEditor.left') },
            { value: 'right', label: t('mermaidEditor.right') }
          ]}
          disabled={disabled}
          onChange={(mindmapSide) => onChange({
            mindmapSide: mindmapSide ? mindmapSide as 'left' | 'right' : undefined
          })}
        />
      </>
    )
  }
  if (diagram.diagramType === 'architecture') {
    const boundaries = diagram.nodes.filter((candidate) => (
      candidate.id !== node.id && candidate.data.archResourceType === 'group'
    ))
    return (
      <>
        <SelectField
          label={t('mermaidEditor.resourceType')}
          value={node.data.archResourceType ?? 'service'}
          options={['service', 'group', 'junction'].map((value) => ({ value, label: value }))}
          disabled={disabled}
          onChange={(archResourceType) => onChange({ archResourceType })}
        />
        <TextField label={t('mermaidEditor.provider')} value={node.data.archProvider ?? ''} disabled={disabled} onChange={(archProvider) => onChange({ archProvider })} />
        <SelectField
          label={t('mermaidEditor.boundary')}
          value={node.data.archBoundaryId ?? ''}
          options={[
            { value: '', label: t('mermaidEditor.none') },
            ...boundaries.map((boundary) => ({ value: boundary.id, label: String(boundary.data.label || boundary.id) }))
          ]}
          disabled={disabled}
          onChange={(archBoundaryId) => onChange({ archBoundaryId: archBoundaryId || undefined })}
        />
      </>
    )
  }
  if (diagram.diagramType === 'sequence') {
    if (node.type === 'sequence_note') {
      return (
        <>
          <SelectField
            label={t('mermaidEditor.notePosition')}
            value={node.data.seqNotePosition ?? 'over'}
            options={['over', 'left', 'right'].map((value) => ({ value, label: value }))}
            disabled={disabled}
            onChange={(seqNotePosition) => onChange({ seqNotePosition: seqNotePosition as 'over' | 'left' | 'right' })}
          />
          <SelectField
            label={t('mermaidEditor.noteTarget')}
            value={node.data.seqNoteTarget ?? ''}
            options={diagram.nodes.filter((candidate) => candidate.type === 'sequence_participant')
              .map((candidate) => ({ value: candidate.id, label: String(candidate.data.label || candidate.id) }))}
            disabled={disabled}
            onChange={(seqNoteTarget) => onChange({ seqNoteTarget })}
          />
        </>
      )
    }
    return (
      <SelectField
        label={t('mermaidEditor.participantType')}
        value={node.data.seqParticipantKind ?? 'participant'}
        options={[
          { value: 'participant', label: t('mermaidEditor.participant') },
          { value: 'actor', label: t('mermaidEditor.actor') }
        ]}
        disabled={disabled}
        onChange={(seqParticipantKind) => onChange({ seqParticipantKind: seqParticipantKind as 'participant' | 'actor' })}
      />
    )
  }
  return null
}

function EdgeProperties({
  diagram,
  edge,
  disabled,
  focusVersion,
  onChange,
  onDelete
}: {
  diagram: OpenFlowKitDiagram
  edge: FlowEdge
  disabled: boolean
  focusVersion: number
  onChange(updates: { source?: string; target?: string; label?: string; data?: Partial<EdgeData> }): void
  onDelete(): void
}): JSX.Element {
  const { t } = useI18n()
  const labelRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (focusVersion > 0) labelRef.current?.focus({ preventScroll: true })
  }, [focusVersion])
  const nodes = diagram.nodes.map((node) => ({ value: node.id, label: String(node.data.label || node.id) }))
  const supportsLabel = diagram.diagramType !== 'architecture' && diagram.diagramType !== 'mindmap'
  return (
    <>
      <PropertySection title={t('mermaidEditor.connectionProperties')}>
        <SelectField label={t('mermaidEditor.from')} value={edge.source} options={nodes} disabled={disabled} onChange={(source) => onChange({ source })} />
        <SelectField label={t('mermaidEditor.to')} value={edge.target} options={nodes} disabled={disabled} onChange={(target) => onChange({ target })} />
        {supportsLabel ? (
          <TextField inputRef={labelRef} label={t('mermaidEditor.label')} value={typeof edge.label === 'string' ? edge.label : ''} disabled={disabled} onChange={(label) => onChange({ label })} />
        ) : null}
        {diagram.diagramType === 'classDiagram' ? (
          <SelectField label={t('mermaidEditor.relation')} value={edge.data?.classRelation ?? '-->'} options={CLASS_RELATION_TOKENS.map((value) => ({ value, label: value }))} disabled={disabled} onChange={(classRelation) => onChange({ data: { classRelation: classRelation as NonNullable<EdgeData['classRelation']> } })} />
        ) : null}
        {diagram.diagramType === 'erDiagram' ? (
          <SelectField label={t('mermaidEditor.cardinality')} value={edge.data?.erRelation ?? '||--||'} options={ER_RELATION_TOKENS.map((value) => ({ value, label: value }))} disabled={disabled} onChange={(erRelation) => onChange({ data: { erRelation: erRelation as NonNullable<EdgeData['erRelation']> } })} />
        ) : null}
        {diagram.diagramType === 'sequence' ? (
          <SelectField label={t('mermaidEditor.messageType')} value={edge.data?.seqMessageKind ?? 'sync'} options={['sync', 'async', 'return', 'destroy'].map((value) => ({ value, label: value }))} disabled={disabled} onChange={(seqMessageKind) => onChange({ data: { seqMessageKind: seqMessageKind as NonNullable<EdgeData['seqMessageKind']> } })} />
        ) : null}
        {diagram.diagramType === 'architecture' ? (
          <SelectField label={t('mermaidEditor.direction')} value={edge.data?.archDirection ?? '-->'} options={['-->', '<--', '<-->'].map((value) => ({ value, label: value }))} disabled={disabled} onChange={(archDirection) => onChange({ data: { archDirection: archDirection as NonNullable<EdgeData['archDirection']> } })} />
        ) : null}
      </PropertySection>
      <PropertyActions>
        <button className="isDanger" type="button" disabled={disabled} onClick={onDelete}>
          <IconTrash size={15} /> {t('mermaidEditor.deleteConnection')}
        </button>
      </PropertyActions>
    </>
  )
}

function BulkProperties({
  count,
  disabled,
  onDuplicate,
  onDelete,
  onAlign,
  onDistribute
}: {
  count: number
  disabled: boolean
  onDuplicate(): void
  onDelete(): void
  onAlign(alignment: OpenFlowKitAlignment): void
  onDistribute(direction: 'horizontal' | 'vertical'): void
}): JSX.Element {
  const { t } = useI18n()
  const alignments: Array<[OpenFlowKitAlignment, typeof IconLayoutAlignLeft, string]> = [
    ['left', IconLayoutAlignLeft, t('mermaidEditor.alignLeft')],
    ['center', IconLayoutAlignCenter, t('mermaidEditor.alignCenter')],
    ['right', IconLayoutAlignRight, t('mermaidEditor.alignRight')],
    ['top', IconLayoutAlignTop, t('mermaidEditor.alignTop')],
    ['middle', IconLayoutAlignMiddle, t('mermaidEditor.alignMiddle')],
    ['bottom', IconLayoutAlignBottom, t('mermaidEditor.alignBottom')]
  ]
  return (
    <>
      <PropertySection title={t('mermaidEditor.align')}>
        <div className="openFlowKitAlignGrid">
          {alignments.map(([alignment, Icon, label]) => (
            <button key={alignment} type="button" title={label} disabled={disabled} onClick={() => onAlign(alignment)}>
              <Icon size={17} />
            </button>
          ))}
        </div>
        <button className="openFlowKitWideAction" type="button" disabled={disabled || count < 3} onClick={() => onDistribute('horizontal')}>{t('mermaidEditor.distributeHorizontal')}</button>
        <button className="openFlowKitWideAction" type="button" disabled={disabled || count < 3} onClick={() => onDistribute('vertical')}>{t('mermaidEditor.distributeVertical')}</button>
      </PropertySection>
      <PropertyActions>
        <button type="button" disabled={disabled} onClick={onDuplicate}><IconCopyPlus size={15} /> {t('mermaidEditor.duplicateNodes')}</button>
        <button className="isDanger" type="button" disabled={disabled} onClick={onDelete}><IconTrash size={15} /> {t('mermaidEditor.deleteSelection')}</button>
      </PropertyActions>
    </>
  )
}

function ErFieldsEditor({
  values,
  disabled,
  onChange
}: {
  values: NodeData['erFields']
  disabled: boolean
  onChange(fields: ErField[]): void
}): JSX.Element {
  const { t } = useI18n()
  const fields = normalizeErFields(values)
  const update = (index: number, updates: Partial<ErField>): void => {
    onChange(fields.map((field, fieldIndex) => fieldIndex === index ? { ...field, ...updates } : field))
  }
  return (
    <div className="openFlowKitErFields">
      <div className="openFlowKitFieldHeading">
        <span>{t('mermaidEditor.fields')}</span>
        <button type="button" disabled={disabled} onClick={() => onChange([...fields, createDefaultErField()])}>
          <IconPlus size={14} /> {t('mermaidEditor.addField')}
        </button>
      </div>
      {fields.map((field, index) => (
        <div className="openFlowKitErField" key={`${index}-${field.name}`}>
          <input aria-label={t('mermaidEditor.fieldName')} value={field.name} disabled={disabled} placeholder={t('mermaidEditor.fieldName')} onChange={(event) => update(index, { name: event.currentTarget.value })} />
          <input aria-label={t('mermaidEditor.fieldType')} value={field.dataType} disabled={disabled} placeholder={t('mermaidEditor.fieldType')} onChange={(event) => update(index, { dataType: event.currentTarget.value })} />
          <label><input type="checkbox" checked={field.isPrimaryKey} disabled={disabled} onChange={(event) => update(index, { isPrimaryKey: event.currentTarget.checked })} />PK</label>
          <label><input type="checkbox" checked={field.isForeignKey} disabled={disabled} onChange={(event) => update(index, { isForeignKey: event.currentTarget.checked })} />FK</label>
          <button type="button" aria-label={t('mermaidEditor.removeField')} disabled={disabled} onClick={() => onChange(fields.filter((_, fieldIndex) => fieldIndex !== index))}><IconTrash size={14} /></button>
        </div>
      ))}
    </div>
  )
}

function PropertySection({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return <section className="openFlowKitPropertySection"><h3>{title}</h3>{children}</section>
}

function PropertyActions({ children }: { children: ReactNode }): JSX.Element {
  return <div className="openFlowKitPropertyActions">{children}</div>
}

function TextField({
  inputRef,
  label,
  value,
  disabled,
  onChange
}: {
  inputRef?: RefObject<HTMLInputElement | null>
  label: string
  value: string
  disabled: boolean
  onChange(value: string): void
}): JSX.Element {
  return <label className="openFlowKitField"><span>{label}</span><input ref={inputRef} aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)} /></label>
}

function IdentifierField({
  label,
  value,
  disabled,
  onCommit
}: {
  label: string
  value: string
  disabled: boolean
  onCommit(value: string): void
}): JSX.Element {
  const [draft, setDraft] = useState(value)
  const commit = (): void => {
    const next = draft.trim()
    if (next && next !== value) onCommit(next)
    else setDraft(value)
  }
  return (
    <label className="openFlowKitField">
      <span>{label}</span>
      <input
        aria-label={label}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
            event.currentTarget.blur()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setDraft(value)
            event.currentTarget.blur()
          }
        }}
      />
    </label>
  )
}

function NumberField({ label, value, min, max, disabled, onChange }: { label: string; value: number; min: number; max: number; disabled: boolean; onChange(value: number): void }): JSX.Element {
  return <label className="openFlowKitField"><span>{label}</span><input type="number" value={value} min={min} max={max} disabled={disabled} onChange={(event) => onChange(Number(event.currentTarget.value))} /></label>
}

function LinesField({ label, value, disabled, onChange }: { label: string; value: string[]; disabled: boolean; onChange(value: string[]): void }): JSX.Element {
  return <label className="openFlowKitField"><span>{label}</span><textarea value={value.join('\n')} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value.split('\n'))} /></label>
}

function SelectField({ label, value, options, disabled, onChange }: { label: string; value: string; options: Array<{ value: string; label: string }>; disabled: boolean; onChange(value: string): void }): JSX.Element {
  return <label className="openFlowKitField"><span>{label}</span><select value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
}
