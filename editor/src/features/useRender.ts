import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Api } from '../lib/api.ts'
import { messages } from '../lib/i18n.ts'
import { readStorage, writeStorage } from '../lib/persistence.ts'
import { normalizeStatus, type TaskState } from '../lib/websocket-client.ts'

export const RENDER_TASK_STORAGE_KEY = 'playlister/render-task'
export const RENDER_VIEW_STORAGE_KEY = 'playlister/render-view'
const FALLBACK_FILE_NAME = 'playlister.mp4'

export const RENDER_MESSAGES = messages.render

export interface RenderOutput {
  url?: string
  path?: string
}

export type RenderView =
  | { kind: 'hidden' }
  | { kind: 'running' }
  | { kind: 'cancelling' }
  | { kind: 'resuming' }
  | { kind: 'waiting'; message: string }
  | { kind: 'done'; output: RenderOutput }
  | { kind: 'cancelled' }
  | { kind: 'failed' }
  | { kind: 'disconnected' }

export interface RenderController {
  view: RenderView
  start: (input: unknown) => Promise<void>
  reattach: () => Promise<void>
  resume: () => Promise<void>
  cancel: () => Promise<void>
  close: () => void
}

const HIDDEN: RenderView = { kind: 'hidden' }
const BUSY_KINDS: readonly RenderView['kind'][] = ['running', 'cancelling', 'resuming', 'waiting']
const SETTLED_KINDS: readonly RenderView['kind'][] = ['done', 'cancelled', 'failed', 'disconnected']

export function isRenderBusy(view: RenderView): boolean {
  return BUSY_KINDS.includes(view.kind)
}

export function outputFileName(output: RenderOutput): string {
  const segments = String(output.path || '').split(/[\\/]/)

  return segments[segments.length - 1] || FALLBACK_FILE_NAME
}

function rememberTask(taskId: string) {
  writeStorage('localStorage', RENDER_TASK_STORAGE_KEY, taskId)
}

function forgetTask() {
  writeStorage('localStorage', RENDER_TASK_STORAGE_KEY, null)
}

function rememberedTask(): string | null {
  return readStorage('localStorage', RENDER_TASK_STORAGE_KEY)
}

function rememberView(view: RenderView) {
  writeStorage(
    'localStorage',
    RENDER_VIEW_STORAGE_KEY,
    SETTLED_KINDS.includes(view.kind) ? JSON.stringify(view) : null,
  )
}

function rememberedView(): RenderView {
  const raw = readStorage('localStorage', RENDER_VIEW_STORAGE_KEY)

  if (!raw) return HIDDEN

  try {
    const view = JSON.parse(raw) as RenderView

    if (view.kind === 'done' && (typeof view.output !== 'object' || !view.output)) return HIDDEN

    return SETTLED_KINDS.includes(view.kind) ? view : HIDDEN
  } catch {
    return HIDDEN
  }
}

function isInterrupted(state: TaskState): boolean {
  return normalizeStatus(state.status) === 'interrupted'
}

export function useRender({ api }: { api: Api }): RenderController {
  const [view, setView] = useState<RenderView>(HIDDEN)
  const mounted = useRef(false)
  const activeTaskId = useRef<string | null>(null)
  const inProgress = useRef(false)
  const cancelRequested = useRef(false)
  const resumeRequested = useRef(false)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const show = useCallback((next: RenderView) => {
    rememberView(next)

    if (mounted.current) setView(next)
  }, [])

  const report = useCallback(
    (state: TaskState) => {
      if (cancelRequested.current) return

      if (isInterrupted(state) && !resumeRequested.current) {
        show({ kind: 'waiting', message: RENDER_MESSAGES.waiting })
        return
      }

      if (!isInterrupted(state)) resumeRequested.current = false

      show({ kind: 'running' })
    },
    [show],
  )

  const follow = useCallback(
    async (taskId: string, reattaching: boolean) => {
      const owns = () => activeTaskId.current === taskId
      let reported = false

      try {
        const final = await api.watchTask(taskId, (state) => {
          if (!owns()) return

          reported = true
          report(state)
        })

        if (!owns()) return

        const status = normalizeStatus(final.status)

        forgetTask()

        if (status === 'completed') {
          show({ kind: 'done', output: (final.output ?? {}) as RenderOutput })
        } else if (status === 'cancelled') {
          show({ kind: 'cancelled' })
        } else {
          show({ kind: 'failed' })
        }
      } catch {
        if (!owns()) return

        forgetTask()

        if (reported || !reattaching) show({ kind: 'disconnected' })
        else show(HIDDEN)
      } finally {
        if (owns()) {
          inProgress.current = false
          activeTaskId.current = null
          cancelRequested.current = false
          resumeRequested.current = false
        }
      }
    },
    [api, report, show],
  )

  const start = useCallback(
    async (input: unknown) => {
      if (inProgress.current) return

      inProgress.current = true
      activeTaskId.current = null
      cancelRequested.current = false
      resumeRequested.current = false
      show({ kind: 'running' })

      let started

      try {
        started = await api.startRender(input)
      } catch {
        inProgress.current = false
        show({ kind: 'disconnected' })
        return
      }

      activeTaskId.current = started.task_id
      rememberTask(started.task_id)
      report(started as TaskState)

      const following = follow(started.task_id, false)

      if (cancelRequested.current) {
        try {
          await api.cancelTask(started.task_id)
        } catch {
          if (activeTaskId.current === started.task_id) {
            cancelRequested.current = false
            show({ kind: 'disconnected' })
          }
        }
      }

      await following
    },
    [api, follow, report, show],
  )

  const reattach = useCallback(async () => {
    const taskId = rememberedTask()

    if (inProgress.current) return

    if (!taskId) {
      show(rememberedView())
      return
    }

    inProgress.current = true
    activeTaskId.current = taskId
    show({ kind: 'running' })

    await follow(taskId, true)
  }, [follow, show])

  const resume = useCallback(async () => {
    const taskId = activeTaskId.current

    resumeRequested.current = true
    show({ kind: 'resuming' })

    try {
      if (taskId) await api.resumeTask(taskId)
    } catch {
      if (activeTaskId.current !== taskId) return

      resumeRequested.current = false
      show({ kind: 'disconnected' })
    }
  }, [api, show])

  const cancel = useCallback(async () => {
    const taskId = activeTaskId.current

    cancelRequested.current = true
    show({ kind: 'cancelling' })

    try {
      if (taskId) await api.cancelTask(taskId)
    } catch {
      if (activeTaskId.current !== taskId) return

      cancelRequested.current = false
      show({ kind: 'disconnected' })
    }
  }, [api, show])

  const close = useCallback(() => show(HIDDEN), [show])

  return useMemo(
    () => ({ view, start, reattach, resume, cancel, close }),
    [view, start, reattach, resume, cancel, close],
  )
}
