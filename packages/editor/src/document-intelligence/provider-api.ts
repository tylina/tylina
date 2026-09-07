import { unwrapEngineCancellation } from '@tylina/editor-host/engine-cancellation-ipc'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createWorkspaceProviderInput } from '../editor/state'

type DocumentIntelligenceApi = TylinaApi['documentIntelligence']

const providerApiByRawApi = new WeakMap<
  DocumentIntelligenceApi,
  DocumentIntelligenceApi
>()

export function createDocumentIntelligenceProviderApi(
  api: DocumentIntelligenceApi | undefined
): DocumentIntelligenceApi | undefined {
  if (!api) return undefined
  const cached = providerApiByRawApi.get(api)
  if (cached) return cached

  const methods = new Map<PropertyKey, (...args: unknown[]) => unknown>()
  const providerApi = new Proxy(Object.create(null) as DocumentIntelligenceApi, {
    get(_target, property) {
      const value = Reflect.get(api, property, api)
      if (typeof value !== 'function') return value
      const cachedMethod = methods.get(property)
      if (cachedMethod) return cachedMethod
      const method = (...args: unknown[]): unknown => {
        const [request, ...rest] = args
        const providerRequest = isWorkspaceRequest(request)
          ? {
              ...request,
              workspace: createWorkspaceProviderInput(request.workspace)
            }
          : request
        const result: unknown = Reflect.apply(value, api, [providerRequest, ...rest])
        return result instanceof Promise ? result.then(unwrapEngineCancellation) : result
      }
      methods.set(property, method)
      return method
    }
  })
  providerApiByRawApi.set(api, providerApi)
  return providerApi
}

function isWorkspaceRequest(
  value: unknown
): value is { workspace: WorkspaceState } & Record<string, unknown> {
  if (!value || typeof value !== 'object' || !('workspace' in value)) {
    return false
  }
  const workspace = value.workspace
  return Boolean(
    workspace &&
    typeof workspace === 'object' &&
    'rootPath' in workspace &&
    'mainFilePath' in workspace &&
    'files' in workspace &&
    'resources' in workspace
  )
}
