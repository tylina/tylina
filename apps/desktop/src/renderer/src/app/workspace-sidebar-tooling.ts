import type { TylinaApi } from '../../../shared/document-intelligence'
import type {
  SourceEditorLanguageServiceSession
} from '../source-editor/language-service/session'
import type {
  SourceEditorDocument
} from '../source-editor/model'
import type {
  WorkspaceSidebarTooling
} from '../workspace/sidebar-tools'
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
  navigation,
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
  navigation: ReturnType<typeof useWorkspaceSidebarToolNavigation>
  copyText(text: string): void
}): WorkspaceSidebarTooling {
  return {
    session,
    workspace,
    document,
    bibliographyApi: documentIntelligence,
    documentNodesApi: documentIntelligence,
    bibliographyInsertionState: bibliography.insertionState,
    selectedDocumentSourceRange:
      navigation.documentNodes.selectedDocumentSourceRange,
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
