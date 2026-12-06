import type { InterviewEvaluation, PrepResult, PrepSession, StoredPrepSession, evaluatePrepAnswer, savePrepSessionAnswers, submitPrepSession } from '../services/api'

type InterviewApi = {
  save: typeof savePrepSessionAnswers
  evaluate: typeof evaluatePrepAnswer
  submit: typeof submitPrepSession
  position?: (module: 'interview', id: string, index: number, previousIndex: number) => Promise<void>
  retrieve?: (module: 'interview', id: string) => Promise<StoredPrepSession>
}
type EvaluationRequest = { sessionId: string; questionId: string; version: number }
type Draft = {
  index: number
  answers: Record<string, string>
  versions: Record<string, number>
  pending: EvaluationRequest | null
  feedback: InterviewEvaluation | null
  completing: boolean
  result: PrepResult | null
  error: string
}

export function isInterviewEvaluation(value: unknown): value is InterviewEvaluation {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<InterviewEvaluation>
  return (item.source === 'Reviewed answer key' || item.source === 'Gemini evaluation' || item.source === 'Deterministic fallback')
    && (item.isCorrect === null || typeof item.isCorrect === 'boolean')
    && typeof item.referenceAnswer === 'string' && typeof item.explanation === 'string'
    && !!item.feedback && typeof item.feedback === 'object' && !Array.isArray(item.feedback)
}

export class InterviewSession {
  readonly session: PrepSession
  private readonly api: InterviewApi
  private listeners = new Set<() => void>()
  private persisted: Record<string, number> = {}
  private evaluations: Record<string, InterviewEvaluation> = {}
  private saves = new Map<string, Promise<void>>()
  private timer?: ReturnType<typeof setTimeout>
  private autosave = false
  moving = false
  awaitingFeedback = false
  private checkingFeedback = false
  private draft: Draft = {
    index: 0, answers: {}, versions: {}, pending: null, feedback: null, completing: false, result: null, error: ''
  }

  constructor(session: PrepSession, api: InterviewApi, saved?: StoredPrepSession) {
    this.session = session
    this.api = api
    if (saved?.result) {
      this.draft = { ...this.draft, result: saved.result }
    } else if (saved) {
      this.persisted = { ...saved.answerVersions }
      this.evaluations = Object.fromEntries(Object.entries(saved.evaluations ?? {}).filter(([, value]) => isInterviewEvaluation(value)))
      const next = session.questions.findIndex(q => !this.evaluations[q.id])
      const index = saved.currentQuestionIndex ?? (next < 0 ? session.questions.length - 1 : next)
      this.awaitingFeedback = !!saved.pendingEvaluationIds?.includes(session.questions[index].id)
      this.draft = { ...this.draft, index, answers: saved.answers, versions: saved.answerVersions,
        feedback: this.evaluations[session.questions[index].id] ?? null }
    }
  }

  getSnapshot = () => this.draft
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private update(change: Partial<Draft>) {
    this.draft = { ...this.draft, ...change }
    this.listeners.forEach(listener => listener())
  }

  private get questionId() { return this.session.questions[this.draft.index].id }

  get unsaved() { return (this.draft.versions[this.questionId] ?? 0) > (this.persisted[this.questionId] ?? 0) }
  enableAutosave() { this.autosave = true }

  async checkFeedback() {
    if (!this.awaitingFeedback || this.checkingFeedback || !this.api.retrieve) return
    const id = this.questionId, version = this.draft.versions[id]
    this.checkingFeedback = true
    try {
      const saved = await this.api.retrieve('interview', this.session.id)
      if (!this.awaitingFeedback || this.questionId !== id || this.draft.versions[id] !== version) return
      this.awaitingFeedback = !!saved.pendingEvaluationIds?.includes(id)
      if (saved.result) { this.awaitingFeedback = false; this.update({ result: saved.result }); return }
      if (saved.answerVersions[id] !== version) throw new Error('A newer draft was saved. Reopen your session to review it.')
      const feedback = saved.evaluations?.[id]
      if (feedback && !isInterviewEvaluation(feedback)) throw new Error('Saved feedback was incomplete. Please evaluate again.')
      if (feedback) this.evaluations[id] = feedback
      this.update({ feedback: feedback ?? null, error: '' })
    } catch (err) {
      if (this.questionId === id && this.draft.versions[id] === version) this.update({ error: err instanceof Error ? err.message : 'Unable to retrieve feedback.' })
    } finally { this.checkingFeedback = false }
  }

