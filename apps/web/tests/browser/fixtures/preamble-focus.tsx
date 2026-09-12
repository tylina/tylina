import '@vitejs/plugin-react/preamble'
import { useLayoutEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { DocumentPreambleArea } from '../../../../../packages/editor/src/document/preamble-area/ui'
import { DocumentPreambleInputModel } from '../../../../../packages/editor/src/document/preamble-area/input-model'
import { createSourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import { createSourceRangeForSelection } from '../../../../../packages/editor/src/editor/state'

/** Real Monaco and React commit ordering, isolated from provider latency. */
export function mountPreamble() {
  const value = '\nBody.'
  const selection = { start: 0, end: 0 }
  const input = new DocumentPreambleInputModel(value, 1, selection, () => undefined)
  const container = document.body.appendChild(document.createElement('div'))
  container.style.cssText = 'width: 800px; height: 300px'
  const root = createRoot(container)
  const context = createSourceLensLanguageContext({
    document: { uri: 'file:///workspace/main.typ', filePath: '/workspace/main.typ',
      languageId: 'typst', version: 1, text: value },
    sessionId: 1, replaceRange: { start: 0, end: value.length },
    value, selection, version: 2
  })
  const commitFocus: boolean[] = []
  const render = (active: boolean, focusRequest: number) => flushSync(() => root.render(
    <AfterCommit onCommit={() => commitFocus.push(container.contains(document.activeElement) &&
      document.activeElement?.getAttribute('role') === 'textbox')}>
      <DocumentPreambleArea inputModel={input} value={input.model.getValue()} sessionId={1}
        languageContext={context} sourceSelection={input.readInitialSelection()}
        range={createSourceRangeForSelection({ source: input.model.getValue(),
          mainFilePath: '/workspace/main.typ', selection: { start: 0, end: input.readEnd() } })!}
        diagnosticMarkers={[]} languageServiceSession={null} active={active} focusRequest={focusRequest}
        onActivate={(selection) => input.setSelection(selection)}
        onChange={() => undefined} onCancel={() => undefined} onExitToDocument={() => undefined} />
    </AfterCommit>
  ))
  render(true, 1)
  return {
    focus: () => [...commitFocus],
    text: () => input.model.getValue(),
    deactivate: () => render(false, 1),
    activate: () => render(true, 2),
    dispose: () => { flushSync(() => root.unmount()); input.dispose(); container.remove() }
  }
}

function AfterCommit({ children, onCommit }: { children: ReactNode; onCommit(): void }) {
  useLayoutEffect(onCommit, [onCommit])
  return children
}
