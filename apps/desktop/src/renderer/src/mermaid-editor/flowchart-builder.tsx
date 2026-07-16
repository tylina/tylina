import { IconArrowRight, IconPlus, IconTrash } from '@tabler/icons-react'
import { useEffect, useRef, type JSX } from 'react'

import { useI18n } from '../app/locale'
import {
  appendMermaidFlowchartEdge,
  appendMermaidFlowchartNode,
  removeMermaidFlowchartNode,
  type MermaidFlowchartDirection,
  type MermaidFlowchartModel,
  type MermaidFlowchartNodeShape
} from './flowchart-model'

const DIRECTIONS: MermaidFlowchartDirection[] = ['TD', 'LR', 'BT', 'RL']
const NODE_SHAPES: MermaidFlowchartNodeShape[] = [
  'rectangle',
  'rounded',
  'diamond',
  'circle'
]

export function MermaidFlowchartBuilder({
  model,
  disabled,
  onChange
}: {
  model: MermaidFlowchartModel
  disabled: boolean
  onChange(model: MermaidFlowchartModel): void
}): JSX.Element {
  const { t } = useI18n()
  const firstNodeInputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!disabled) firstNodeInputRef.current?.focus({ preventScroll: true })
  }, [disabled])

  return (
    <div className="mermaidFlowchartBuilder">
      <div className="mermaidFlowchartToolbar">
        <label>
          <span>{t('mermaidEditor.direction')}</span>
          <select
            value={model.direction}
            disabled={disabled}
            onChange={(event) => onChange({
              ...model,
              direction: event.currentTarget.value as MermaidFlowchartDirection
            })}
          >
            {DIRECTIONS.map((direction) => (
              <option key={direction} value={direction}>
                {t(`mermaidEditor.direction.${direction}`)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(appendMermaidFlowchartNode(model))}
        >
          <IconPlus size={14} />
          {t('mermaidEditor.addNode')}
        </button>
      </div>

      <section className="mermaidFlowchartSection">
        <h3>{t('mermaidEditor.nodes')}</h3>
        <div className="mermaidFlowchartNodeList">
          {model.nodes.map((node) => (
            <div className="mermaidFlowchartNode" key={node.id}>
              <span className="mermaidFlowchartNodeId">N{node.id}</span>
              <input
                ref={node.id === model.nodes[0]?.id ? firstNodeInputRef : undefined}
                aria-label={t('mermaidEditor.nodeLabel', { node: node.id })}
                value={node.label}
                disabled={disabled}
                onChange={(event) => onChange({
                  ...model,
                  nodes: model.nodes.map((candidate) => candidate.id === node.id
                    ? { ...candidate, label: event.currentTarget.value }
                    : candidate)
                })}
              />
              <select
                aria-label={t('mermaidEditor.nodeShape', { node: node.id })}
                value={node.shape}
                disabled={disabled}
                onChange={(event) => onChange({
                  ...model,
                  nodes: model.nodes.map((candidate) => candidate.id === node.id
                    ? {
                        ...candidate,
                        shape: event.currentTarget.value as MermaidFlowchartNodeShape
                      }
                    : candidate)
                })}
              >
                {NODE_SHAPES.map((shape) => (
                  <option key={shape} value={shape}>{t(`mermaidEditor.shape.${shape}`)}</option>
                ))}
              </select>
              <button
                type="button"
                aria-label={t('mermaidEditor.removeNode', { node: node.id })}
                disabled={disabled || model.nodes.length <= 1}
                onClick={() => onChange(removeMermaidFlowchartNode(model, node.id))}
              >
                <IconTrash size={14} />
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="mermaidFlowchartSection mermaidFlowchartEdges">
        <header>
          <h3>{t('mermaidEditor.connections')}</h3>
          <button
            type="button"
            disabled={disabled || model.nodes.length < 2}
            onClick={() => onChange(appendMermaidFlowchartEdge(model))}
          >
            <IconPlus size={14} />
            {t('mermaidEditor.addConnection')}
          </button>
        </header>
        <div className="mermaidFlowchartEdgeList">
          {model.edges.length === 0 ? (
            <p>{t('mermaidEditor.noConnections')}</p>
          ) : model.edges.map((edge) => (
            <div className="mermaidFlowchartEdge" key={edge.id}>
              <select
                aria-label={t('mermaidEditor.connectionFrom', { connection: edge.id })}
                value={edge.from}
                disabled={disabled}
                onChange={(event) => onChange({
                  ...model,
                  edges: model.edges.map((candidate) => candidate.id === edge.id
                    ? { ...candidate, from: Number(event.currentTarget.value) }
                    : candidate)
                })}
              >
                {model.nodes.map((node) => (
                  <option key={node.id} value={node.id}>N{node.id} · {node.label}</option>
                ))}
              </select>
              <IconArrowRight size={15} aria-hidden="true" />
              <select
                aria-label={t('mermaidEditor.connectionTo', { connection: edge.id })}
                value={edge.to}
                disabled={disabled}
                onChange={(event) => onChange({
                  ...model,
                  edges: model.edges.map((candidate) => candidate.id === edge.id
                    ? { ...candidate, to: Number(event.currentTarget.value) }
                    : candidate)
                })}
              >
                {model.nodes.map((node) => (
                  <option key={node.id} value={node.id}>N{node.id} · {node.label}</option>
                ))}
              </select>
              <input
                aria-label={t('mermaidEditor.connectionLabel', { connection: edge.id })}
                placeholder={t('mermaidEditor.connectionLabelPlaceholder')}
                value={edge.label}
                disabled={disabled}
                onChange={(event) => onChange({
                  ...model,
                  edges: model.edges.map((candidate) => candidate.id === edge.id
                    ? { ...candidate, label: event.currentTarget.value }
                    : candidate)
                })}
              />
              <button
                type="button"
                aria-label={t('mermaidEditor.removeConnection', { connection: edge.id })}
                disabled={disabled}
                onClick={() => onChange({
                  ...model,
                  edges: model.edges.filter((candidate) => candidate.id !== edge.id)
                })}
              >
                <IconTrash size={14} />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
