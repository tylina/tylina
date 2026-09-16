import { useCallback, useEffect, useRef, useState } from 'react'

import type {
  ManagedSkillCommitArchiveRequest,
  ManagedSkillContentReview,
  ManagedSkillDescriptor,
  ManagedSkillInstallReview,
  ManagedSkillMutationRequest,
  ManagedSkillPrepareArchiveRequest,
  ManagedSkillsApi,
  ManagedSkillSetEnabledRequest,
  ManagedSkillSetTrustRequest
} from '@tylina/editor-host/managed-skills'
import { createManagedSkillKey } from '@tylina/editor-host/managed-skills'

export interface ManagedSkillSettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  skills: ManagedSkillDescriptor[]
  error: string | null
  refresh(): void
  review(request: ManagedSkillMutationRequest): Promise<ManagedSkillContentReview>
  prepare(request: ManagedSkillPrepareArchiveRequest): Promise<ManagedSkillInstallReview>
  commit(request: ManagedSkillCommitArchiveRequest): Promise<ManagedSkillDescriptor>
  setEnabled(request: ManagedSkillSetEnabledRequest): Promise<ManagedSkillDescriptor>
  setTrust(request: ManagedSkillSetTrustRequest): Promise<ManagedSkillDescriptor>
  remove(request: ManagedSkillMutationRequest): Promise<void>
}

export function useManagedSkillSettings({
  api,
  workspaceRootPath
}: {
  api?: ManagedSkillsApi
  workspaceRootPath: string
}): ManagedSkillSettingsState {
  const [state, setState] = useState<Pick<
    ManagedSkillSettingsState,
    'status' | 'skills' | 'error'
  >>({ status: 'idle', skills: [], error: null })
  const requestRef = useRef(0)
  const disposedRef = useRef(false)

  const refresh = useCallback(() => {
    if (disposedRef.current || !api || !workspaceRootPath) return
    const request = requestRef.current + 1
    requestRef.current = request
    setState((current) => ({ ...current, status: 'loading', error: null }))
    void api.list({ workspaceRootPath }).then((skills) => {
      if (disposedRef.current || requestRef.current !== request) return
      setState({ status: 'ready', skills, error: null })
    }).catch((error) => {
      if (disposedRef.current || requestRef.current !== request) return
      setState((current) => ({
        ...current,
        status: 'error',
        error: formatError(error)
      }))
    })
  }, [api, workspaceRootPath])

  useEffect(() => {
    disposedRef.current = false
    return () => {
      disposedRef.current = true
      requestRef.current += 1
    }
  }, [])

  useEffect(() => {
    requestRef.current += 1
    setState({ status: 'idle', skills: [], error: null })
  }, [api, workspaceRootPath])

  useEffect(() => {
    if (state.status === 'idle' && api && workspaceRootPath) refresh()
  }, [api, refresh, state.status, workspaceRootPath])

  useEffect(() => {
    if (!api || !workspaceRootPath) return
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [api, refresh, workspaceRootPath])

  const upsert = useCallback((skill: ManagedSkillDescriptor) => {
    if (disposedRef.current) return
    const key = createManagedSkillKey(skill)
    setState((current) => ({
      status: 'ready',
      error: null,
      skills: current.skills.some((item) => createManagedSkillKey(item) === key)
        ? current.skills.map((item) => createManagedSkillKey(item) === key ? skill : item)
        : [...current.skills, skill]
    }))
  }, [])

  const acceptMutation = useCallback((skill: ManagedSkillDescriptor) => {
    requestRef.current += 1
    upsert(skill)
    refresh()
  }, [refresh, upsert])

  const requireApi = (): ManagedSkillsApi => {
    if (!api) throw new Error('Managed Skills are unavailable in this host')
    return api
  }

  const reconcileMutation = async <T,>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation()
    } catch (error) {
      refresh()
      throw error
    }
  }

  return {
    ...state,
    refresh,
    review: (request) => requireApi().review(request),
    prepare: (request) => requireApi().prepareArchive(request),
    async commit(request) {
      const skill = await reconcileMutation(() => requireApi().commitArchive(request))
      acceptMutation(skill)
      return skill
    },
    async setEnabled(request) {
      const skill = await reconcileMutation(() => requireApi().setEnabled(request))
      acceptMutation(skill)
      return skill
    },
    async setTrust(request) {
      const skill = await reconcileMutation(() => requireApi().setTrust(request))
      acceptMutation(skill)
      return skill
    },
    async remove(request) {
      await reconcileMutation(() => requireApi().remove(request))
      if (disposedRef.current) return
      requestRef.current += 1
      setState((current) => ({
        status: 'ready',
        error: null,
        skills: current.skills.filter((skill) =>
          createManagedSkillKey(skill) !== createManagedSkillKey(request)
        )
      }))
      refresh()
    }
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
