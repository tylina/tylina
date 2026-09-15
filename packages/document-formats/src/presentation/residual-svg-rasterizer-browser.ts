/// <reference path="../vite-assets.d.ts" />

import { createResvgWasmRasterizer } from '@typ2pptx/core'
import wasmUrl from '@resvg/resvg-wasm/index_bg.wasm?url'

export const rasterizeResidualSvg = createResvgWasmRasterizer(wasmUrl)
