import { useEffect, useState } from 'react'
import { Clock3, LoaderCircle, Play, RotateCcw, Target } from 'lucide-react'
import { createPrepSession, getPrepDashboard, getPrepHistory, getPrepTopics, savePrepSessionAnswers, submitPrepSession, type PrepDashboard, type PrepHistoryItem, type PrepResult, type PrepSession } from '../services/api'

export default function AptitudePrep() {
  const [dashboard, setDashboard] = useState<PrepDashboard | null>(null)
  const [history, setHistory] = useState<PrepHistoryItem[]>([])
  const [topics, setTopics] = useState<string[]>([])
  const [topic, setTopic] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [mode, setMode] = useState<'topic'|'timed'|'mock'>('topic')
  const [count, setCount] = useState(10)
  const [minutes, setMinutes] = useState(15)
  const [session, setSession] = useState<PrepSession | null>(null)
  const [answers, setAnswers] = useState<Record<string,string>>({})
  const [result, setResult] = useState<PrepResult | null>(null)
  const [index, setIndex] = useState(0)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = () => {
    setLoading(true); setError('')
    Promise.all([getPrepDashboard('aptitude'), getPrepTopics('aptitude'), getPrepHistory('aptitude')])
      .then(([data, topicData, items]) => { setDashboard(data); setTopics(topicData.topics); setHistory(items) })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load aptitude preparation.'))
      .finally(() => setLoading(false))
  }
  useEffect(reload, [])
  useEffect(() => {
    if (!session) return
    const timer = window.setInterval(() => setElapsedSeconds((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [session])

  const start = async () => {
    setLoading(true); setError(''); setResult(null); setAnswers({}); setIndex(0)
    setElapsedSeconds(0)
    try {
      const created = await createPrepSession('aptitude', { mode, topic: topic || undefined, difficulty: difficulty || undefined, questionCount: count, durationSeconds: minutes * 60 })
      setSession(created)
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to start practice.') }
    finally { setLoading(false) }
  }
  const submit = async () => {
    if (!session) return
    setLoading(true)
    try {
      const submitted = await submitPrepSession('aptitude', session.id, { answers, elapsedSeconds })
      setResult(submitted); setSession(null); reload()
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to submit practice.') }
    finally { setLoading(false) }
  }
  const chooseAnswer = async (questionId: string, value: string) => {
    setAnswers((current) => ({ ...current, [questionId]: value }))
    if (!session) return
    try {
      await savePrepSessionAnswers('aptitude', session.id, { [questionId]: value })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save this answer.')
    }
  }

  if (session) {
    const question = session.questions[index]
    const remaining = Math.max(0, session.durationSeconds - elapsedSeconds)
    const remainingLabel = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
    return <section className="prep-page"><div className="feature-intro"><p className="eyebrow">APTITUDE PRACTICE</p><h1>{session.mode === 'topic' ? 'Topic practice.' : 'Timed preparation.'}</h1></div><section className="single-panel prep-session"><div className="prep-session-head"><span>Question {index + 1} of {session.questions.length}</span><span><Clock3 size={15} /> {remainingLabel}</span></div><h2>{question.question}</h2>{question.supportingData && <div className="prep-support">{Object.entries(question.supportingData).map(([key,value]) => <span key={key}><b>{key}</b>{value}</span>)}</div>}<div className="prep-options">{question.options.map((option) => <button type="button" className={answers[question.id] === option ? 'active' : ''} onClick={() => void chooseAnswer(question.id, option)} key={option}>{option}</button>)}</div>{error && <p className="prep-save-error" role="alert">{error}</p>}<div className="prep-nav"><button className="secondary-button" disabled={index === 0} onClick={() => setIndex((value) => value - 1)}>Previous</button><button className="secondary-button" disabled={index === session.questions.length - 1} onClick={() => setIndex((value) => value + 1)}>Next</button><button className="primary-button" onClick={() => void submit()}>Submit & evaluate</button></div></section></section>
  }

  return <section className="prep-page">
    <div className="feature-intro"><p className="eyebrow">APTITUDE PREPARATION</p><h1>Improve speed, accuracy, <em>and reasoning.</em></h1><p>Practice verified quantitative, logical, verbal, data interpretation, and technical aptitude questions.</p></div>
    {loading ? <div className="prep-state"><LoaderCircle className="spin" size={28}/><p>Loading aptitude preparation…</p></div> : error ? <div className="prep-state error"><h2>Couldn’t load aptitude preparation.</h2><p>{error}</p><button className="secondary-button" onClick={reload}>Try again</button></div> : <>
      <section className="prep-stat-grid">{[
        ['Question bank',dashboard?.availableQuestions || 0,`${dashboard?.topicCount || 0} topics available`],
        ['Overall progress',`${dashboard?.overallProgress || 0}%`,'Across completed practice'],
        ['Questions attempted',dashboard?.totalQuestionsAttempted || 0,'Persisted attempts'],
        ['Accuracy',dashboard?.accuracy === null ? '—' : `${dashboard?.accuracy || 0}%`,`${dashboard?.correctAnswers || 0} correct answers`],
        ['Average time',`${dashboard?.averageTimePerQuestion || 0}s`, 'Per answered question']
      ].map(([label,value,detail]) => <article className="placement-card prep-stat" key={String(label)}><p className="eyebrow">{label}</p><strong>{value}</strong><span>{detail}</span></article>)}</section>
      {result && <section className="single-panel prep-results"><p className="eyebrow">PRACTICE RESULTS</p><h2>{result.accuracy}% accuracy</h2><div className="prep-result-grid"><span><b>{result.correct}</b> Correct</span><span><b>{result.incorrect}</b> Incorrect</span><span><b>{result.unattempted}</b> Unattempted</span><span><b>{result.averageTimePerQuestion}s</b> Average</span></div><h3>Question review</h3>{result.results.map((item,index) => <article className={`prep-review ${item.isCorrect ? 'correct' : ''}`} key={item.questionId}><b>{index+1}. {item.isCorrect ? 'Correct' : 'Review'}</b><p>{item.answer ? `Your answer: ${item.answer}` : 'Not attempted'}</p><p><strong>Answer:</strong> {item.correctAnswer}</p><p>{item.explanation}</p></article>)}</section>}
      <section className="prep-layout"><div className="single-panel prep-builder"><p className="eyebrow">START PRACTICE</p><div className="prep-mode-tabs">{(['topic','timed','mock'] as const).map((item) => <button type="button" className={mode === item ? 'active' : ''} onClick={() => setMode(item)} key={item}>{item === 'topic' ? 'Topic-wise' : item === 'timed' ? 'Timed' : 'Full mock'}</button>)}</div><label>Subject / topic<select value={topic} onChange={(event) => setTopic(event.target.value)}><option value="">Mixed aptitude topics</option>{topics.map((item) => <option value={item} key={item}>{item}</option>)}</select></label><div className="prep-builder-row"><label>Difficulty<select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option value="">Mixed</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label><label>Questions<select value={count} onChange={(event) => setCount(Number(event.target.value))}>{[5,10,15,20,25].map((value) => <option value={value} key={value}>{value}</option>)}</select></label>{mode !== 'topic' && <label>Minutes<select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>{[10,15,30,45,60].map((value) => <option value={value} key={value}>{value}</option>)}</select></label>}</div><button className="primary-button" disabled={!dashboard?.availableQuestions} onClick={() => void start()}><Play size={15}/> Start preparation</button>{!dashboard?.availableQuestions && <p className="prep-empty">No reviewed aptitude questions are available yet.</p>}</div><aside className="placement-card prep-sidebar"><p className="eyebrow">RECOMMENDED TOPICS</p>{dashboard?.recommendedTopics.length ? dashboard.recommendedTopics.map((item) => <button type="button" key={item} onClick={() => {setTopic(item);setMode('topic')}}><Target size={15}/><span>{item}</span><strong>Practice</strong></button>) : <p>Complete practice to generate personalized revision topics.</p>}</aside></section>
      <section className="single-panel prep-history"><div className="prep-section-head"><div><p className="eyebrow">MOCK TEST HISTORY</p><h2>Recent practice</h2></div><button className="secondary-button" onClick={reload}><RotateCcw size={14}/> Refresh</button></div>{history.length ? <div className="prep-history-list">{history.slice(0,8).map((item) => <article key={item.id}><div><strong>{item.title}</strong><span>{item.mode} · {item.totalQuestions} questions</span></div><b>{item.accuracy}%</b><small>{item.completedAt ? new Date(item.completedAt).toLocaleDateString() : 'Completed'}</small></article>)}</div> : <p className="prep-empty">No completed aptitude sessions yet. Start a topic practice to build your first result.</p>}</section>
    </>}
  </section>
}
