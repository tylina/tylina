/** Retained workspace bytes plus reservations for admitted reads share one host-wide ceiling. */
export class WorkspaceMemoryBudget {
  private bytes = 0

  constructor(readonly limitBytes = 256 * 1024 * 1024) {
    if (!Number.isSafeInteger(limitBytes) || limitBytes < 1) throw new Error('The workspace memory limit must be a positive safe integer')
  }

  account() {
    let bytes = 0
    return {
      resize: (next: number) => {
        if (!Number.isSafeInteger(next) || next < 0) throw new Error('Invalid workspace memory accounting')
        const total = this.bytes - bytes + next
        if (total > this.limitBytes) throw new Error('The open workspaces exceed the memory limit. Close an unused document view before loading more files.')
        this.bytes = total
        bytes = next
      },
      clear: () => { this.bytes -= bytes; bytes = 0 }
    }
  }
}
