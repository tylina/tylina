/** Load the pinned physical CommonJS build without exposing a runtime path to callers. */
export async function loadNodeTesseractModule(
  modulePath: string
): Promise<typeof import('tesseract.js')> {
  const nodeModule = ['node', 'module'].join(':')
  const { createRequire } = await import(/* @vite-ignore */ nodeModule) as typeof import('node:module')
  return createRequire(import.meta.url)(modulePath) as typeof import('tesseract.js')
}
