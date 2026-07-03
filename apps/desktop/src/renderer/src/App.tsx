import { useMemo, useState } from 'react'
import type { JSX } from 'react'

type Mode = 'document' | 'source' | 'split'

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

const initialSource = `= Tylina

This is the desktop-first scaffold.

The next implementation step is a Tinymist-backed sidecar provider for real Typst compile, preview, diagnostics, and click-to-source.
`

export function App(): JSX.Element {
  const [mode, setMode] = useState<Mode>('document')
  const [source, setSource] = useState(initialSource)

  const previewLines = useMemo(
    () =>
      source
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    [source]
  )

  return (
    <main className={`app mode-${mode}`}>
      <button
        className="modeButton"
        type="button"
        title={`Current mode: ${mode}. Click to switch.`}
        aria-label={`Switch editor mode. Current mode: ${mode}.`}
        onClick={() => setMode(nextMode[mode])}
      >
        {modeIcon[mode]}
      </button>

      {mode === 'source' ? (
        <SourcePane source={source} onChange={setSource} />
      ) : mode === 'split' ? (
        <div className="splitSurface">
          <SourcePane source={source} onChange={setSource} />
          <PreviewPane lines={previewLines} />
        </div>
      ) : (
        <PreviewPane lines={previewLines} />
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

function PreviewPane({ lines }: { lines: string[] }): JSX.Element {
  return (
    <section className="documentSurface" aria-label="Document preview">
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
    </section>
  )
}
