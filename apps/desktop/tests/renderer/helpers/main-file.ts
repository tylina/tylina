import type { WorkspaceSourceSnapshot } from '../../../../../packages/editor/src/editor/source-repository'

/** Tests of Document operations require an actual main; mainless tests use the nullable snapshot directly. */
export function requireMainFile(snapshot: WorkspaceSourceSnapshot): string {
  if (snapshot.mainFilePath === null || !snapshot.files.has(snapshot.mainFilePath)) {
    throw new Error('Expected a canonical main file in this test workspace')
  }
  return snapshot.mainFilePath
}
