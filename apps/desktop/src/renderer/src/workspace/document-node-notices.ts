import type { useI18n } from '../app/locale'
import type {
  DocumentNodeLensOutcome,
  DocumentNodeMoveOutcome
} from './use-document-nodes-controller'
import type { DocumentNodeHierarchyRequest } from './use-document-node-hierarchy-controller'

type Translate = ReturnType<typeof useI18n>['t']

export interface DocumentNodeNotice {
  kind: 'success' | 'error'
  message: string
}

export function createMoveNotice(
  outcome: DocumentNodeMoveOutcome,
  t: Translate
): DocumentNodeNotice | null {
  if (outcome.status === 'applied') {
    return { kind: 'success', message: t('nodes.moved') }
  }
  if (outcome.status === 'noop') return null
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.moveFailed') }
}

export function createHierarchyNotice(
  outcome: DocumentNodeMoveOutcome,
  direction: DocumentNodeHierarchyRequest['direction'],
  t: Translate
): DocumentNodeNotice | null {
  if (outcome.status === 'applied') {
    return {
      kind: 'success',
      message: t(direction === 'indent' ? 'nodes.indented' : 'nodes.outdented')
    }
  }
  if (outcome.status === 'noop') {
    return { kind: 'error', message: t('nodes.hierarchyUnavailable') }
  }
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.hierarchyFailed') }
}

export function createInsertNotice(
  outcome: DocumentNodeMoveOutcome,
  t: Translate
): DocumentNodeNotice | null {
  if (outcome.status === 'applied') {
    return { kind: 'success', message: t('nodes.inserted') }
  }
  if (outcome.status === 'noop') return null
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.insertFailed') }
}

export function createDuplicateNotice(
  outcome: DocumentNodeMoveOutcome,
  t: Translate
): DocumentNodeNotice | null {
  if (outcome.status === 'applied') {
    return { kind: 'success', message: t('nodes.duplicated') }
  }
  if (outcome.status === 'noop') {
    return { kind: 'error', message: t('nodes.duplicateUnavailable') }
  }
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.duplicateFailed') }
}

export function createLensNotice(
  outcome: DocumentNodeLensOutcome,
  t: Translate
): DocumentNodeNotice | null {
  if (outcome.status === 'opened') return null
  if (outcome.status === 'unavailable') {
    return { kind: 'error', message: t('nodes.lensUnavailable') }
  }
  if (outcome.status === 'stale') {
    return { kind: 'error', message: t('nodes.stale') }
  }
  if (outcome.status === 'blocked') {
    return { kind: 'error', message: t('nodes.finishEditing') }
  }
  return { kind: 'error', message: outcome.detail || t('nodes.lensFailed') }
}
