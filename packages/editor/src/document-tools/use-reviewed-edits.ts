import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DocumentToolControlApi, TylinaMcpRendererRequest, TylinaMcpRendererResult } from '@tylina/editor-host/tylina-mcp-control'
import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { prepareReviewedTypstReplacement } from './file-commands'
import { createTypstReviewSession } from './review-session'

type Request = Extract<TylinaMcpRendererRequest, { kind: 'request-edit-review' | 'get-edit-review' }>
type Session = { controller: AbortController; queue: ReturnType<typeof createTypstReviewSession> }
type Active = { generation: string; id: string }

export function useReviewedEdits(api: DocumentToolControlApi | undefined, owner: CanonicalFileOwner | undefined,
  hasTransientEditor: () => boolean, workspace: string, mainFile: string | null, workspaceLifetime: unknown) {
  const sessions = useRef(new Map<string, Session>())
  const pending = useRef<Active | null>(null)
  const [active, setActive] = useState<Active | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const enabled = Boolean(api?.onReviewSessionRevoked && owner)

  function removePending(id: string) {
    if (pending.current?.id !== id) return
    pending.current = null
    setActive(null)
    setOpened(null)
  }

  useLayoutEffect(() => {
    if (!api?.onReviewSessionRevoked) return
    const clear = api.onReviewSessionRevoked((generation) => {
      sessions.current.get(generation)?.controller.abort()
      sessions.current.delete(generation)
      const current = pending.current
      if (current?.generation === generation) removePending(current.id)
    })
    return () => {
      clear()
      for (const session of sessions.current.values()) session.controller.abort()
      sessions.current.clear()
      if (pending.current) removePending(pending.current.id)
    }
  }, [api, workspace, mainFile, workspaceLifetime])

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      const status = sessions.current.get(active.generation)?.queue.remote.status(active.id)
      if (!status || status.state === 'expired') removePending(active.id)
    }, 1000)
    return () => clearInterval(timer)
  }, [active])

  async function request(input: Request, signal?: AbortSignal): Promise<TylinaMcpRendererResult> {
    if (!enabled || !owner) throw new Error('Reviewed editing is unavailable in this host')
    let session = sessions.current.get(input.generation)
    if (input.kind === 'get-edit-review') {
      const status = session?.queue.remote.status(input.proposalId) ?? null
      return { kind: input.kind, status: status?.state === 'applied' ? { state: 'applied', saved: status.receipt.saved === true } : status }
    }
    if (pending.current) throw new Error('Another source edit is awaiting review in Tylina')
    if (!session) {
      if (sessions.current.size >= 64) throw new Error('Too many editor review sessions')
      const controller = new AbortController()
      session = { controller, queue: createTypstReviewSession(controller.signal) }
      sessions.current.set(input.generation, session)
    }
    const preparationSignal = signal ? AbortSignal.any([signal, session.controller.signal]) : session.controller.signal
    const prepared = await prepareReviewedTypstReplacement(owner, hasTransientEditor, input, preparationSignal)
    preparationSignal.throwIfAborted()
    if (pending.current) throw new Error('Another source edit is awaiting review in Tylina')
    const { id } = session.queue.remote.enqueue(input.file, prepared)
    pending.current = { generation: input.generation, id }
    setActive(pending.current)
    return { kind: input.kind, proposalId: id }
  }

  const offer = active && sessions.current.get(active.generation)?.queue.remote.status(active.id)?.state === 'pending'
    ? sessions.current.get(active.generation)?.queue.owner.review() ?? null : null
  return {
    request,
    offer,
    workspace,
    opened: offer?.id === opened,
    open: () => { if (offer) setOpened(offer.id) },
    decide: (id: string, approved: boolean) => {
      const current = pending.current
      if (current?.id !== id) return
      const session = sessions.current.get(current.generation)
      setOpened(null)
      void session?.queue.owner.resolve(id, approved).finally(() => removePending(id))
    }
  }
}
