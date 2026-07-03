import { useEffect, useState } from 'react'
import type { JSX } from 'react'

import {
  TYLINA_RENDERED_EVENT,
  applyRenderedSvgPages,
  createInitialEditorState,
  createRenderedEventDetail,
  emitRenderedEvent,
  markEditorCompileFailed,
  markEditorCompiling,
  setEditorMode,
  updateEditorSource,
  type EditorState,
  type Mode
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

  useEffect(() => {
    emitRenderedEvent(window, createRenderedEventDetail(editorState))
  }, [editorState])

  useEffect(() => {
    const documentIntelligence = window.tylina?.documentIntelligence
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
      .catch(() => {
        if (cancelled) {
          return
        }

        setEditorState((currentState) =>
          currentState.workspace.sourceRevision === sourceRevision
            ? markEditorCompileFailed(currentState)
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

      {editorState.mode === 'source' ? (
        <SourcePane
          source={editorState.source}
          onChange={(source) =>
            setEditorState((currentState) => updateEditorSource(currentState, source))
          }
        />
      ) : editorState.mode === 'split' ? (
        <div className="splitSurface">
          <SourcePane
            source={editorState.source}
            onChange={(source) =>
              setEditorState((currentState) => updateEditorSource(currentState, source))
            }
          />
          <PreviewPane
            lines={editorState.preview.lines}
            svgPages={editorState.preview.svgPages}
            previewKind={editorState.preview.kind}
          />
        </div>
      ) : (
        <PreviewPane
          lines={editorState.preview.lines}
          svgPages={editorState.preview.svgPages}
          previewKind={editorState.preview.kind}
        />
      )}
    </main>
  )
}

function SourcePane({
  source,
  onChange
}: {
  source: string
  onChange: (nextSource: string) => void
}): JSX.Element {
  return (
    <textarea
      className="sourcePane"
      spellCheck={false}
      value={source}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  )
}

function PreviewPane({
  lines,
  svgPages,
  previewKind
}: {
  lines: string[]
  svgPages: EditorState['preview']['svgPages']
  previewKind: 'scaffold' | 'typst'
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
              dangerouslySetInnerHTML={{ __html: page.svg }}
            />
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
