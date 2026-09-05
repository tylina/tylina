import { useEffect } from 'react'

import type { ApplicationLifecycleApi } from '@tylina/editor-host/application-lifecycle'

export function useApplicationLifecycle({
  api,
  ready,
  prepareClose,
  saveWorkspace,
  openTypstPath
}: {
  api: ApplicationLifecycleApi | undefined
  ready: boolean
  prepareClose(): Promise<boolean>
  saveWorkspace(): Promise<boolean>
  openTypstPath(path: string): void
}): void {
  useEffect(() => {
    return api?.onSave?.(saveWorkspace)
  }, [api, saveWorkspace])

  useEffect(() => {
    if (!api) return
    return api.onBeforeClose(prepareClose)
  }, [api, prepareClose])

  useEffect(() => {
    if (!api) return
    return api.onOpenTypstPath(openTypstPath)
  }, [api, openTypstPath])

  useEffect(() => {
    if (api && ready) api.readyForOpenTypstPaths()
  }, [api, ready])
}
