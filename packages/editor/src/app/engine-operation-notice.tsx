import { useEffect, useRef, useState } from 'react'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import { engineOperationLabel } from '@tylina/editor-host/engine-operation-label'
import type { SlowEngineOperation } from '@tylina/editor-host/engine-operations'
import { useEditorHost } from './editor-host'
import { useI18n } from './locale'
import './engine-operation-notice.css'

const empty: readonly SlowEngineOperation[] = []
export function EngineOperationNotice() {
  const api = useEditorHost()?.engineOperations
  const [operations, setOperations] = useState(empty)
  useEffect(() => {
    if (!api) { setOperations(empty); return }
    const changed = () => setOperations(api.getSnapshot())
    const unsubscribe = api.subscribe(changed)
    changed()
    return unsubscribe
  }, [api])
  const { t } = useI18n()
  const previousFocus = useRef<HTMLElement | null>(null)
  if (!operations.length) return null
  return <aside className="engineOperationNotice" aria-label={t('engine.working')}>
    {operations.map((operation) => {
      const label = t(engineOperationLabel(operation))
      const progress = operation.progress
      const cancel = t('engine.cancel')
      return <div key={operation.id} className="engineOperationRow" data-testid="engine-operation">
        <IconLoader2 size={15} className="engineOperationSpinner" aria-hidden="true" />
        <span role="status">{label}{progress?.total !== undefined && progress.phase !== 'files'
          ? <small className="engineOperationCount">{progress.completed}/{progress.total}</small> : null}</span>
        <button type="button" aria-label={cancel} title={t('engine.cancelDetail')}
          onFocus={(event) => {
            if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.parentElement?.parentElement?.contains(event.relatedTarget)) {
              previousFocus.current = event.relatedTarget
            }
          }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            if (document.activeElement === event.currentTarget && previousFocus.current?.isConnected) {
              previousFocus.current.focus({ preventScroll: true })
            }
            api?.cancel(operation.id)
          }}><IconX size={15} aria-hidden="true" /></button>
      </div>
    })}
  </aside>
}
