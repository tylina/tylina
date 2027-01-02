import { parentPort } from 'node:worker_threads'
import { readFile } from 'node:fs/promises'
import init, { WasmCompiler, wasmUrl, manifestUrl } from '../../../packages/wasm-runtime/generated/asset-urls.js'

// A memory-only compiler. It cannot look up local or network packages, resolve
// filesystem paths, or run the native language server. Fonts are fixed assets.
await init({ module_or_path: await readFile(new URL(wasmUrl)) })
const compilers = { compiler: new WasmCompiler(), commands: new WasmCompiler() }
const fonts = await Promise.all(['LibertinusSerif-Regular.otf', 'LibertinusSerif-Bold.otf',
  'LibertinusSerif-Italic.otf', 'NewCMMath-Regular.otf', 'NotoSansSC-Variable.ttf'].map(
  name => readFile(new URL(`./fonts/${name}`, manifestUrl))))
for (const compiler of Object.values(compilers)) for (const font of fonts) compiler.add_font(font)
parentPort.on('message', ({ id, channel, payload }) => {
  try {
    const response = JSON.parse(compilers[channel].request(JSON.stringify({ ...payload, id })))
    const value = response.result ?? null
    if (response.error || Buffer.byteLength(JSON.stringify(value)) > 3 * 1024 * 1024) throw Error('Unavailable compiler result')
    parentPort.postMessage({ id, value })
  } catch { parentPort.postMessage({ id, failed: true }) }
})
