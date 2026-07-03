import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'

import { resolveSourceRangeForHit as resolveHitWithProvider } from '@tylina/document-intelligence'

import {
  TYLINA_RENDERED_EVENT,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createPagePointFromClientPoint,
  createPageOverlayPoint,
  createInitialEditorState,
  createRenderedEventDetail,
  createRenderedHitForPagePoint,
  createCompileErrorSummary,
  createSourceSelectionForRange,
  emitRenderedEvent,
  markEditorCompileFailed,
  markEditorCompiling,
  setEditorMode,
  updateEditorSource,
  type EditorState,
  type Mode,
  type SourceSelection
} from './editor-state'

const nextMode: Record<Mode, Mode> = {
  document: 'source',
  source: 'split',
  split: 'document'
}

const modeIcon: Record<Mode, string> = {
  document: 'D',
  source: '{}',
  split: '||'
}

export function App(): JSX.Element {
  const [editorState, setEditorState] = useState<EditorState>(() => createInitialEditorState())
  const documentIntelligence = window.tylina?.documentIntelligence
  const sourceSelection = createSourceSelectionForRange({
    source: editorState.source,
    mainFilePath: editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })

  useEffect(() => {
    emitRenderedEvent(window, createRenderedEventDetail(editorState))
  }, [editorState])

  useEffect(() => {
    if (!documentIntelligence) {
      return
    }

    const workspace = editorState.workspace
    const sourceRevision = workspace.sourceRevision
    let cancelled = false

    setEditorState((currentState) =>
      currentState.workspace.sourceRevision === sourceRevision
        ? markEditorCompiling(currentState)
        : currentState
    )

    void documentIntelligence
      .compileToSvgPages({ workspace })
      .then((pages) => {
        if (cancelled) {
          return
        }

        setEditorState((currentState) =>
          currentState.workspace.sourceRevision === sourceRevision
            ? applyRenderedSvgPages(currentState, pages)
            : currentState
        )
      })
      .catch((error) => {
        if (cancelled) {
          return
        }

        setEditorState((currentState) =>
          currentState.workspace.sourceRevision === sourceRevision
            ? markEditorCompileFailed(currentState, createCompileErrorSummary(error))
            : currentState
        )
      })

    return () => {
      cancelled = true
    }
  }, [editorState.workspace.sourceRevision])

  return (
    <main
      className={`app mode-${editorState.mode}`}
      data-testid="tylina-root"
      data-preview-kind={editorState.preview.kind}
      data-compile-status={editorState.compileStatus}
      data-rendered-event={TYLINA_RENDERED_EVENT}
    >
      <button
        className="modeButton"
        type="button"
        title={`Current mode: ${editorState.mode}. Click to switch.`}
        aria-label={`Switch editor mode. Current mode: ${editorState.mode}.`}
        onClick={() =>
          setEditorState((currentState) =>
            setEditorMode(currentState, nextMode[currentState.mode])
          )
        }
      >
        {modeIcon[editorState.mode]}
      </button>

      {editorState.compileStatus === 'failed' && editorState.compileError ? (
        <div className="compileNotice" data-testid="compile-notice" role="status">
          <strong>Compile failed</strong>
          <span>{editorState.compileError}</span>
        </div>
      ) : null}

      {editorState.mode === 'source' ? (
        <SourcePane
          source={editorState.source}
          sourceSelection={sourceSelection}
          onChange={(source) =>
            setEditorState((currentState) => updateEditorSource(currentState, source))
          }
        />
      ) : editorState.mode === 'split' ? (
        <div className="splitSurface">
          <SourcePane
            source={editorState.source}
            sourceSelection={sourceSelection}
            onChange={(source) =>
              setEditorState((currentState) => updateEditorSource(currentState, source))
            }
          />
          <PreviewPane
            lines={editorState.preview.lines}
            svgPages={editorState.preview.svgPages}
            selectedRenderedPositions={editorState.selectedRenderedPositions}
            previewKind={editorState.preview.kind}
            onPagePoint={documentIntelligence ? handlePreviewPagePoint : undefined}
          />
        </div>
      ) : (
        <PreviewPane
          lines={editorState.preview.lines}
          svgPages={editorState.preview.svgPages}
          selectedRenderedPositions={editorState.selectedRenderedPositions}
          previewKind={editorState.preview.kind}
          onPagePoint={documentIntelligence ? handlePreviewPagePoint : undefined}
        />
      )}
    </main>
  )

  function handlePreviewPagePoint({
    pageIndex,
    pagePoint
  }: {
    pageIndex: number
    pagePoint: { x: number; y: number }
  }): void {
    if (!documentIntelligence) {
      return
    }

    const sourceState = editorState
    const hit = createRenderedHitForPagePoint(sourceState, { pageIndex, pagePoint })

    void resolveHitWithProvider({
      provider: {
        resolveSourceRangeForHit(providerHit) {
          return documentIntelligence.resolveSourceRangeForHit({
            workspace: sourceState.workspace,
            hit: providerHit
          })
        }
      },
      hit,
      currentRenderGeneration: sourceState.workspace.renderGeneration,
      currentSourceRevision: sourceState.workspace.sourceRevision
    })
      .then((resolution) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== hit.renderGeneration ||
            currentState.workspace.sourceRevision !== hit.sourceRevision
          ) {
            return currentState
          }

          if (resolution.status === 'resolved') {
            void documentIntelligence
              .renderedPositionsForSourceOffset({
                workspace: sourceState.workspace,
                filePath: resolution.range.filePath,
                offset: resolution.range.start.offset
              })
              .then((positions) => {
                setEditorState((positionState) => {
                  if (
                    positionState.workspace.renderGeneration !== hit.renderGeneration ||
                    positionState.workspace.sourceRevision !== hit.sourceRevision ||
                    !isSameSourceRange(positionState.selectedSourceRange, resolution.range)
                  ) {
                    return positionState
                  }

                  return applySelectedRenderedPositions(positionState, positions)
                })
              })
              .catch(() => undefined)

            return applySelectedSourceRange(currentState, resolution.range)
          }

          if (resolution.status === 'no-hit') {
            return applySelectedSourceRange(currentState, null)
          }

          return currentState
        })
      })
      .catch(() => undefined)
  }
}

