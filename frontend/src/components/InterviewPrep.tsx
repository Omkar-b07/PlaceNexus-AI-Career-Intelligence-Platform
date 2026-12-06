import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MessageSquareText, Play, Target, UsersRound } from 'lucide-react'
import { ApiRequestError, createPrepSession, evaluatePrepAnswer, getPrepSession, savePrepPosition, savePrepSessionAnswers, submitPrepSession, type PrepResult, type PrepSession } from '../services/api'
import { PreparationCount, PreparationFilters, usePreparationConfiguration } from './PreparationFilters'
import { PreparationHistory, PreparationRecovery, PreparationStatus } from './PreparationRecovery'
import { getStoredSession } from '../services/auth'
import { usePreparationHome, usePreparationLeaveWarning, usePreparationResume } from '../hooks/usePreparationResume'

import { InterviewSession } from './interviewSession'
import { InterviewFeedback, InterviewReview } from './InterviewReview'

const interviewApi = { save: savePrepSessionAnswers, evaluate: evaluatePrepAnswer, submit: submitPrepSession, position: savePrepPosition, retrieve: getPrepSession }

function ActiveInterview({ run, onBack, onCompleted, history }: { run: InterviewSession; onBack: () => void; onCompleted: (id: string) => void; history: ReturnType<typeof usePreparationHome>['history'] }) {
  const draft = useSyncExternalStore(run.subscribe, run.getSnapshot)
  usePreparationLeaveWarning(() => run.unsaved)
  useEffect(() => {
    run.enableAutosave()
    const flush = () => { void run.flushDraft() }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); run.leave() }
  }, [run])
  useEffect(() => { if (draft.result) onCompleted(draft.result.sessionId) }, [draft.result, onCompleted])
  useEffect(() => {
    if (!run.awaitingFeedback || draft.error) return
    const poll = window.setInterval(() => void run.checkFeedback(), 1500)
    return () => window.clearInterval(poll)
  }, [run, run.awaitingFeedback, draft.error])
  const { session } = run
  if (draft.result) return <><InterviewReview session={session} result={draft.result} onBack={onBack} /><PreparationStatus resource={history} name="history" /></>
  const question = session.questions[draft.index]
  const answer = draft.answers[question.id] ?? ''
  return <section className="prep-page">
    <div className="feature-intro">
      <p className="eyebrow">MOCK INTERVIEW</p>
      <h1>Practice with a clear, <em>constructive loop.</em></h1>
    </div>
    <section className="single-panel prep-session">
      <div className="prep-session-head">
        <span>Question {draft.index + 1} of {session.questions.length}</span>
        <span>{question.category} · {question.topic}</span>
      </div>
      <h2>{question.question}</h2>
      {question.type === 'mcq' ? <div className="prep-options">
        {question.options.map(option => <button type="button" key={option} disabled={draft.completing || run.moving}
          aria-pressed={answer === option} className={answer === option ? 'active' : ''} onClick={() => run.edit(option)}>{option}</button>)}
      </div> : <textarea className="prep-answer" aria-label="Your interview answer" disabled={draft.completing || run.moving}
        value={answer} onChange={event => run.edit(event.target.value)}
        placeholder={question.category === 'HR Interview' ? 'Write a personal, evidence-based answer...' : 'Explain your approach and trade-offs...'} />}
      <button className="primary-button" disabled={run.awaitingFeedback || !answer.trim() || !!draft.pending || !!draft.feedback || draft.completing}
        onClick={() => void run.evaluate()}>{run.awaitingFeedback || draft.pending ? 'Evaluating…' : 'Evaluate answer'}</button>
      {run.awaitingFeedback && <p role="status">Retrieving the evaluation already in progress.</p>}
      {run.awaitingFeedback && draft.error && <button className="secondary-button" onClick={() => void run.checkFeedback()}>Retry feedback retrieval</button>}
      {run.unsaved && <p role="status">{draft.error ? 'Draft has unsaved changes.' : 'Saving draft…'}</p>}
      {draft.error && run.unsaved && <div className="prep-nav">
        <button className="secondary-button" onClick={() => void run.flushDraft()}>Retry saving draft</button>
        <button className="secondary-button" onClick={() => { run.leave(false); onBack() }}>Discard unsaved edits and return</button>
      </div>}
      {draft.error && <p className="prep-save-error" role="alert">{draft.error}</p>}
      {draft.feedback && <InterviewFeedback evaluation={draft.feedback} />}
      <div className="prep-nav">
        <button className="secondary-button" disabled={draft.completing || run.moving} onClick={async () => { if (await run.flushDraft()) onBack() }}>Save and return</button>
        {draft.index < session.questions.length - 1
          ? <button className="secondary-button" disabled={!draft.feedback || run.moving} onClick={() => void run.next()}>Next question</button>
          : <button className="primary-button" disabled={!draft.feedback || !!draft.pending || draft.completing}
            onClick={() => void run.complete()}>{draft.completing ? 'Completing…' : 'Complete interview'}</button>}
      </div>
    </section>
  </section>
}

export default function InterviewPrep() {
  return <InterviewPreparation key={getStoredSession()?.user.id ?? 'student'} />
}

