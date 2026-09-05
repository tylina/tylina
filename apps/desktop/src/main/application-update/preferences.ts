import { readFile } from 'node:fs/promises'

import { normalizeReleaseVersion } from '@tylina/editor-host/application-update'
import { writeAtomicTextFile } from '../workspace-persistence/atomic-file'

export interface ApplicationUpdatePreferences {
  skippedVersion: string | null
}

export interface ApplicationUpdatePreferenceStore {
  read(): Promise<ApplicationUpdatePreferences>
  skip(version: string): Promise<void>
}

interface PersistedApplicationUpdatePreferences {
  version: 1
  skippedVersion: string | null
}

export function createApplicationUpdatePreferenceStore({
  filePath
}: {
  filePath: string
}): ApplicationUpdatePreferenceStore {
  let mutationTail = Promise.resolve()

  const readPreferences = async (): Promise<ApplicationUpdatePreferences> => {
    const contents = await readFile(filePath, 'utf8').catch((error) => {
      if (isNodeErrorCode(error, 'ENOENT')) return null
      throw error
    })
    if (contents === null) return { skippedVersion: null }
    return parseApplicationUpdatePreferences(contents) ?? { skippedVersion: null }
  }

  return {
    async read() {
      await mutationTail
      return readPreferences()
    },
    skip(version) {
      const normalizedVersion = normalizeReleaseVersion(version)
      if (!normalizedVersion) {
        return Promise.reject(new Error('Invalid application update version'))
      }
      const operation = mutationTail.then(async () => {
        const preferences: PersistedApplicationUpdatePreferences = {
          version: 1,
          skippedVersion: normalizedVersion
        }
        await writeAtomicTextFile(
          filePath,
          `${JSON.stringify(preferences, null, 2)}\n`
        )
      })
      mutationTail = operation.then(() => undefined, () => undefined)
      return operation
    }
  }
}

function parseApplicationUpdatePreferences(
  contents: string
): ApplicationUpdatePreferences | null {
  let value: unknown
  try {
    value = JSON.parse(contents)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const candidate = value as {
    version?: unknown
    skippedVersion?: unknown
  }
  if (candidate.version !== 1) return null
  if (candidate.skippedVersion === null) return { skippedVersion: null }
  const skippedVersion = normalizeReleaseVersion(candidate.skippedVersion)
  return skippedVersion ? { skippedVersion } : null
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return Boolean(
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === code
  )
}