function isSameSourceRange(
  left: EditorState['selectedSourceRange'],
  right: NonNullable<EditorState['selectedSourceRange']>
): boolean {
  return (
    left?.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
  )
}

function SourcePane({
  source,
  sourceSelection,
  onChange
}: {
  source: string
  sourceSelection: SourceSelection | null
  onChange: (nextSource: string) => void
}): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!sourceSelection) {
      return
    }

    const textarea = textareaRef.current
    if (!textarea) {
      return
    }

    textarea.focus()
    textarea.setSelectionRange(sourceSelection.start, sourceSelection.end)
  }, [sourceSelection?.start, sourceSelection?.end])

  return (
    <textarea
      className="sourcePane"
      ref={textareaRef}
      spellCheck={false}
      value={source}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  )
}

function PreviewPane({
  lines,
  svgPages,
  selectedRenderedPositions,
  previewKind,
  onPagePoint
}: {
  lines: string[]
  svgPages: EditorState['preview']['svgPages']
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  previewKind: 'scaffold' | 'typst'
  onPagePoint?: (hit: { pageIndex: number; pagePoint: { x: number; y: number } }) => void
}): JSX.Element {
  return (
    <section
      className="documentSurface"
      aria-label="Document preview"
      data-testid="document-preview"
      data-preview-kind={previewKind}
    >
      {previewKind === 'typst'
        ? svgPages.map((page) => (
            <article
              className="typstPage"
              data-page-index={page.pageIndex}
              key={page.pageIndex}
              style={{ width: page.pageSize.width }}
              onPointerDown={(event) => {
                if (event.button !== 0 || !onPagePoint) {
                  return
                }

                const rect = event.currentTarget.getBoundingClientRect()
                onPagePoint({
                  pageIndex: page.pageIndex,
                  pagePoint: createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })
                })
              }}
            >
              <div className="typstPageSvg" dangerouslySetInnerHTML={{ __html: page.svg }} />
              {selectedRenderedPositions
                .filter((position) => position.pageIndex === page.pageIndex)
                .map((position, index) => {
                  const overlayPoint = createPageOverlayPoint({
                    pagePoint: position,
                    pageSize: page.pageSize
                  })

                  return (
                    <span
                      aria-hidden="true"
                      className="sourceCaret"
                      data-testid="source-caret"
                      key={`${position.pageIndex}-${position.x}-${position.y}-${index}`}
                      style={{
                        left: `${overlayPoint.leftPercent}%`,
                        top: `${overlayPoint.topPercent}%`
                      }}
                    />
                  )
                })}
            </article>
          ))
        : (
            <article className="page">
              {lines.map((line, index) => {
                if (line.startsWith('=')) {
                  const depth = line.match(/^=+/)?.[0].length ?? 1
                  const text = line.replace(/^=+\s*/, '')
                  const Heading = depth > 1 ? 'h2' : 'h1'
                  return <Heading key={`${index}-${line}`}>{text}</Heading>
                }

                if (line.startsWith('- ')) {
                  return <p key={`${index}-${line}`}>• {line.slice(2)}</p>
                }

                return <p key={`${index}-${line}`}>{line}</p>
              })}
            </article>
          )}
    </section>
  )
}
