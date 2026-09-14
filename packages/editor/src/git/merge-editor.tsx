import { useEffect, useRef } from 'react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { useEditorHost } from '../app/editor-host'
import { useEffectiveEditorTypography } from '../app/typography'
import { MonacoWorkspaceTextModelFactory } from '../editor/source-repository/monaco-text-model'
import { createWorkspaceSourceLanguageId } from '../editor/source-repository/source-language'
import { configureMonaco, getTylinaMonacoTheme } from '../source-editor/monaco/typst-config'

/** An isolated merge draft: no canonical repository, LSP registration or autosave. */
export default function MergeEditor({ path, initial, label, onChange, disabled }: {
  path: string; initial: string; label: string; onChange(text: string): void; disabled: boolean
}) {
  const host = useEditorHost()
  const { preferences: typography } = useEffectiveEditorTypography(host?.editorSettings)
  const container = useRef<HTMLDivElement>(null), editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const initialRef = useRef(initial), change = useRef(onChange)
  change.current = onChange
  useEffect(() => {
    configureMonaco()
    const uri = `inmemory://tylina-git/${crypto.randomUUID()}`
    const model = new MonacoWorkspaceTextModelFactory(createWorkspaceSourceLanguageId(path))
      .createModel({ filePath: path, uri, contents: initialRef.current })
    const view = monaco.editor.create(container.current!, { model: model.model, theme: getTylinaMonacoTheme(),
      ariaLabel: label, automaticLayout: true, minimap: { enabled: false },
      fontFamily: typography.sourceFontFamily, fontSize: typography.sourceFontSize,
      scrollBeyondLastLine: false, wordWrap: 'on', fixedOverflowWidgets: false, contextmenu: false,
      unicodeHighlight: { invisibleCharacters: false, ambiguousCharacters: false } })
    editor.current = view
    const stop = model.onDidChangeContent(() => change.current(model.getValue()))
    view.focus()
    return () => { stop.dispose(); view.dispose(); model.dispose(); editor.current = null }
  }, [label, path])
  useEffect(() => { editor.current?.updateOptions({ fontFamily: typography.sourceFontFamily, fontSize: typography.sourceFontSize }) },
    [typography.sourceFontFamily, typography.sourceFontSize])
  useEffect(() => { editor.current?.updateOptions({ readOnly: disabled }) }, [disabled])
  return <div className="gitMergeEditor" ref={container} />
}
