import type { EditorToolsApi, ShowAboutPayload } from '@tylina/editor-host/editor-tools'
import { createEvent } from './events'

/** Browser tools use the same editor commands and source transactions as Electron. */
export function createBrowserTools() {
  const commands = {
    symbols: createEvent(), fonts: createEvent(), statistics: createEvent(), quiver: createEvent(), math: createEvent(),
    table: createEvent(), mermaid: createEvent(), documentSetup: createEvent(), packagePrefix: createEvent(),
    theorem: createEvent(), quickInsert: createEvent(), documentReuse: createEvent(), about: createEvent<ShowAboutPayload>()
  }
  const api: EditorToolsApi = {
    onShowFonts: commands.fonts.subscribe, onShowStatistics: commands.statistics.subscribe,
    onShowQuiver: commands.quiver.subscribe, onShowMathEditor: commands.math.subscribe,
    onShowTableEditor: commands.table.subscribe, onShowMermaidEditor: commands.mermaid.subscribe,
    onShowDocumentSetup: commands.documentSetup.subscribe, onShowPackagePrefix: commands.packagePrefix.subscribe,
    onShowTheoremInsertion: commands.theorem.subscribe, onShowQuickInsert: commands.quickInsert.subscribe,
    onShowDocumentReuse: commands.documentReuse.subscribe, onShowAbout: commands.about.subscribe
  }
  return { api, commands, dispose() { Object.values(commands).forEach((event) => event.clear()) } }
}
