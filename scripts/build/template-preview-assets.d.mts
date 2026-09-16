interface PreviewServer {
  middlewares: {
    use(handler: (
      request: { url?: string },
      response: {
        statusCode: number
        setHeader(name: string, value: string): unknown
        end(data?: Uint8Array): unknown
      },
      next: (error?: unknown) => void
    ) => void): unknown
  }
}

interface PreviewPluginContext {
  addWatchFile(path: string): void
  emitFile(asset: { type: 'asset'; fileName: string; source: Uint8Array }): string
}

export interface TemplatePreviewPlugin {
  name: string
  configureServer(server: PreviewServer): void
  buildStart(this: Pick<PreviewPluginContext, 'addWatchFile'>): Promise<void>
  watchChange(): void
  generateBundle(this: Pick<PreviewPluginContext, 'emitFile'>): Promise<void>
}

export declare function bundledTemplatePreviewAssets(rootPath: string): TemplatePreviewPlugin
