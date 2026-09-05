export function shouldReportMonacoSourceSelection({
  isActive,
  hasTextFocus
}: {
  isActive: boolean
  hasTextFocus: boolean
}): boolean {
  return isActive || hasTextFocus
}
