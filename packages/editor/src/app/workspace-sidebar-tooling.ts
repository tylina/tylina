import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type {
  SourceEditorLanguageServiceSession
} from '../source-editor/language-service/session'
import type {
  SourceEditorDocument
} from '../source-editor/model'
import type {
  WorkspaceSidebarTooling
} from '../workspace/sidebar-tools'
import type { SourceLensDraft } from '../source-lens/model'
import type {
  useWorkspaceSidebarToolNavigation
} from '../workspace/use-sidebar-tool-navigation'
import type {
  useBibliographyController
} from '../bibliography/use-controller'

export function createAppWorkspaceSidebarTooling({
  session,
  workspace,
  document,
  documentIntelligence,
  bibliography,
  citationFileOwner,
  navigation,
  sourceLens,
  prepareGitMutation,
  copyText
}: {
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceSidebarTooling['workspace']
  document: SourceEditorDocument
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  bibliography: Pick<
    ReturnType<typeof useBibliographyController>,
    'insertionState' | 'insertCitation'
  >
  citationFileOwner?: WorkspaceSidebarTooling['citationFileOwner']
  navigation: ReturnType<typeof useWorkspaceSidebarToolNavigation>
  sourceLens: {
    draft: SourceLensDraft | null
    change(value: string): void
    finish(): void
    cancel(): void
  }
  prepareGitMutation(rootPath: string): Promise<boolean>
  copyText(text: string): void
}): WorkspaceSidebarTooling {
  return {
    session,
    workspace,
    document,
    bibliographyApi: documentIntelligence,
    citationIntelligence: documentIntelligence,
    citationFileOwner,
    documentNodesApi: documentIntelligence,
    prepareGitMutation,
    bibliographyInsertionState: bibliography.insertionState,
    selectedDocumentSourceRange:
      navigation.documentNodes.selectedDocumentSourceRange,
    documentNodeArgumentEditing: {
      draft: sourceLens.draft,
      open: navigation.documentNodes.editArgument,
      change: sourceLens.change,
      finish: sourceLens.finish,
      cancel: sourceLens.cancel
    },
    onNavigate: navigation.navigate,
    onSelectDocumentNode: navigation.selectDocumentNode,
    onInsertCitation: bibliography.insertCitation,
    onCopy: copyText,
    onPreviewDocumentNode: navigation.documentNodes.previewNode,
    onPreviewDocumentNodeMove: navigation.documentNodes.previewNodeMove,
    onCancelDocumentNodeMovePreview:
      navigation.documentNodes.cancelNodeMovePreview,
    onOpenDocumentNodeLens: navigation.documentNodes.openNodeInLens,
    onMoveDocumentNode: navigation.documentNodes.moveNode,
    onChangeDocumentNodeHierarchy:
      navigation.documentNodes.changeNodeHierarchy,
    onDuplicateDocumentNodeBelow:
      navigation.documentNodes.duplicateNodeBelow,
    onInsertDocumentNodeBelow: navigation.documentNodes.insertNodeBelow
  }
}