function InterviewPreparation() {
  const home = usePreparationHome('interview')
  const builder = usePreparationConfiguration('interview', home.topics.data?.availability)
  const dashboard = home.dashboard.data
  const recommendations = (dashboard?.recommendedTopics ?? []).filter(builder.hasTopic)
  const [run, setRun] = useState<InterviewSession | null>(null)
  const [review, setReview] = useState<{ session: PrepSession; result: PrepResult } | null>(null)
  const opening = useRef(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const resume = usePreparationResume('interview')
  const refreshHistory = home.history.reload, refreshDashboard = home.dashboard.reload
  const rememberResult = resume.rememberResult
  const onCompleted = useCallback((id: string) => { rememberResult(id); void refreshHistory(); void refreshDashboard() }, [rememberResult, refreshHistory, refreshDashboard])

  const start = async () => {
    if (!builder.canStart || !resume.canStart) return
    builder.setMessage('')
    if (opening.current) return
    opening.current = true
    setLoading(true)
    setError('')
    setReview(null)
    try {
      const session = await createPrepSession('interview', {
        mode: 'mock', category: builder.category, topic: builder.topic || undefined, difficulty: builder.difficulty || undefined,
        questionCount: builder.count, afterSessionId: resume.afterSessionId
      })
      setRun(new InterviewSession(session, interviewApi))
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'PREPARATION_SIZE_UNAVAILABLE') {
        builder.setMessage(err.message)
        void home.topics.reload()
      } else {
        setError(err instanceof Error ? err.message : 'Unable to start mock interview.')
        resume.retry()
      }
    } finally {
      opening.current = false
      setLoading(false)
    }
  }

  const openSession = async (id: string) => {
    if (opening.current) return
    opening.current = true
    setLoading(true)
    setError('')
    try {
      const session = await getPrepSession('interview', id)
      if (session.result) { rememberResult(id); setReview({ session, result: session.result }) }
      else setRun(new InterviewSession(session, interviewApi, session))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open this interview.')
    } finally {
      opening.current = false
      setLoading(false)
    }
  }

  const back = () => { setRun(null); setReview(null); setError(''); resume.retry(); void home.history.reload(); void home.dashboard.reload() }
  if (run) return <ActiveInterview key={run.session.id} run={run} onBack={back} onCompleted={onCompleted} history={home.history} />
  if (review) return <InterviewReview {...review} onBack={back} />

  const categories: { name: string; icon: typeof Target }[] = [
    { name: 'Technical Interview', icon: Target },
    { name: 'HR Interview', icon: MessageSquareText },
    { name: 'Group Discussion', icon: UsersRound },
    { name: 'Resume and Project Interview', icon: MessageSquareText }
  ]

  return (
    <section className="prep-page">
      <div className="feature-intro">
        <p className="eyebrow">INTERVIEW PREPARATION</p>
        <h1>Practice the questions that <em>shape opportunities.</em></h1>
        <p>Build technical, HR, group discussion, and resume/project interview confidence.</p>
      </div>
      <PreparationRecovery recovery={resume} busy={loading} open={id => void openSession(id)} />
      {error && <p className="prep-notice" role="alert">{error}</p>}
      {loading && <p role="status">Opening interview…</p>}
      <PreparationStatus resource={home.dashboard} name="dashboard" />
      {dashboard && <>
          <section className="prep-stat-grid">
            {[
              ['Preparation progress', `${dashboard?.overallProgress || 0}%`, 'Completed practice'],
              ['Question bank', dashboard?.availableQuestions || 0, `${dashboard?.topicCount || 0} topics available`],
              ['Questions attempted', dashboard?.totalQuestionsAttempted || 0, 'Your persisted activity'],
              ['Accuracy', dashboard?.accuracy === null ? '—' : `${dashboard?.accuracy || 0}%`, `${dashboard?.correctAnswers || 0} objective answers correct`],
              ['Mock interviews', dashboard?.mockTestsCompleted || 0, 'Completed sessions']
            ].map(([label, value, detail]) => (
              <article className="placement-card prep-stat" key={String(label)}><p className="eyebrow">{label}</p><strong>{value}</strong><span>{detail}</span></article>
            ))}
          </section>
          <section className="prep-category-counts" aria-label="Interview questions by category">
            {Object.entries(dashboard?.categoryCounts || {}).map(([name, count]) => <article key={name}><span>{name}</span><b>{count}</b></article>)}
          </section>
          </>}
          <section className="prep-layout">
            <div className="single-panel prep-builder">
              <p className="eyebrow">CHOOSE PRACTICE</p>
              <div className="prep-category-grid">
                {categories.map((item) => {
                  const Icon = item.icon
                  return <button type="button" className={builder.category === item.name ? 'active' : ''} onClick={() => builder.selectCategory(item.name)} key={item.name}><Icon size={18} /><span>{item.name}</span></button>
                })}
              </div>
              <div className="prep-builder-row">
                <PreparationFilters builder={builder} />
              </div>
              <PreparationStatus resource={home.topics} name="topics" />
              {home.topics.data && <PreparationCount builder={builder} />}
              {builder.message && <p role="alert">{builder.message}</p>}
              <button className="primary-button" disabled={!builder.canStart || !resume.canStart || loading || home.topics.loading || !!home.topics.error} onClick={() => void start()}><Play size={15} /> Start mock interview</button>
            </div>
            {dashboard && home.topics.data && <aside className="placement-card prep-sidebar">
              <p className="eyebrow">RECOMMENDED TOPICS</p>
              {recommendations.length ? recommendations.map((item) => (
                <button type="button" onClick={() => builder.recommend(item)} key={item}><Target size={15} /><span>{item}</span><strong>Practice</strong></button>
              )) : <p>Complete a session to reveal your strongest and weakest interview areas.</p>}
            </aside>}
          </section>
          <PreparationHistory history={home.history} busy={loading} lastResult={resume.lastResult} open={id => void openSession(id)} interview />
    </section>
  )
}
