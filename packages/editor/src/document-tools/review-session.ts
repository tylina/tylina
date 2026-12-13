import type { prepareReviewedTypstReplacement } from './file-commands'

type Prepared = Awaited<ReturnType<typeof prepareReviewedTypstReplacement>>
type Receipt = Awaited<ReturnType<Prepared['apply']>>
type Status =
  | { state: 'pending' | 'applying' | 'declined' | 'expired' }
  | { state: 'applied'; receipt: Receipt }
  | { state: 'failed' }
type Offer = Readonly<{ id: string; file: string; before: string; after: string }>
type Pending = { offer: Offer; prepared: Prepared; expiresAt: number }

/** One instance per authenticated connection generation. Expose only enqueue/status
 * to remote code. Review/resolve stay in the trusted editor UI. sessionSignal is
 * the connection lifetime, never the signal of an individual request.
 */
export function createTypstReviewSession(sessionSignal: AbortSignal, now = Date.now) {
  let pending: Pending | undefined
  let applying = false
  const statuses = new Map<string, Status>()
  const record = (id: string, status: Status) => {
    statuses.set(id, status)
    if (statuses.size > 16) statuses.delete(statuses.keys().next().value!)
  }
  const expire = () => {
    if (pending && pending.expiresAt <= now()) {
      record(pending.offer.id, { state: 'expired' })
      pending = undefined
    }
  }
  const disconnect = () => { pending = undefined; statuses.clear() }
  sessionSignal.addEventListener('abort', disconnect, { once: true })
  return {
    remote: {
      enqueue(file: string, prepared: Prepared) {
        sessionSignal.throwIfAborted()
        expire()
        if (pending || applying) throw new Error('There is already a review in progress for this connection')
        const id = globalThis.crypto.randomUUID()
        const offer = Object.freeze({ id, file, before: prepared.before, after: prepared.after })
        pending = { offer, prepared, expiresAt: now() + 10 * 60_000 }
        record(id, { state: 'pending' })
        return { id, state: 'pending' } as const
      },
      status(id: string) {
        expire()
        return statuses.get(id) ?? null
      }
    },
    owner: {
      review() {
        expire()
        return pending?.offer ?? null
      },
      async resolve(id: string, approved: boolean) {
        expire()
        if (!pending || pending.offer.id !== id || sessionSignal.aborted) return false
        const prepared = pending.prepared
        pending = undefined
        if (!approved) {
          record(id, { state: 'declined' })
          return true
        }
        applying = true
        record(id, { state: 'applying' })
        try {
          const receipt = await prepared.apply(sessionSignal)
          if (!sessionSignal.aborted) record(id, { state: 'applied', receipt })
        } catch {
          if (!sessionSignal.aborted) record(id, { state: 'failed' })
        } finally {
          applying = false
        }
        return true
      }
    }
  }
}
