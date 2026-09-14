import { unzipSync } from 'fflate'

const PACKAGE_ROOT = new URL('https://ooxml.invalid/package/')
const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
const MAX_ENTRY_BYTES = 16 * 1024 * 1024
const MAX_EXPANDED_BYTES = 64 * 1024 * 1024
const MAX_ENTRIES = 4_096

export class OfficeArchive {
  readonly #files: Map<string, Uint8Array<ArrayBuffer>>

  constructor(bytes: Uint8Array<ArrayBuffer>) {
    if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
      throw new Error('The source archive exceeds the 32 MB input budget')
    }
    let count = 0
    let expandedBytes = 0
    const canonicalNames = new Set<string>()
    const files = unzipSync(bytes, {
      filter(entry) {
        if (entry.name.endsWith('/')) return false
        count += 1
        if (count > MAX_ENTRIES) throw new Error('The source archive exceeds 4096 entries')
        if (
          !Number.isSafeInteger(entry.originalSize) ||
          entry.originalSize < 0 ||
          entry.originalSize > MAX_ENTRY_BYTES
        ) {
          throw new Error('A source archive entry exceeds the 16 MB expanded byte budget')
        }
        expandedBytes += entry.originalSize
        if (expandedBytes > MAX_EXPANDED_BYTES) {
          throw new Error('The expanded source archive exceeds the 64 MB byte budget')
        }
        const name = canonicalPartName(entry.name)
        if (canonicalNames.has(name)) {
          throw new Error('The source archive contains duplicate canonical part names')
        }
        canonicalNames.add(name)
        return true
      }
    })
    let actualExpandedBytes = 0
    this.#files = new Map(Object.entries(files).map(([name, value]) => {
      if (value.byteLength > MAX_ENTRY_BYTES) {
        throw new Error('A source archive entry exceeds the 16 MB expanded byte budget')
      }
      actualExpandedBytes += value.byteLength
      if (actualExpandedBytes > MAX_EXPANDED_BYTES) {
        throw new Error('The expanded source archive exceeds the 64 MB byte budget')
      }
      return [canonicalPartName(name), value as Uint8Array<ArrayBuffer>]
    }))
  }

  has(partName: string): boolean {
    return this.#files.has(canonicalPartName(partName))
  }

  read(partName: string): Uint8Array<ArrayBuffer> {
    const canonical = canonicalPartName(partName)
    const bytes = this.#files.get(canonical)
    if (!bytes) throw new Error(`The source archive is missing required part: ${canonical}`)
    return bytes
  }

  readText(partName: string): string {
    const canonical = canonicalPartName(partName)
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
        .decode(this.read(canonical))
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error(`The source archive part is not valid UTF-8 XML: ${canonical}`)
      }
      throw error
    }
  }

  readOptionalText(partName: string): string | null {
    return this.has(partName) ? this.readText(partName) : null
  }
}

export function canonicalPartName(partName: string): string {
  if (!partName || partName.includes('\0')) {
    throw new Error('The source archive contains an invalid part name')
  }
  const resolved = new URL(partName, PACKAGE_ROOT)
  if (
    resolved.origin !== PACKAGE_ROOT.origin ||
    !resolved.pathname.startsWith(PACKAGE_ROOT.pathname) ||
    resolved.search ||
    resolved.hash
  ) {
    throw new Error('The source archive contains an escaping part name')
  }
  const canonical = resolved.pathname.slice(PACKAGE_ROOT.pathname.length)
  if (!canonical) throw new Error('The source archive contains an empty part name')
  return canonical
}

export function relationshipPartName(sourcePart: string): string {
  const canonical = canonicalPartName(sourcePart)
  const separator = canonical.lastIndexOf('/')
  const directory = separator < 0 ? '' : canonical.slice(0, separator + 1)
  const filename = separator < 0 ? canonical : canonical.slice(separator + 1)
  return `${directory}_rels/${filename}.rels`
}

export function resolvePartTarget(sourcePart: string, target: string): string {
  const canonicalSource = canonicalPartName(sourcePart)
  const source = new URL(canonicalSource, PACKAGE_ROOT)
  const packageAbsolute = target.startsWith('/') && !target.startsWith('//')
  const resolved = new URL(packageAbsolute ? target.slice(1) : target, packageAbsolute
    ? PACKAGE_ROOT
    : source)
  if (
    resolved.origin !== PACKAGE_ROOT.origin ||
    !resolved.pathname.startsWith(PACKAGE_ROOT.pathname) ||
    resolved.search ||
    resolved.hash
  ) {
    throw new Error('An OOXML relationship target escapes the package')
  }
  return canonicalPartName(resolved.pathname.slice(PACKAGE_ROOT.pathname.length))
}
