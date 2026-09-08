import { createDocumentIntelligenceProviderApi } from '../document-intelligence/provider-api'
import { useEffect, useMemo, useState } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'
import { useEditorHost } from '../app/editor-host'
import { useI18n } from '../app/locale'
import { createTypstFontStyleSetting } from './model'

/** Render using Typst's real font selection, including workspace bytes and fallback glyphs. */
export function FontSample({ family, workspace }: { family: string; workspace: WorkspaceState }) {
  const { t } = useI18n()
  const compile = createDocumentIntelligenceProviderApi(useEditorHost()?.documentIntelligence)?.compileToSvgPages
  const [sample, setSample] = useState('Typography 字体排版 0123456789')
  const scope = useMemo(() => ({ family, sample, root: workspace.rootPath,
    main: workspace.mainFilePath, resources: workspace.resources }),
  [family, sample, workspace.rootPath, workspace.mainFilePath, workspace.resources])
  const [result, setPreview] = useState<{ scope?: typeof scope; svg?: string; error?: string }>({})
  // A new label must never describe the previous family's image, even before effects run.
  const preview = result.scope === scope ? result : {}
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let cancelled = false
    setPreview({})
    if (!compile) return
    const timer = setTimeout(() => {
      const source = '#set page(width: 420pt, height: auto, margin: 14pt)\n'
        + createTypstFontStyleSetting(family) + '\n#set text(size: 24pt)\n#text(' + JSON.stringify(sample) + ')'
      const path = workspace.mainFilePath
      void compile({ workspace: { ...workspace, sourceRevision: workspace.sourceRevision + 1,
        files: { ...workspace.files, [path]: { path, contents: source } } } })
        .then((pages) => { if (!cancelled) setPreview({ scope, svg: pages[0]?.svg }) })
        .catch((error: unknown) => { if (!cancelled) setPreview({ scope, error: error instanceof Error ? error.message : String(error) }) })
    }, 120)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [compile, scope, retry])

  return <div className="fontBrowserSample">
    <label>
      <span>{t('font.sampleLabel')}</span>
      <input value={sample} maxLength={160} onChange={(event) => setSample(event.currentTarget.value)} />
    </label>
    {preview.svg
      ? <img alt={t('font.previewAlt', { family })} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}`} />
      : <div>
        <p role="status" className={preview.error ? 'isError' : undefined}>
          {preview.error ? t('font.previewFailed', { error: preview.error }) : t(compile ? 'font.previewLoading' : 'common.notReady')}
        </p>
        {preview.error ? <button type="button" onClick={() => setRetry((attempt) => attempt + 1)}>
          {t('common.retry')}
        </button> : null}
      </div>}
  </div>
}
