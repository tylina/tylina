import { createTinymistClient, createWorkerTransport } from '@tylina/document-intelligence/protocol'
export { licenseUrls as runtimeLicenseUrls } from '../generated/asset-urls.js'
export { createBrowserLanguageService } from './language-service'

export function createBrowserCompiler() {
  return createTinymistClient(createWorkerTransport(
    new Worker(new URL('./compiler-worker.ts', import.meta.url), { type: 'module', name: 'Tylina compiler' })
  ))
}
