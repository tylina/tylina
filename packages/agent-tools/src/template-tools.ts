import {
  inspectTylinaMcpTemplate,
  listTylinaMcpTemplates,
  type InspectTemplate,
  type LoadTemplateCatalog,
  type TylinaMcpTemplateInspectRequest,
  type TylinaMcpTemplateInspectionResult,
  type TylinaMcpTemplateListRequest,
  type TylinaMcpTemplateListResult,
  type TylinaMcpTemplateMaterializationResult,
  type TylinaMcpTemplateMaterializeRequest
} from './templates'

export interface TylinaMcpTemplateToolMethods {
  listTemplates(
    request: TylinaMcpTemplateListRequest, signal?: AbortSignal
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest, signal?: AbortSignal
  ): Promise<TylinaMcpTemplateInspectionResult>
  materializeTemplate(
    request: TylinaMcpTemplateMaterializeRequest, signal?: AbortSignal
  ): Promise<TylinaMcpTemplateMaterializationResult>
}

export type TylinaMcpTemplateToolAppControl = Partial<TylinaMcpTemplateToolMethods>

export function createTylinaMcpTemplateToolMethods({
  appControl,
  loadTemplateCatalog,
  inspectTemplate
}: {
  appControl?: TylinaMcpTemplateToolAppControl
  loadTemplateCatalog?: LoadTemplateCatalog
  inspectTemplate?: InspectTemplate
}): TylinaMcpTemplateToolMethods {
  return {
    async listTemplates(request, signal) {
      signal?.throwIfAborted()
      if (appControl?.listTemplates) return appControl.listTemplates(request, signal)
      if (!loadTemplateCatalog) {
        return {
          available: false,
          source: 'tylina-template-registry',
          sourceUrl: 'https://packages.typst.org/preview/index.json',
          error: 'Tylina template registry is unavailable'
        }
      }
      return listTylinaMcpTemplates({ loadCatalog: loadTemplateCatalog, request })
    },

    async inspectTemplate(request, signal) {
      signal?.throwIfAborted()
      if (appControl?.inspectTemplate) return appControl.inspectTemplate(request, signal)
      if (!inspectTemplate) {
        return {
          available: false,
          spec: request.spec,
          error: 'Tylina template inspection is unavailable'
        }
      }
      return inspectTylinaMcpTemplate({ inspectTemplate, request })
    },

    async materializeTemplate(request, signal) {
      signal?.throwIfAborted()
      if (appControl?.materializeTemplate) {
        return appControl.materializeTemplate(request, signal)
      }
      return {
        available: false,
        spec: request.spec,
        error: 'Tylina template materialization is unavailable'
      }
    }
  }
}
