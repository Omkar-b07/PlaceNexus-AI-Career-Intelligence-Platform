import { useEffect, useState } from 'react'
import { LoaderCircle, MessageSquareText, Play, RotateCcw, Target, UsersRound } from 'lucide-react'
import { createPrepSession, evaluatePrepAnswer, getPrepDashboard, getPrepHistory, getPrepTopics, savePrepSessionAnswers, submitPrepSession, type PrepDashboard, type PrepHistoryItem, type PrepSession } from '../services/api'

type Feedback = { isCorrect: boolean | null; referenceAnswer: string; explanation: string; feedback: Record<string, unknown>; source: string }

export default function InterviewPrep() {
  const [dashboard, setDashboard] = useState<PrepDashboard | null>(null)
  const [history, setHistory] = useState<PrepHistoryItem[]>([])
  const [topics, setTopics] = useState<string[]>([])
  const [category, setCategory] = useState('Technical Interview')
  const [topic, setTopic] = useState('')
  const [difficulty, setDifficulty] = useState('Beginner')
  const [count, setCount] = useState(5)
  const [session, setSession] = useState<PrepSession | null>(null)
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({})
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, string>>({})
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = () => {
    setLoading(true)
    setError('')
    Promise.all([getPrepDashboard('interview'), getPrepTopics('interview'), getPrepHistory('interview')])
      .then(([dashboardData, topicData, items]) => {
        setDashboard(dashboardData)
        setTopics(topicData.topics)
        setHistory(items)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load interview preparation.'))
      .finally(() => setLoading(false))
  }

  useEffect(reload, [])

  const start = async () => {
    setLoading(true)
    setError('')
    setFeedback(null)
    try {
      const created = await createPrepSession('interview', {
        mode: 'mock', category, topic: topic || undefined, difficulty,
        durationSeconds: 25 * 60, questionCount: count
      })
      setSession(created)
      setIndex(0)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start mock interview.')
    } finally {
      setLoading(false)
    }
  }

  const evaluate = async () => {
    if (!session) return
    const question = session.questions[index]
    const selectedAnswer = question.type === 'mcq' ? mcqAnswers[question.id] || '' : answer
    setError('')
    try {
      await savePrepSessionAnswers('interview', session.id, { [question.id]: selectedAnswer })
      setSubmittedAnswers((current) => ({ ...current, [question.id]: selectedAnswer }))
      const response = await evaluatePrepAnswer('interview', question.id, selectedAnswer)
      setFeedback(response)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate this answer.')
    }
  }

  const next = () => {
    setFeedback(null)
    setAnswer('')
    if (session && index < session.questions.length - 1) setIndex((value) => value + 1)
  }

  const finish = async () => {
    if (!session) return
    setLoading(true)
    try {
      await submitPrepSession('interview', session.id, { answers: submittedAnswers, elapsedSeconds: 15 * 60 })
      setSession(null)
      reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete mock interview.')
    } finally {
      setLoading(false)
    }
  }

  if (session) {
    const question = session.questions[index]
    const canEvaluate = question.type === 'mcq' ? Boolean(mcqAnswers[question.id]) : Boolean(answer.trim())
    return (
      <section className="prep-page">
        <div className="feature-intro">
          <p className="eyebrow">MOCK INTERVIEW</p>
          <h1>Practice with a clear, <em>constructive loop.</em></h1>
        </div>
        <section className="single-panel prep-session">
          <div className="prep-session-head">
            <span>Question {index + 1} of {session.questions.length}</span>
            <span>{question.category} · {question.topic}</span>
          </div>
          <h2>{question.question}</h2>
          {question.type === 'mcq' ? (
            <div className="prep-options">
              {question.options.map((option) => (
                <button type="button" className={mcqAnswers[question.id] === option ? 'active' : ''} onClick={() => setMcqAnswers((current) => ({ ...current, [question.id]: option }))} key={option}>{option}</button>
              ))}
            </div>
          ) : (
            <textarea className="prep-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder={category === 'HR Interview' ? 'Write a personal, evidence-based answer...' : 'Explain your approach and trade-offs...'} />
          )}
          <button className="primary-button" disabled={!canEvaluate} onClick={() => void evaluate()}>Evaluate answer</button>
          {error && <p className="prep-save-error" role="alert">{error}</p>}
          {feedback && (
            <aside className="prep-feedback">
              <p className="eyebrow">{feedback.source}</p>
              {feedback.isCorrect !== null && <b>{feedback.isCorrect ? 'Correct' : 'Needs review'} · Reference: {feedback.referenceAnswer}</b>}
              <p>{feedback.explanation}</p>
              {Object.entries(feedback.feedback).map(([key, value]) => (
                Array.isArray(value) ? (
                  <div key={key}><strong>{key}</strong><ul>{value.map((item) => <li key={String(item)}>{String(item)}</li>)}</ul></div>
                ) : (
                  <p key={key}><strong>{key}: </strong>{String(value)}</p>
                )
              ))}
            </aside>
          )}
          <div className="prep-nav">
            {feedback && index < session.questions.length - 1 && <button className="secondary-button" onClick={next}>Next question</button>}
            {feedback && index === session.questions.length - 1 && <button className="primary-button" onClick={() => void finish()}>Complete interview</button>}
          </div>
        </section>
      </section>
    )
  }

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
      {loading ? (
        <div className="prep-state"><LoaderCircle className="spin" size={28} /><p>Loading interview preparation…</p></div>
      ) : error ? (
        <div className="prep-state error"><h2>Couldn’t load interview preparation.</h2><p>{error}</p><button className="secondary-button" onClick={reload}>Try again</button></div>
      ) : (
        <>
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
          <section className="prep-layout">
            <div className="single-panel prep-builder">
              <p className="eyebrow">CHOOSE PRACTICE</p>
              <div className="prep-category-grid">
                {categories.map((item) => {
                  const Icon = item.icon
                  return <button type="button" className={category === item.name ? 'active' : ''} onClick={() => { setCategory(item.name); setTopic('') }} key={item.name}><Icon size={18} /><span>{item.name}</span></button>
                })}
              </div>
              <div className="prep-builder-row">
                <label>Topic<select value={topic} onChange={(event) => setTopic(event.target.value)}><option value="">Recommended mixed topics</option>{topics.map((item) => <option value={item} key={item}>{item}</option>)}</select></label>
                <label>Difficulty<select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
                <label>Questions<select value={count} onChange={(event) => setCount(Number(event.target.value))}>{[3,5,8,10].map((value) => <option value={value} key={value}>{value}</option>)}</select></label>
              </div>
              <button className="primary-button" disabled={!dashboard?.availableQuestions} onClick={() => void start()}><Play size={15} /> Start mock interview</button>
              {!dashboard?.availableQuestions && <p className="prep-empty">No reviewed interview questions are available yet.</p>}
            </div>
            <aside className="placement-card prep-sidebar">
              <p className="eyebrow">RECOMMENDED TOPICS</p>
              {dashboard?.recommendedTopics.length ? dashboard.recommendedTopics.map((item) => (
                <button type="button" onClick={() => setTopic(item)} key={item}><Target size={15} /><span>{item}</span><strong>Practice</strong></button>
              )) : <p>Complete a session to reveal your strongest and weakest interview areas.</p>}
            </aside>
          </section>
          <section className="single-panel prep-history">
            <div className="prep-section-head">
              <div><p className="eyebrow">RECENT ACTIVITY</p><h2>Mock interviews</h2></div>
              <button className="secondary-button" onClick={reload}><RotateCcw size={14} /> Refresh</button>
            </div>
            {history.length ? (
              <div className="prep-history-list">
                {history.slice(0,8).map((item) => (
                  <article key={item.id}><div><strong>{item.title}</strong><span>{item.mode} · {item.totalQuestions} questions</span></div><b>{item.accuracy === null ? '—' : `${item.accuracy}%`}</b><small>{item.completedAt ? new Date(item.completedAt).toLocaleDateString() : 'Completed'}</small></article>
                ))}
              </div>
            ) : <p className="prep-empty">No completed interview practice yet.</p>}
          </section>
        </>
      )}
    </section>
  )
}
