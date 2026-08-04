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
} from './tylina-mcp-templates'
import type {
  TylinaMcpAppControlClient
} from './tylina-mcp-app-control'

export interface TylinaMcpTemplateToolMethods {
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest
  ): Promise<TylinaMcpTemplateInspectionResult>
  materializeTemplate(
    request: TylinaMcpTemplateMaterializeRequest
  ): Promise<TylinaMcpTemplateMaterializationResult>
}

export type TylinaMcpTemplateToolAppControl = Partial<Pick<
  TylinaMcpAppControlClient,
  'listTemplates' | 'inspectTemplate' | 'materializeTemplate'
>>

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
    async listTemplates(request) {
      if (appControl?.listTemplates) return appControl.listTemplates(request)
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

    async inspectTemplate(request) {
      if (appControl?.inspectTemplate) return appControl.inspectTemplate(request)
      if (!inspectTemplate) {
        return {
          available: false,
          spec: request.spec,
          error: 'Tylina template inspection is unavailable'
        }
      }
      return inspectTylinaMcpTemplate({ inspectTemplate, request })
    },

    async materializeTemplate(request) {
      if (appControl?.materializeTemplate) {
        return appControl.materializeTemplate(request)
      }
      return {
        available: false,
        spec: request.spec,
        error: 'Tylina template materialization is unavailable'
      }
    }
  }
}
