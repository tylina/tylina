// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest'
import { createTinymistClient } from '@tylina/document-intelligence/protocol'
import { createInitialEditorState, createEditorCompileRequestKey, createWorkspaceProviderInput } from '../../src/editor/state'
import { canApplyEditorCompileResult, canMergeEditorIncrementalFrame, createEditorCompileQueueRequest } from '../../src/compile/flow'
import {
  applyCompilerFeatures, readCompilerFeatures, updateCompilerFeatures,
  subscribeCompilerFeatures, COMPILER_FEATURES_STORAGE_KEY
} from '../../src/app/compiler-features'

afterEach(() => localStorage.clear())
test('compiler preferences persist, normalize and notify without modifying source or last successful view', () => {
  const state = createInitialEditorState()
  let notifications = 0
  const stop = subscribeCompilerFeatures(() => notifications++)
  updateCompilerFeatures(['html', 'a11y-extras', 'html'])
  expect(readCompilerFeatures()).toEqual(['html', 'a11y-extras'])
  expect(notifications).toBe(1)
  const next = applyCompilerFeatures(state)
  expect(next.workspace.files).toBe(state.workspace.files)
  expect(next.workspace.sourceRevision).toBe(state.workspace.sourceRevision)
  expect(next.preview).toBe(state.preview)
  expect(applyCompilerFeatures(next)).toBe(next)
  stop()
  localStorage.setItem(COMPILER_FEATURES_STORAGE_KEY, 'invalid')
  expect(readCompilerFeatures()).toEqual([])
})
test('feature changes invalidate pending frames and survive filesystem provider projection', async () => {
  const original = createInitialEditorState()
  const state = { ...original, workspace: { ...original.workspace, rootAccess: 'filesystem' as const } }
  const request = createEditorCompileQueueRequest(state)
  const enabled = applyCompilerFeatures(state, ['html'])
  expect(createEditorCompileRequestKey(enabled)).not.toBe(request.requestKey)
  expect(canApplyEditorCompileResult(enabled, request)).toBe(false)
  expect(canMergeEditorIncrementalFrame(enabled, request)).toBe(false)
  const workspace = createWorkspaceProviderInput(enabled.workspace)
  let features: unknown
  const client = createTinymistClient({ async request(request) { features = request.workspace.experimentalFeatures; return { workspaceValidation: { valid: true, diagnostics: [] } } }, dispose() {} })
  await client.validateWorkspace({ workspace })
  expect(features).toEqual(['html'])
  expect(applyCompilerFeatures(enabled, []).workspace.experimentalFeatures).toEqual([])
})
