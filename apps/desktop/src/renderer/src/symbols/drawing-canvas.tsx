import { useEffect, useRef } from 'react'
import type { JSX, PointerEvent as ReactPointerEvent } from 'react'
import IconEraser from '@tabler/icons-react/dist/esm/icons/IconEraser.mjs'

import type { SymbolStroke } from './handwriting'
import { useI18n } from '../app/locale'

interface PointerSample {
  clientX: number
  clientY: number
}

interface CoalescedPointerSample extends PointerSample {
  getCoalescedEvents?: () => PointerSample[]
}

export function SymbolDrawingCanvas({
  strokes,
  onChange
}: {
  strokes: SymbolStroke[]
  onChange: (strokes: SymbolStroke[]) => void
}): JSX.Element {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const activeStrokeRef = useRef<SymbolStroke | null>(null)
  const completedStrokesRef = useRef<SymbolStroke[]>(strokes)
  const drawFrameRef = useRef(0)

  useEffect(() => {
    if (activeStrokeRef.current) {
      return
    }
    completedStrokesRef.current = strokes
    const canvas = canvasRef.current
    if (canvas) {
      drawStrokes(canvas, strokes)
    }
  }, [strokes])

  useEffect(() => () => window.cancelAnimationFrame(drawFrameRef.current), [])

  const scheduleDraw = (): void => {
    window.cancelAnimationFrame(drawFrameRef.current)
    drawFrameRef.current = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current
      const activeStroke = activeStrokeRef.current
      if (canvas) {
        drawStrokes(canvas, activeStroke
          ? [...completedStrokesRef.current, activeStroke]
          : completedStrokesRef.current)
      }
    })
  }

  const appendSamples = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const stroke = activeStrokeRef.current
    if (!stroke) {
      return
    }
    const canvas = event.currentTarget
    const points = collectPointerPoints({
      bounds: canvas.getBoundingClientRect(),
      canvasSize: { width: canvas.width, height: canvas.height },
      event: event.nativeEvent
    })
    for (const point of points) {
      const previous = stroke[stroke.length - 1]
      if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) >= 0.35) {
        stroke.push(point)
      }
    }
    scheduleDraw()
  }

  const finishStroke = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (activePointerIdRef.current !== event.pointerId || !activeStrokeRef.current) {
      return
    }
    appendSamples(event)
    window.cancelAnimationFrame(drawFrameRef.current)
    const nextStrokes = [...completedStrokesRef.current, activeStrokeRef.current]
    completedStrokesRef.current = nextStrokes
    activeStrokeRef.current = null
    activePointerIdRef.current = null
    drawStrokes(event.currentTarget, nextStrokes)
    onChange(nextStrokes)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <div className="symbolDrawingPanel">
      <div className="symbolDrawingHeader">
        <div>
          <strong>{t('symbol.drawTitle')}</strong>
          <span>{t('symbol.drawDetail')}</span>
        </div>
        <button
          type="button"
          className="symbolIconButton"
          disabled={strokes.length === 0 && !activeStrokeRef.current}
          title={t('symbol.clearDrawing')}
          aria-label={t('symbol.clearDrawing')}
          onClick={() => {
            window.cancelAnimationFrame(drawFrameRef.current)
            activePointerIdRef.current = null
            activeStrokeRef.current = null
            completedStrokesRef.current = []
            const canvas = canvasRef.current
            if (canvas) {
              drawStrokes(canvas, [])
            }
            onChange([])
          }}
        >
          <IconEraser size={16} stroke={1.7} />
        </button>
      </div>
      <canvas
        ref={canvasRef}
        className="symbolDrawingCanvas"
        width={320}
        height={320}
        aria-label={t('symbol.handwritingCanvas')}
        onPointerDown={(event) => {
          if (activePointerIdRef.current !== null) {
            return
          }
          event.currentTarget.setPointerCapture(event.pointerId)
          activePointerIdRef.current = event.pointerId
          completedStrokesRef.current = strokes
          activeStrokeRef.current = collectPointerPoints({
            bounds: event.currentTarget.getBoundingClientRect(),
            canvasSize: { width: event.currentTarget.width, height: event.currentTarget.height },
            event: event.nativeEvent
          })
          scheduleDraw()
        }}
        onPointerMove={(event) => {
          if (activePointerIdRef.current === event.pointerId) {
            appendSamples(event)
          }
        }}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      />
    </div>
  )
}

export function collectPointerPoints({
  bounds,
  canvasSize,
  event
}: {
  bounds: { left: number; top: number; width: number; height: number }
  canvasSize: { width: number; height: number }
  event: CoalescedPointerSample
}): SymbolStroke {
  const coalescedSamples = event.getCoalescedEvents?.()
  const samples = coalescedSamples && coalescedSamples.length > 0
    ? coalescedSamples
    : [event]
  return samples.map((sample) => [
    ((sample.clientX - bounds.left) / Math.max(bounds.width, 1)) * canvasSize.width,
    ((sample.clientY - bounds.top) / Math.max(bounds.height, 1)) * canvasSize.height
  ])
}

function drawStrokes(canvas: HTMLCanvasElement, strokes: SymbolStroke[]): void {
  const context = canvas.getContext('2d')
  if (!context) {
    return
  }

  context.clearRect(0, 0, canvas.width, canvas.height)
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.lineWidth = 6
  context.strokeStyle = '#20242b'

  for (const stroke of strokes) {
    if (stroke.length === 0) {
      continue
    }
    context.beginPath()
    context.moveTo(stroke[0][0], stroke[0][1])
    if (stroke.length === 1) {
      context.lineTo(stroke[0][0] + 0.1, stroke[0][1] + 0.1)
    } else {
      for (let index = 1; index < stroke.length - 1; index += 1) {
        const point = stroke[index]
        const next = stroke[index + 1]
        context.quadraticCurveTo(
          point[0],
          point[1],
          (point[0] + next[0]) / 2,
          (point[1] + next[1]) / 2
        )
      }
      const last = stroke[stroke.length - 1]
      context.lineTo(last[0], last[1])
    }
    context.stroke()
  }
}
