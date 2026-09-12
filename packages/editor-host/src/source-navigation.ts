/** Host source editors use UTF-16 offsets into the current canonical file. */
export interface SourceNavigationRequest {
  filePath?: string
  range?: { start: number; end: number }
}
export interface SourceNavigationApi { open(request: SourceNavigationRequest): void }
