import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const baseStyles = readFileSync(
  resolve('../../packages/editor/src/styles/workspace-agent.css'),
  'utf8'
)
const transcriptStyles = readFileSync(
  resolve('../../packages/editor/src/styles/workspace-agent-transcript.css'),
  'utf8'
)

describe('Workspace Agent disclosure alignment', () => {
  test('uses one fixed trailing disclosure rail for cards and nested rows', () => {
    expect(baseStyles).toContain(`.workspaceAgentDisclosure {
  width: 12px;
  height: 12px;
  flex: 0 0 12px;`)
    expect(baseStyles).toContain(`.workspaceAgentToolCall:not(details),
.workspaceAgentToolCall > summary {
  display: grid;
  min-width: 0;
  grid-template-columns: auto minmax(0, 1fr) auto auto 12px;`)
    expect(baseStyles).toContain(`.workspaceAgentToolCall .workspaceAgentToolStatus {
  grid-column: 4;
}`)
    expect(baseStyles).toContain(`.workspaceAgentToolCall .workspaceAgentDisclosure {
  grid-column: 5;
}`)
    expect(transcriptStyles).toContain(`.workspaceAgentActivity > summary {
  display: flex;
  min-height: 30px;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;`)
    expect(transcriptStyles).toContain(`.workspaceAgentActivityBody {
  display: grid;
  padding: 2px 5px 4px;`)
  })

  test('centers thought and tool glyphs in the same leading icon rail', () => {
    expect(transcriptStyles).toContain(`.workspaceAgentActivityRowIcon {
  display: inline-grid;
  width: 18px;
  height: 18px;
  place-items: center;`)
    expect(transcriptStyles).toContain(`.workspaceAgentActivity
  .workspaceAgentToolCall[data-compact='true']
  .workspaceAgentToolIcon {
  width: 18px;
  height: 18px;`)
  })
})
