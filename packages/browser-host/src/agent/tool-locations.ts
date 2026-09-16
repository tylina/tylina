import { z } from 'zod'
import type { WorkspaceAgentLocation } from '@tylina/editor-host/workspace-agent'

const fileInput = z.object({ file_path: z.string().min(1).max(8192) })
/** Locations come from this harness's file-tool contract, never from transcript text or model prose. */
export function browserFileToolLocations(name: string, input: unknown): WorkspaceAgentLocation[] {
  if (!['read', 'edit', 'write', 'remove'].includes(name)) return []
  const parsed = fileInput.safeParse(input)
  return parsed.success ? [{ path: parsed.data.file_path, line: null }] : []
}
export function browserFileToolLocationsFromJson(name: string, input: string): WorkspaceAgentLocation[] {
  try { return browserFileToolLocations(name, JSON.parse(input)) } catch { return [] }
}
