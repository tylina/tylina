export interface VisualPresentationPage {
  pageIndex: number
  width: number
  height: number
  pngBase64: string
}

/** Convert an exact Tinymist PNG page into physical slide geometry. */
export function createVisualPresentationPage({
  pageIndex,
  pngBase64,
  ppi
}: {
  pageIndex: number
  pngBase64: string
  ppi: number
}): VisualPresentationPage {
  if (!Number.isSafeInteger(pageIndex) || pageIndex < 0) {
    throw new Error('Tinymist returned an invalid PNG page index')
  }
  if (!Number.isFinite(ppi) || ppi <= 0) {
    throw new Error('PPTX image resolution must be positive')
  }
  const header = decodePngHeader(pngBase64)
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width === 0 || height === 0) {
    throw new Error('Tinymist returned empty PNG page data')
  }
  return {
    pageIndex,
    width: width * 72 / ppi,
    height: height * 72 / ppi,
    pngBase64
  }
}

function decodePngHeader(base64: string): Uint8Array<ArrayBuffer> {
  let binary: string
  try {
    binary = globalThis.atob(base64.slice(0, 40))
  } catch {
    throw new Error('Tinymist returned invalid PNG page data')
  }
  const header = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  if (
    header.length < 24 ||
    ![137, 80, 78, 71, 13, 10, 26, 10]
      .every((byte, index) => header[index] === byte)
  ) {
    throw new Error('Tinymist returned invalid PNG page data')
  }
  return header
}
