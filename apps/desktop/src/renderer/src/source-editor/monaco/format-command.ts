interface MonacoFormattingEditor {
  getAction(id: string): { run(): unknown } | null
  focus(): void
}

interface MonacoFormattingTarget {
  editor: MonacoFormattingEditor
}

export interface MonacoFormattingTargetHandle {
  activate(): void
  dispose(): void
}

const targets: MonacoFormattingTarget[] = []
let activeTarget: MonacoFormattingTarget | null = null

export function registerMonacoFormattingTarget(
  editor: MonacoFormattingEditor
): MonacoFormattingTargetHandle {
  const target = { editor }
  targets.push(target)
  activeTarget ??= target

  return {
    activate() {
      activeTarget = target
    },
    dispose() {
      const index = targets.indexOf(target)
      if (index >= 0) targets.splice(index, 1)
      if (activeTarget === target) activeTarget = targets.at(-1) ?? null
    }
  }
}

export function formatActiveMonacoEditor(): boolean {
  const action = activeTarget?.editor.getAction('editor.action.formatDocument')
  if (!action) return false
  void action.run()
  return true
}

export function focusActiveMonacoEditor(): boolean {
  if (!activeTarget) return false
  activeTarget.editor.focus()
  return true
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    targets.length = 0
    activeTarget = null
  })
}
