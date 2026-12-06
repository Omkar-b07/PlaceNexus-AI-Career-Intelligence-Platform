import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Clock3, Play, Target } from 'lucide-react'
import { ApiRequestError, getPrepSession, createPrepSession, savePrepPosition, savePrepSessionAnswers, submitPrepSession, type PrepResult, type PrepSession } from '../services/api'

import { PreparationCount, PreparationFilters, usePreparationConfiguration } from './PreparationFilters'
import { PreparationHistory, PreparationRecovery, PreparationStatus } from './PreparationRecovery'
import { getStoredSession } from '../services/auth'
import { usePreparationHome, usePreparationLeaveWarning, usePreparationResume } from '../hooks/usePreparationResume'
import { remainingSeconds, synchronizeClock } from './preparationClock'

export default function AptitudePrep() {
  return <AptitudePreparation key={getStoredSession()?.user.id ?? 'student'} />
}

function AptitudePreparation() {
  const home = usePreparationHome('aptitude')
  const builder = usePreparationConfiguration('aptitude', home.topics.data?.availability)
  const dashboard = home.dashboard.data
  const recommendations = (dashboard?.recommendedTopics ?? []).filter(builder.hasTopic)
  const [mode, setMode] = useState<'topic'|'timed'|'mock'>('topic')
  const [minutes, setMinutes] = useState(15)
  const [session, setSession] = useState<PrepSession | null>(null)
  const [answers, setAnswers] = useState<Record<string,string>>({})
  const answerVersions = useRef<Record<string, number>>({})
  const [result, setResult] = useState<PrepResult | null>(null)
  const [index, setIndex] = useState(0)
  const [, redrawClock] = useReducer((n: number) => n + 1, 0)
  const clock = useMemo(() => session && synchronizeClock(session), [session])
  const submitting = useRef(false)
  const activeId = useRef<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const resume = usePreparationResume('aptitude')
  const rememberResult = resume.rememberResult
  const opening = useRef(false)
  const draft = useRef<Record<string, string>>({})
  const dirty = useRef(new Set<string>())
  const pending = useRef(new Set<string>())
  const [saveError, setSaveError] = useState('')
  const [, redrawSaves] = useReducer((n: number) => n + 1, 0)
  const refreshHistory = home.history.reload, refreshDashboard = home.dashboard.reload

  function restore(current: PrepSession, saved?: Awaited<ReturnType<typeof getPrepSession>>) {
    activeId.current = current.id
    answerVersions.current = { ...saved?.answerVersions }
    draft.current = { ...saved?.answers }
    dirty.current.clear()
    setAnswers(draft.current)
    const firstBlank = current.questions.findIndex(q => !draft.current[q.id])
    setIndex(saved?.currentQuestionIndex ?? (firstBlank < 0 ? current.questions.length - 1 : firstBlank))
    setSaveError(''); setError(''); setResult(null); setSession(current)
  }
  const back = () => {
    activeId.current = null
    setSession(null); setResult(null); setError(''); setSaveError('')
    resume.retry(); void refreshHistory(); void refreshDashboard()
  }
  usePreparationLeaveWarning(() => dirty.current.size > 0)
  useEffect(() => () => { activeId.current = null }, [])

  const openSession = async (id: string) => {
    if (opening.current) return
    opening.current = true; setLoading(true); setError('')
    try {
      const saved = await getPrepSession('aptitude', id)
      if (saved.result) {
        activeId.current = null; dirty.current.clear(); setSession(null); setResult(saved.result); rememberResult(id)
      }
      else restore(saved, saved)
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to open this session.') }
    finally { opening.current = false; setLoading(false) }
  }

  const finish = useCallback(async (current: PrepSession, finalAnswers?: Record<string, string>) => {
    if (submitting.current || activeId.current !== current.id) return
    submitting.current = true
    setError('')
    setLoading(true)
    try {
      let completed: PrepResult | undefined
      if (finalAnswers === undefined) {
        // Confirm expiry with the server before auto-submitting, even after a local clock change.
        const saved = await getPrepSession('aptitude', current.id)
        if (activeId.current !== current.id) return
        if (saved.status === 'active') { setSession(saved); return }
        completed = saved.result
      }
      completed ??= await submitPrepSession('aptitude', current.id, finalAnswers === undefined ? {} :
        { answers: Object.fromEntries(Object.entries(finalAnswers).filter(([id]) => answerVersions.current[id])), answerVersions: answerVersions.current })
      if (activeId.current !== current.id) return
      activeId.current = null
      answerVersions.current = {}
      dirty.current.clear(); setSaveError(''); setResult(completed); setSession(null); setError('')
      rememberResult(completed.sessionId); void refreshHistory(); void refreshDashboard()
    } catch (err) {
      if (activeId.current === current.id) setError(err instanceof Error ? err.message : 'Unable to submit practice.')
    } finally { submitting.current = false; setLoading(false) }
  }, [rememberResult, refreshHistory, refreshDashboard])

  useEffect(() => {
    if (!session || !clock || clock.timeLeftMs === null) return
    let requested = false
    const tick = () => {
      redrawClock()
      if (remainingSeconds(clock) === 0 && !requested && !submitting.current) {
        requested = true
        void finish(session)
      }
    }
    const reconnect = () => { requested = false; tick() }
    tick()
    const timer = window.setInterval(tick, 500)
    window.addEventListener('online', reconnect)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', reconnect)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [session, clock, finish])

  const start = async () => {
    if (!builder.canStart || !resume.canStart || opening.current) return
    opening.current = true
    builder.setMessage('')
    answerVersions.current = {}
    setLoading(true); setError(''); setResult(null); setAnswers({}); setIndex(0)
    try {
      const created = await createPrepSession('aptitude', { mode, category: builder.category || undefined, topic: builder.topic || undefined, difficulty: builder.difficulty || undefined, questionCount: builder.count, durationSeconds: minutes * 60, afterSessionId: resume.afterSessionId })
      restore(created)
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'PREPARATION_SIZE_UNAVAILABLE') {
        builder.setMessage(err.message)
        void home.topics.reload()
      } else {
        setError(err instanceof Error ? err.message : 'Unable to start practice.')
        resume.retry()
      }
    } finally { opening.current = false; setLoading(false) }
  }

  const saveAnswer = async (questionId: string) => {
    if (!session) return
    const version = answerVersions.current[questionId]
    const key = JSON.stringify([session.id, questionId, version])
    if (pending.current.has(key)) return
    pending.current.add(key)
    try {
      const ack = await savePrepSessionAnswers('aptitude', session.id, { [questionId]: draft.current[questionId] }, { [questionId]: version })
      if (ack.stale.length) throw new Error('A newer revision is saved. Reopen the session to see it.')
      if (activeId.current === session.id && answerVersions.current[questionId] === version) {
        dirty.current.delete(questionId)
        if (!dirty.current.size) setSaveError('')
      }
    } catch (err) {
      if (activeId.current === session.id && answerVersions.current[questionId] === version) {
        if (err instanceof ApiRequestError && err.code === 'PREPARATION_SESSION_EXPIRED') void finish(session)
        else setSaveError(err instanceof Error ? err.message : 'Unable to save this answer.')
      }
    } finally { pending.current.delete(key); redrawSaves() }
  }
  const chooseAnswer = (questionId: string, value: string) => {
    if (!session || submitting.current || draft.current[questionId] === value) return
    if (clock && remainingSeconds(clock) === 0) { void finish(session); return }
    draft.current = { ...draft.current, [questionId]: value }
    answerVersions.current[questionId] = (answerVersions.current[questionId] ?? 0) + 1
    dirty.current.add(questionId)
    setAnswers(draft.current)
    void saveAnswer(questionId)
  }
  const navigate = async (next: number) => {
    if (!session || opening.current || submitting.current) return
    opening.current = true; setLoading(true); setError('')
    try { await savePrepPosition('aptitude', session.id, next, index); setIndex(next) }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to save question position.') }
    finally { opening.current = false; setLoading(false) }
  }

  if (session) {
    const question = session.questions[index]
    const remaining = clock && remainingSeconds(clock)
    const expired = remaining === 0
    return <section className="prep-page"><div className="feature-intro"><p className="eyebrow">APTITUDE PRACTICE</p>
      <h1>{session.mode === 'mock' ? 'Full mock' : session.mode === 'timed' ? 'Timed preparation' : 'Topic practice'}</h1></div>
      <section className="single-panel prep-session"><div className="prep-session-head"><span>Question {index + 1} of {session.questions.length}</span>
        {remaining !== null && <span role="timer" aria-label="Time remaining"><Clock3 size={15} /> {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</span>}</div>
        {expired && <p role="status">Time is up. Only answers saved before the deadline will be graded.</p>}
        <h2>{question.question}</h2>{question.supportingData && <div className="prep-support">{Object.entries(question.supportingData).map(([key,value]) => <span key={key}><b>{key}</b>{value}</span>)}</div>}
        <div className="prep-options">{question.options.map(option => <button type="button" disabled={loading || expired} aria-pressed={answers[question.id] === option} className={answers[question.id] === option ? 'active' : ''}
          onClick={() => void chooseAnswer(question.id, option)} key={option}>{option}</button>)}</div>
        {dirty.current.size > 0 && <p role="status">{saveError ? 'Answers have unsaved changes.' : 'Saving answers…'}</p>}
        {saveError && <div role="alert" className="prep-notice">{saveError} <button className="secondary-button" onClick={() => dirty.current.forEach(id => void saveAnswer(id))}>Retry saving answers</button>
          <button className="secondary-button" disabled={loading} onClick={() => void openSession(session.id)}>Use server-saved answers</button></div>}
        {error && <p className="prep-save-error" role="alert">{error}</p>}
        <div className="prep-nav"><button className="secondary-button" disabled={index === 0 || loading || expired} onClick={() => void navigate(index - 1)}>Previous</button>
          <button className="secondary-button" disabled={index === session.questions.length - 1 || loading || expired} onClick={() => void navigate(index + 1)}>Next</button>
          <button className="secondary-button" disabled={loading || !!dirty.current.size} onClick={back}>Save and return</button>
          <button className="primary-button" disabled={loading} onClick={() => void finish(session, clock && remainingSeconds(clock) === 0 ? undefined : draft.current)}>{submitting.current ? 'Submitting…' : expired ? 'Retrieve result' : 'Submit & evaluate'}</button></div>
      </section></section>
  }

  if (result) return <section className="single-panel prep-results"><p className="eyebrow">PRACTICE RESULTS</p>
    <h2>{result.accuracy === null ? 'No scored attempts' : `${result.accuracy}% accuracy`}</h2>
    {result.completionReason === 'expired' && <p>Time expired. Your saved answers were graded.</p>}
    <div className="prep-result-grid"><span><b>{result.correct}</b> Correct</span><span><b>{result.incorrect}</b> Incorrect</span>
      <span><b>{result.unattempted}</b> Unanswered</span><span><b>{result.averageTimePerQuestion === null ? '—' : `${result.averageTimePerQuestion}s`}</b> Per attempted question</span></div>
    <p>{result.elapsedSeconds === null ? 'Duration not recorded' : 'Elapsed time · ' + result.elapsedSeconds + 's'}</p>
    <PreparationStatus resource={home.history} name="history" />
    <h3>Question review</h3>{!result.results.length && <p>Individual questions and answers were not recorded for this session.</p>}{result.results.map((item,i) => <article className="prep-review" key={item.questionId}><h4>{i+1}. {item.question || 'Original question not recorded'}</h4>
      <b>{!item.answer ? 'Unanswered' : item.isCorrect == null ? 'Score not recorded' : item.isCorrect ? 'Correct' : 'Incorrect'}</b><p>Your answer · {item.answer ?? 'Unanswered'}</p>
      <p><strong>Correct answer</strong> {item.correctAnswer ?? 'Not recorded'}</p><p>{item.explanation || 'Explanation not recorded.'}</p></article>)}
    <button className="secondary-button" onClick={back}>Back to preparation</button></section>

  return <section className="prep-page">
    <div className="feature-intro"><p className="eyebrow">APTITUDE PREPARATION</p><h1>Improve speed, accuracy, <em>and reasoning.</em></h1><p>Practice verified quantitative, logical, verbal, data interpretation, and technical aptitude questions.</p></div>
    <PreparationRecovery recovery={resume} busy={loading} open={id => void openSession(id)} />
    {error && <p role="alert" className="prep-notice">{error}</p>}
    {loading && <p role="status">Opening practice…</p>}
    <PreparationStatus resource={home.dashboard} name="dashboard" />
    {dashboard &&
      <section className="prep-stat-grid">{[
        ['Question bank',dashboard?.availableQuestions || 0,`${dashboard?.topicCount || 0} topics available`],
        ['Overall progress',`${dashboard?.overallProgress || 0}%`,'Distinct catalog questions answered'],
        ['Completed sessions',(dashboard?.practiceSessionsCompleted ?? 0) + (dashboard?.timedTestsCompleted ?? 0) + (dashboard?.mockTestsCompleted ?? 0),
          `${dashboard?.practiceSessionsCompleted ?? 0} practice · ${dashboard?.timedTestsCompleted ?? 0} timed · ${dashboard?.mockTestsCompleted ?? 0} mock`],
        ['Questions attempted',dashboard?.totalQuestionsAttempted || 0,'Persisted attempts'],
        ['Accuracy',dashboard?.accuracy === null ? '—' : `${dashboard?.accuracy || 0}%`,`${dashboard?.correctAnswers || 0} correct answers`],
        ['Average time',dashboard?.averageTimePerQuestion == null ? '—' : `${dashboard.averageTimePerQuestion}s`, 'Per answered question']
      ].map(([label,value,detail]) => <article className="placement-card prep-stat" key={String(label)}><p className="eyebrow">{label}</p><strong>{value}</strong><span>{detail}</span></article>)}</section>}
      <section className="prep-layout"><div className="single-panel prep-builder"><p className="eyebrow">START PRACTICE</p><div className="prep-mode-tabs">{(['topic','timed','mock'] as const).map((item) => <button type="button" className={mode === item ? 'active' : ''} onClick={() => setMode(item)} key={item}>{item === 'topic' ? 'Topic-wise' : item === 'timed' ? 'Timed' : 'Full mock'}</button>)}</div><label>Category<select value={builder.category} onChange={event => builder.selectCategory(event.target.value)}>
        {builder.category && !builder.categories.includes(builder.category) && <option value={builder.category} disabled>{builder.category} (unavailable)</option>}
        <option value="">All categories</option>{builder.categories.map(category => <option key={category}>{category}</option>)}
      </select></label><div className="prep-builder-row"><PreparationFilters builder={builder} mixedLevels />{mode !== 'topic' && <label>Minutes<select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>{[10,15,30,45,60].map((value) => <option value={value} key={value}>{value}</option>)}</select></label>}</div><PreparationStatus resource={home.topics} name="topics" />{home.topics.data && <PreparationCount builder={builder} />}{builder.message && <p role="alert">{builder.message}</p>}<button className="primary-button" disabled={!builder.canStart || !resume.canStart || loading || home.topics.loading || !!home.topics.error} onClick={() => void start()}><Play size={15}/> Start preparation</button></div>{dashboard && home.topics.data && <aside className="placement-card prep-sidebar"><p className="eyebrow">RECOMMENDED TOPICS</p>{recommendations.length ? recommendations.map((item) => <button type="button" key={item} onClick={() => {builder.recommend(item);setMode('topic')}}><Target size={15}/><span>{item}</span><strong>Practice</strong></button>) : <p>Complete practice to generate personalized revision topics.</p>}</aside>}</section>
      <PreparationHistory history={home.history} busy={loading} lastResult={resume.lastResult} open={id => void openSession(id)} />
  </section>
}
