import type { InterviewEvaluation, PrepResult, PrepSession } from '../services/api'
import { isInterviewEvaluation } from './interviewSession'

const feedbackLabels = {
  technicalCorrectness: 'Technical correctness', completeness: 'Completeness', clarity: 'Clarity',
  relevance: 'Relevance', communication: 'Communication', strengths: 'Strengths',
  weakAreas: 'Areas for improvement', suggestions: 'Practice suggestions'
}

export function InterviewFeedback({ evaluation, showReference = true }: { evaluation: InterviewEvaluation; showReference?: boolean }) {
  if (!isInterviewEvaluation(evaluation)) return <p>Evaluation feedback is unavailable.</p>
  return <aside className="prep-feedback">
    <p className="eyebrow">{evaluation.source}</p>
    {evaluation.source === 'Deterministic fallback' && <p>AI assessment was unavailable. Use the practice guidance below for self-review.</p>}
    {showReference && <>
      {evaluation.isCorrect !== null && <strong>{evaluation.isCorrect ? 'Correct selection' : 'Incorrect selection'}</strong>}
      <p><strong>Reference approach</strong> {evaluation.referenceAnswer}</p>
      <p>{evaluation.explanation}</p>
    </>}
    {Object.entries(feedbackLabels).map(([field, label]) => {
      const value = evaluation.feedback[field]
      if (typeof value === 'string' && value) return <p key={field}><strong>{label}</strong> {value}</p>
      if (!Array.isArray(value)) return null
      const items = value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      return items.length ? <div key={field}><strong>{label}</strong><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null
    })}
  </aside>
}

export function InterviewReview({ session, result, onBack }: { session: PrepSession; result: PrepResult; onBack: () => void }) {
  const questions = new Map(session.questions.map(q => [q.id, q]))
  const mcqs = result.results.filter(item => questions.get(item.questionId)?.type === 'mcq')
  return <section className="prep-page">
    <div className="feature-intro"><h1>Interview review</h1></div>
    <section className="single-panel prep-results">
      <h2>Completion summary</h2>
      <p>{result.attempted} of {result.total} questions attempted · {result.unattempted} unanswered</p>
      <p>{result.elapsedSeconds == null ? 'Duration not recorded' : `Elapsed time · ${Math.floor(result.elapsedSeconds / 60)}m ${result.elapsedSeconds % 60}s`}</p>
      <p>{result.correct} correct · {result.incorrect} incorrect · {result.accuracy === null ? 'No scored attempts' : result.accuracy + '% accuracy'}
        {mcqs.length > 0 && ' · ' + mcqs.length + ' multiple-choice questions'}</p>
      {!result.results.length && <p>Individual questions and evaluation feedback were not recorded for this session.</p>}
      {result.results.map((item, index) => <article className="prep-review" key={item.questionId}>
        <h3>{index + 1}. {questions.get(item.questionId)?.question ?? item.question ?? 'Original question not recorded'}</h3>
        <p><strong>Your answer</strong> {item.answer ?? 'Unanswered'}</p>
        {item.answer && item.isCorrect !== null && <p>{item.isCorrect ? 'Correct selection' : 'Incorrect selection'}</p>}
        {item.correctAnswer && <p><strong>Reference approach</strong> {item.correctAnswer}</p>}
        {item.explanation && <p>{item.explanation}</p>}
        {item.evaluation ? <InterviewFeedback evaluation={item.evaluation} showReference={item.evaluation.referenceAnswer !== item.correctAnswer} />
          : item.answer && <p>No evaluation feedback was recorded for this answer.</p>}
      </article>)}
      <button type="button" className="secondary-button" onClick={onBack}>Back to interview preparation</button>
    </section>
  </section>
}
