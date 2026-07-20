export function selectAllInFocusedNativeEditor(
  activeElement: Element | null = document.activeElement
): boolean {
  if (
    !activeElement ||
    activeElement.closest('.monaco-editor') ||
    activeElement.closest('[data-testid="document-input-bridge"]')
  ) {
    return false
  }

  if (
    activeElement instanceof HTMLInputElement ||
    activeElement instanceof HTMLTextAreaElement
  ) {
    activeElement.select()
    return true
  }

  if (activeElement instanceof HTMLElement && activeElement.isContentEditable) {
    activeElement.focus()
    document.execCommand('selectAll')
    return true
  }

  return false
}
