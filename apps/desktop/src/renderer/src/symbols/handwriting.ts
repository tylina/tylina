import type { Detypify, DetypifySymbol } from 'detypify-service'

export type SymbolStroke = Array<[number, number]>

let recognizerPromise: Promise<Detypify> | null = null

export async function recognizeSymbolStrokes(
  strokes: SymbolStroke[],
  candidateCount = 24
): Promise<string[]> {
  if (strokes.length === 0) {
    return []
  }

  const recognizer = await loadRecognizer()
  const candidates = await recognizer.candidates(strokes, candidateCount)
  return uniqueCandidateNames(candidates)
}

export function uniqueCandidateNames(candidates: Pick<DetypifySymbol, 'names'>[]): string[] {
  return Array.from(new Set(candidates.flatMap((candidate) => candidate.names)))
}

async function loadRecognizer(): Promise<Detypify> {
  if (!recognizerPromise) {
    recognizerPromise = Promise.all([
      import('detypify-service'),
      import('./onnx-runtime-assets')
    ])
      .then(([{ Detypify, ortEnv }, { ortWasmSimdUrl, ortWasmUrl }]) => {
        ortEnv.wasm.numThreads = 1
        ortEnv.wasm.wasmPaths = {
          'ort-wasm.wasm': ortWasmUrl,
          'ort-wasm-simd.wasm': ortWasmSimdUrl
        }
        return Detypify.create()
      })
      .catch((error: unknown) => {
        recognizerPromise = null
        throw error
      })
  }
  return recognizerPromise
}