  private save(id: string, answer: string, version: number): Promise<void> {
    if (this.persisted[id] === version) return Promise.resolve()
    const key = id + ':' + version
    const pending = this.saves.get(key)
    if (pending) return pending
    const write = this.api.save('interview', this.session.id, { [id]: answer }, { [id]: version }).then(ack => {
      if (ack.stale.length) throw new Error('A newer answer is already saved. Resume the session to see it.')
      this.persisted[id] = Math.max(this.persisted[id] ?? 0, version)
    }).finally(() => this.saves.delete(key))
    this.saves.set(key, write)
    return write
  }

  async flushDraft() {
    clearTimeout(this.timer)
    if (!this.unsaved) return true
    const id = this.questionId, version = this.draft.versions[id]
    try {
      await this.save(id, this.draft.answers[id], version)
      if (this.draft.versions[id] === version) this.update({ error: '' })
      return !this.unsaved
    } catch (err) {
      if (this.draft.versions[id] === version) this.update({ error: err instanceof Error ? err.message : 'Draft was not saved.' })
      return false
    }
  }

  edit(answer: string) {
    const { answers, versions, completing, result } = this.draft
    const id = this.questionId
    if (this.moving || completing || result || answer === answers[id]) return
    this.awaitingFeedback = false
    delete this.evaluations[id]
    this.update({ answers: { ...answers, [id]: answer }, versions: { ...versions, [id]: (versions[id] ?? 0) + 1 },
      pending: null, feedback: null, error: '' })
    if (this.autosave) {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.flushDraft(), 350)
    }
  }

  private isCurrent(request: EvaluationRequest) {
    return this.draft.pending === request && this.session.id === request.sessionId
      && this.questionId === request.questionId && this.draft.versions[request.questionId] === request.version
  }

  async evaluate() {
    const { pending, feedback, completing, result, answers, versions } = this.draft
    const id = this.questionId
    const answer = answers[id]
    if (this.awaitingFeedback || pending || feedback || completing || result || !answer?.trim()) return
    const request = { sessionId: this.session.id, questionId: id, version: versions[id] || 1 }
    clearTimeout(this.timer)
    this.update({ pending: request, error: '', versions: { ...versions, [id]: request.version } })
    try {
      await this.save(id, answer, request.version)
      if (!this.isCurrent(request)) return
      const response = await this.api.evaluate('interview', id, answer, request.sessionId, request.version)
      if (!this.isCurrent(request)) return
      if (!isInterviewEvaluation(response)) throw new Error('The evaluation response was incomplete. Please try again.')
      this.evaluations[id] = response
      this.update({ feedback: response, pending: null })
    } catch (error) {
      if (this.isCurrent(request)) this.update({ pending: null, error: error instanceof Error ? error.message : 'Unable to evaluate this answer.' })
    }
  }

  async next() {
    if (this.moving || !this.draft.feedback || this.draft.index >= this.session.questions.length - 1) return
    const index = this.draft.index + 1
    this.moving = true
    this.update({ error: '' })
    try {
      if (this.api.position) await this.api.position('interview', this.session.id, index, this.draft.index)
      this.update({ index, feedback: this.evaluations[this.session.questions[index].id] ?? null, pending: null })
    } catch (err) { this.update({ error: err instanceof Error ? err.message : 'Unable to save question position.' }) }
    finally { this.moving = false; this.update({}) }
  }

  async complete() {
    const { pending, feedback, completing, result, answers, versions, index } = this.draft
    if (pending || !feedback || completing || result || index !== this.session.questions.length - 1) return
    this.update({ completing: true, error: '' })
    try {
      const completed = await this.api.submit('interview', this.session.id, {
        answers: Object.fromEntries(Object.entries(answers).filter(([id]) => versions[id])), answerVersions: versions, requireEvaluatedAnswers: true
      })
      if (this.draft.completing) this.update({ result: completed, completing: false })
    } catch (error) {
      if (this.draft.completing) this.update({ completing: false, error: error instanceof Error ? error.message : 'Unable to complete interview.' })
    }
  }

  leave(saveDraft = true) {
    clearTimeout(this.timer)
    if (this.autosave && saveDraft) void this.flushDraft()
    this.autosave = false
    if (this.draft.pending || this.draft.completing) this.update({ pending: null, completing: false })
  }
}
