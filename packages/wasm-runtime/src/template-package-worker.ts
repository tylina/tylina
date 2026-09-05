/// <reference lib="webworker" />
import { prepare_template_archive } from '../generated/tylina_tinymist.js'
import { loadCompilerAssets } from './compiler-assets'
import { loadAsset } from './asset-cache'
import type { PreparedTemplatePackage } from './template-package'

const worker = self as unknown as DedicatedWorkerGlobalScope
worker.onmessage = async ({ data }: MessageEvent<{ spec: string; namespace: string; name: string; version: string }>) => {
  let runtime: Awaited<ReturnType<typeof loadCompilerAssets>> | undefined
  try {
    if (data.namespace !== 'preview') throw new Error('This browser uses the Typst preview registry for templates')
    runtime = await loadCompilerAssets()
    const url = new URL(`${encodeURIComponent(data.name)}-${encodeURIComponent(data.version)}.tar.gz`, 'https://packages.typst.org/preview/').href
    let result: PreparedTemplatePackage | undefined
    await loadAsset({ url, maxBytes: 64 * 1024 * 1024,
      validate: (bytes) => { result = prepare_template_archive(data.spec, bytes) as PreparedTemplatePackage } })
    const transfers = [...result!.files, result!.manifest, ...(result!.documentation ? [result!.documentation] : [])]
    worker.postMessage({ result }, transfers.map((file) => file.bytes.buffer))
  } catch (error) {
    worker.postMessage({ error: error instanceof Error ? error.message : String(error) })
  } finally { runtime?.dispose() }
}
