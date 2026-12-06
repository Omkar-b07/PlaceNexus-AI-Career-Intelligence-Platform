import { useCallback, useEffect, useRef, useState } from 'react'
import { getActivePrepSessions, getPrepDashboard, getPrepHistory, getPrepTopics } from '../services/api'
import { getStoredSession } from '../services/auth'

type Module = 'aptitude' | 'interview'

const leaveEvent = 'placex:preparation-leave'
export function canLeavePreparation() {
  return window.dispatchEvent(new Event(leaveEvent, { cancelable: true }))
}

export function usePreparationLeaveWarning(hasUnsaved: () => boolean) {
  const check = useRef(hasUnsaved)
  check.current = hasUnsaved
  useEffect(() => {
    const withinApp = (event: Event) => {
      if (check.current() && !window.confirm('Some answers are still unsaved. Leave with only your server-saved answers?')) event.preventDefault()
    }
    const unload = (event: BeforeUnloadEvent) => {
      if (check.current()) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener(leaveEvent, withinApp)
    window.addEventListener('beforeunload', unload)
    return () => { window.removeEventListener(leaveEvent, withinApp); window.removeEventListener('beforeunload', unload) }
  }, [])
}

function useResource<T>(module: Module, fetchData: (module: Module) => Promise<T>) {
  const [data, setData] = useState<T>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const revision = useRef(0)
  const reload = useCallback(async () => {
    const current = ++revision.current
    setLoading(true)
    setError('')
    try {
      const next = await fetchData(module)
      if (current === revision.current) setData(next)
    } catch (err) {
      if (current === revision.current) setError(err instanceof Error ? err.message : 'The request failed. Please retry.')
    } finally { if (current === revision.current) setLoading(false) }
  }, [module, fetchData])
  useEffect(() => {
    void reload()
    return () => { revision.current++ }
  }, [reload])
  return { data, loading, error, reload }
}

export function usePreparationResume(module: Module) {
  const active = useResource(module, getActivePrepSessions)
  const owner = getStoredSession()?.user.id
  const resultKey = owner ? `placex.last-result.${owner}.${module}` : null
  const [lastResult, setLastResult] = useState<string | null>(() => {
    try { return resultKey && sessionStorage.getItem(resultKey) } catch { return null }
  })
  const rememberResult = useCallback((id: string) => {
    setLastResult(id)
    try { if (resultKey) sessionStorage.setItem(resultKey, id) } catch { /* History also provides owner-scoped results. */ }
  }, [resultKey])
  const [confirmed, setConfirmed] = useState<string>()
  const head = active.data?.[0]?.id
  const retry = () => { setConfirmed(undefined); void active.reload() }
  return { active, retry, lastResult, rememberResult, confirmNew: () => setConfirmed(head), afterSessionId: head,
    canStart: !!active.data && !active.loading && !active.error && (!head || head === confirmed) }
}

export function usePreparationHome(module: Module) {
  const dashboard = useResource(module, getPrepDashboard)
  const topics = useResource(module, getPrepTopics)
  const history = useResource(module, getPrepHistory)
  return { dashboard, topics, history }
}
