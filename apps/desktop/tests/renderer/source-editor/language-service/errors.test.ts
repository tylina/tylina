import { expect, test, vi } from 'vitest'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import { reportLanguageServiceError } from '../../../../../../packages/editor/src/source-editor/language-service/errors'

test('normal engine cancellation stays quiet without masking actual LSP failures', () => {
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    reportLanguageServiceError('Query failed', new EngineOperationCancelled())
    expect(report).not.toHaveBeenCalled()
    const failure = new Error('Operation cancelled. Your edits are preserved.')
    reportLanguageServiceError('Query failed', failure)
    expect(report).toHaveBeenCalledExactlyOnceWith('Query failed', failure)
  } finally { report.mockRestore() }
})
