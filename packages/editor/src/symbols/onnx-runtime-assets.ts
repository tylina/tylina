// The pinned ONNX version does not export its WASM files as package subpaths.
import ortWasmSimdUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd.wasm?url'
import ortWasmUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm.wasm?url'

export { ortWasmSimdUrl, ortWasmUrl }
