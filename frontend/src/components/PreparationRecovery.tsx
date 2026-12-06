import type { usePreparationHome, usePreparationResume } from '../hooks/usePreparationResume'

type Resource = { loading: boolean; error: string; reload: () => void }
export function PreparationStatus({ resource, name }: { resource: Resource; name: string }) {
  if (resource.error) return <div className="prep-notice" role="alert"><p>Couldn’t load {name}. {resource.error}</p>
    <button type="button" className="secondary-button" onClick={resource.reload}>Retry {name}</button></div>
  return resource.loading ? <p role="status">Loading {name}…</p> : null
}

export function PreparationRecovery({ recovery, open, busy }: {
  recovery: ReturnType<typeof usePreparationResume>; open: (id: string) => void; busy: boolean
}) {
  const { active } = recovery
  return <>
    <PreparationStatus name="active sessions" resource={active} />
    {!!active.data?.length && <section className="single-panel prep-recovery" aria-label="Session recovery">
      <h2>Continue your preparation</h2>
      {active.data.map(s => <div className="prep-recovery-row" key={s.id}>
        <span>{s.mode} · {s.questionCount} questions{s.startedAt && ' · ' + new Date(s.startedAt).toLocaleString()}</span>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => open(s.id)}>
          {s.status === 'expired' ? 'View expired result' : 'Resume session'}</button>
      </div>)}
      <p>Your earlier sessions stay available if you start another.</p>
      <button type="button" className="secondary-button" disabled={busy || active.loading || !!active.error || recovery.canStart} onClick={recovery.confirmNew}>
        {recovery.canStart ? 'Choose your settings below' : 'Start new session'}</button>
    </section>}
  </>
}

export function PreparationHistory({ history, open, busy, lastResult, interview = false }: {
  history: ReturnType<typeof usePreparationHome>['history']; open: (id: string) => void; busy: boolean; lastResult: string | null; interview?: boolean
}) {
  return <section className="single-panel prep-history"><div className="prep-section-head">
    <div><p className="eyebrow">PREPARATION HISTORY</p><h2>{interview ? 'Mock interviews' : 'Recent practice'}</h2></div>
    <button type="button" className="secondary-button" disabled={history.loading} onClick={history.reload}>Refresh history</button></div>
    <PreparationStatus resource={history} name="history" />
    {history.error && lastResult && !history.data?.some(item => item.id === lastResult) &&
      <button type="button" className="secondary-button" disabled={busy} onClick={() => open(lastResult)}>Reopen last result</button>}
    {history.data?.length ? <div className="prep-history-list">{history.data.map(item => <article key={item.id}>
      <div><strong>{item.title || item.mode}</strong><span>{item.attempted} of {item.totalQuestions} attempted · {item.correct} correct · {item.incorrect} incorrect · {item.unattempted} unanswered</span></div>
      <b>{item.accuracy === null ? 'No scored attempts' : item.accuracy + '% accuracy'}</b>
      <small>{item.completedAt ? new Date(item.completedAt).toLocaleString() : 'Completed'} · {item.elapsedSeconds === null ? 'Duration not recorded' : item.elapsedSeconds + 's'}</small>
      <button type="button" className="secondary-button" disabled={busy} aria-label={`Review ${item.title || item.mode}, ${item.attempted} of ${item.totalQuestions} attempted`}
        onClick={() => open(item.id)}>{interview ? 'Review interview' : 'Review result'}</button>
    </article>)}</div> : history.data && !history.error && !history.loading && <p>No completed sessions yet.</p>}
  </section>
}
