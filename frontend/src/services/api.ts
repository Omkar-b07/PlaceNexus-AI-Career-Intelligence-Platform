import type { CareerAnalysis, CareerHistoryDetail, CareerHistorySummary, InstantPlanDurationHours, InstantSkillPlan, LearningResource, ResumeData } from '../types/career'
import type { CareerRoadmap, RoadmapEvidence, RoadmapSummary, RoadmapEvidenceMode } from '../types/careerRoadmap'
import type { ApplicationTrackingResult, DriveAnalytics, InAppNotification, JdAnalysis, LegacyResumeItem, PlacementApplication, PlacementJob, ProfileCompletion, StudentAccountStatus, StudentAnalysisSource, StudentDirectoryEdit, StudentProfile, TpoApplication, TpoDashboard, TpoNotification, TpoStudent, TpoStudentDetail } from '../types/placement'
import { clearAuthSession, getAuthToken } from './auth'
import { readActiveList, readDashboard, readHistory, readResult, readSession, readStoredSession, readTopics } from './preparationResponses'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

type AnalysisPayload = Partial<CareerAnalysis>

type PlanStep = CareerAnalysis['plan30Days'][number]

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
    this.name = 'ApiRequestError'
  }
}

const defaultBreakdown: CareerAnalysis['scoreBreakdown'] = {
  skillsMatch: 0, experienceMatch: 0, projectMatch: 0, educationMatch: null,
  weights: { skills: 0.6, experience: 0.2, projects: 0.2, education: 0 }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

function normalizePlan(value: unknown): PlanStep[] {
  if (!Array.isArray(value)) return []
  return value.map((step, index) => {
    const item = step && typeof step === 'object' ? step as Record<string, unknown> : {}
    const resourceList = Array.isArray(item.resources) ? item.resources : []
    return {
      week: Number(item.week) || index + 1,
      title: String(item.title || `Week ${index + 1}`),
      goal: String(item.goal || ''),
      tasks: stringArray(item.tasks),
      expectedEvidence: String(item.expectedEvidence || ''),
      interviewPreparation: String(item.interviewPreparation || ''),
      resources: resourceList.filter((resource) => resource && typeof resource === 'object').map((resource) => resource as LearningResource)
    }
  })
}

function normalizeAnalysis(payload: AnalysisPayload): CareerAnalysis {
  const breakdown = payload.scoreBreakdown
    ? {
        skillsMatch: Number(payload.scoreBreakdown.skillsMatch ?? 0),
        experienceMatch: Number(payload.scoreBreakdown.experienceMatch ?? 0),
        projectMatch: Number(payload.scoreBreakdown.projectMatch ?? 0),
        educationMatch: payload.scoreBreakdown.educationMatch === null ? null : Number(payload.scoreBreakdown.educationMatch ?? 0),
        weights: {
          skills: Number(payload.scoreBreakdown.weights?.skills ?? 0.6),
          experience: Number(payload.scoreBreakdown.weights?.experience ?? 0.2),
          projects: Number(payload.scoreBreakdown.weights?.projects ?? 0.2),
          education: Number(payload.scoreBreakdown.weights?.education ?? 0)
        }
      }
    : defaultBreakdown

  return {
    historyId: typeof payload.historyId === 'string' ? payload.historyId : undefined,
    matchPercentage: Number(payload.matchPercentage ?? 0),
    matchingSkills: stringArray(payload.matchingSkills),
    missingSkills: stringArray(payload.missingSkills),
    experienceMatch: Number(payload.experienceMatch ?? 0),
    projectMatch: Number(payload.projectMatch ?? 0),
    scoreBreakdown: breakdown,
    scoreExplanation: payload.scoreExplanation ?? { formula: '', components: [], reasons: [] },
    skillEvidence: Array.isArray(payload.skillEvidence) ? payload.skillEvidence : [],
    prioritizedGaps: Array.isArray(payload.prioritizedGaps) ? payload.prioritizedGaps : [],
    recommendations: stringArray(payload.recommendations),
    plan30Days: normalizePlan(payload.plan30Days)
  }
}

function normalizeHistorySummary(value: unknown): CareerHistorySummary {
  const item = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    id: String(item.id || ''),
    resumeName: String(item.resumeName || 'Uploaded resume'),
    jobPreview: String(item.jobPreview || ''),
    matchPercentage: Number(item.matchPercentage || 0),
    missingSkills: stringArray(item.missingSkills),
    createdAt: String(item.createdAt || '')
  }
}

function normalizeHistoryDetail(value: unknown): CareerHistoryDetail {
  const item = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const resume = item.resume && typeof item.resume === 'object' ? item.resume as Partial<ResumeData> : {}
  return {
    ...normalizeHistorySummary(item),
    resume: {
      originalName: String(resume.originalName || 'Uploaded resume'),
      fileType: typeof resume.fileType === 'string' ? resume.fileType : undefined,
      size: Number(resume.size || 0),
      resumeText: String(resume.resumeText || '')
    },
    jobDescription: String(item.jobDescription || ''),
    analysis: normalizeAnalysis((item.analysis || {}) as AnalysisPayload)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  const headers = new Headers(init?.headers)
  const token = getAuthToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers })
  } catch {
    throw new Error('Unable to connect to the analysis service. Please make sure the backend is running.')
  }

  let payload: { data?: T; error?: { message?: string; code?: string } } | null = null
  try {
    payload = await response.json()
  } catch {
    throw new Error('The analysis service returned an invalid response.')
  }
  if (!response.ok) {
    if (response.status === 401) clearAuthSession()
    throw new ApiRequestError(payload?.error?.message || 'Something went wrong.', response.status, payload?.error?.code)
  }
  if (!payload || !('data' in payload)) throw new Error('The analysis service returned an incomplete response.')
  return payload.data as T
}

export function uploadResume(file: File) {
  const body = new FormData()
  body.append('resume', file)
  return request<{ resume: ResumeData }>('/resume/upload', { method: 'POST', body })
}

export function analyzeResume(resume: ResumeData, jobDescription: string, addedSkills: string[] = []) {
  return request<AnalysisPayload>('/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      resumeText: resume.resumeText,
      resumeName: resume.originalName,
      resumeFileType: resume.fileType,
      resumeSize: resume.size,
      jobDescription,
      addedSkills
    })
  }).then(normalizeAnalysis)
}

export function simulateCareer(resumeText: string, description: string, addedSkills: string[]) {
  return request<{ readinessScore: number; scoreChange: number; analysis?: AnalysisPayload }>('/career/simulate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resumeText, jobDescription: description, addedSkills }) }).then((result) => ({ ...result, analysis: normalizeAnalysis(result.analysis || {}) }))
}

export function getCareerHistory() {
  return request<{ items?: unknown[] }>('/career/history').then((result) => Array.isArray(result.items) ? result.items.map(normalizeHistorySummary).filter((item) => item.id) : [])
}

export function getCareerHistoryItem(historyId: string) {
  return request<unknown>(`/career/history/${encodeURIComponent(historyId)}`).then(normalizeHistoryDetail)
}

export function getInstantSkillPlan(durationHours: InstantPlanDurationHours = 12, analysisId?: string) {
  return request<InstantSkillPlan>('/api/plan/instant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ durationHours, analysisId: analysisId || undefined })
  })
}

export function fetchSavedInstantPlan() {
  return request<InstantSkillPlan>('/api/plan/instant', { method: 'GET' })
}

export function getRoadmapEvidence() {
  return request<RoadmapEvidence>('/api/career-roadmaps/evidence')
}

export function getCareerRoadmaps() {
  return request<{ items: RoadmapSummary[] }>('/api/career-roadmaps').then((result) => result.items || [])
}

export function getCareerRoadmap(roadmapId: string) {
  return request<CareerRoadmap>(`/api/career-roadmaps/${encodeURIComponent(roadmapId)}`)
}

export function generateCareerRoadmap(input: {
  jobId?: string
  jobDescription?: string
  targetRole?: string
  evidenceMode: RoadmapEvidenceMode
  weeks: 2 | 4 | 6 | 8
  preferences: { budget: 'ANY' | 'FREE' | 'PAID'; difficulty: 'ANY' | 'Beginner' | 'Intermediate' | 'Advanced'; hoursPerWeek: number }
}) {
  return request<CareerRoadmap>('/api/career-roadmaps/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input)
  })
}

export function regenerateCareerRoadmap(roadmapId: string) {
  return request<CareerRoadmap>(`/api/career-roadmaps/${encodeURIComponent(roadmapId)}/regenerate`, { method: 'POST' })
}

export function updateCareerRoadmapTask(roadmapId: string, taskId: string, completed: boolean) {
  return request<CareerRoadmap>(`/api/career-roadmaps/${encodeURIComponent(roadmapId)}/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ completed })
  })
}

export function updateResourceProgress(resourceType: 'courses' | 'certifications', resourceId: string, status: string) {
  return request<{ resourceType: string; resourceId: string; status: string }>(
    `/api/recommendations/${resourceType}/${encodeURIComponent(resourceId)}/progress`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }
  )
}

export function getRecommendationCatalog(resourceType: 'courses' | 'certifications') {
  return request<{ items: { id: string; progress: string | null }[] }>(`/api/recommendations/${resourceType}`)
    .then((result) => result.items || [])
}

export function saveRecommendedResource(resourceType: 'courses' | 'certifications', resourceId: string) {
  return request<{ resourceType: string; resourceId: string; status: string }>(
    `/api/recommendations/${resourceType}/${encodeURIComponent(resourceId)}/save`,
    { method: 'POST' }
  )
}


export function getStudentProfile() {
  return request<{ profile: StudentProfile; completion: ProfileCompletion }>('/profile')
}

export function updateStudentProfile(profile: Partial<StudentProfile>) {
  return request<{ profile: StudentProfile; completion: ProfileCompletion }>('/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) })
}

export function profilePhotoUrl(value: string | null | undefined) {
  if (typeof value !== 'string' || !value.trim()) return null
  const relativeUrl = value.startsWith('/')
  if (relativeUrl && !value.startsWith('/profile-photos/')) return null
  try {
    const resolved = new URL(value, API_URL)
    return ['http:', 'https:'].includes(resolved.protocol) ? resolved.toString() : null
  } catch { return null }
}

export function uploadProfilePhoto(file: File) {
  const body = new FormData()
  body.append('photo', file)
  return request<{ profile: StudentProfile; completion: ProfileCompletion }>('/profile/photo', { method: 'POST', body })
}

export function removeProfilePhoto() {
  return request<{ profile: StudentProfile; completion: ProfileCompletion }>('/profile/photo', { method: 'DELETE' })
}

export function getOnCampusJobs() {
  return request<{ items: PlacementJob[] }>('/jobs/on-campus').then((result) => result.items || [])
}

export function getOffCampusJobs() {
  return request<{ items: PlacementJob[]; availability: 'refreshed' | 'cached' | 'not_configured' | 'unavailable'; message: string | null; updatedAt: string | null }>('/jobs/off-campus')
}

export type CampusJobInput = {
  companyName: string; role: string; jobDescription: string; ctc: string; ctcLpa: number | null; location: string; deadline: string
  jdAnalysis: JdAnalysis | null; eligibleBranches: string[]; minimumCgpa: number | null; maximumBacklogs: number | null; graduationYears: number[]; employmentType: string; additionalCriteria: string
}

export function getManagedCampusJobs() {
  return request<{ items: PlacementJob[] }>('/jobs/manage/on-campus').then((result) => result.items || [])
}

export function createCampusJob(input: CampusJobInput) {
  return request<PlacementJob>('/jobs/on-campus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
}

export function analyzeCampusJobDescription(jobDescription: string) {
  return request<JdAnalysis>('/jobs/on-campus/analyze-jd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobDescription }) })
}

export function updateCampusJob(jobId: string, input: Partial<CampusJobInput>) {
  return request<PlacementJob>(`/jobs/on-campus/${encodeURIComponent(jobId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
}

export function setCampusJobStatus(jobId: string, action: 'publish' | 'unpublish' | 'close') {
  return request<PlacementJob>(`/jobs/on-campus/${encodeURIComponent(jobId)}/${action}`, { method: 'POST' })
}

export function archiveCampusJob(jobId: string) {
  return request<PlacementJob>(`/jobs/on-campus/${encodeURIComponent(jobId)}`, { method: 'DELETE' })
}

export function getCampusJobApplications(jobId: string) {
  return request<{ items: PlacementApplication[] }>(`/jobs/on-campus/${encodeURIComponent(jobId)}/applications`).then((result) => result.items || [])
}

export function getEligibleCampusStudents(jobId: string) {
  return request<{ items: { studentId: string; profile: Pick<StudentProfile, 'fullName' | 'branch' | 'cgpa' | 'graduationYear'> }[] }>(`/jobs/on-campus/${encodeURIComponent(jobId)}/eligible-students`).then((result) => result.items || [])
}

export function getCampusDriveAnalytics(jobId: string, analysisSource: StudentAnalysisSource = 'profile') {
  const query = new URLSearchParams({ analysisSource })
  return request<DriveAnalytics>(`/jobs/on-campus/${encodeURIComponent(jobId)}/analytics?${query.toString()}`)
}

export function getTpoDashboard() {
  return request<TpoDashboard>('/tpo/dashboard')
}

export function getTpoStudents(status: StudentAccountStatus | 'all' = 'active') {
  return request<{ items: TpoStudent[] }>(`/tpo/students?status=${status}`).then(result => {
    if (!Array.isArray(result?.items)) throw new Error('The directory returned an incomplete student list.')
    return result.items
  })
}

export function getTpoStudent(studentId: string) {
  return request<TpoStudentDetail>(`/tpo/students/${encodeURIComponent(studentId)}`)
}

export function editDirectoryStudent(id: string, fields: Partial<StudentDirectoryEdit>) {
  return request<{ saved: boolean }>(`/tpo/students/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields)
  })
}

export function setDirectoryStudentStatus(id: string, status: StudentAccountStatus, expectedStatus: StudentAccountStatus) {
  return request<{ studentStatus: StudentAccountStatus }>(`/tpo/students/${encodeURIComponent(id)}/status`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, expectedStatus, confirmed: true })
  })
}

export function getTpoApplications() {
  return request<{ items: TpoApplication[] }>('/tpo/applications').then((result) => result.items || [])
}

export function getTpoNotifications() {
  return request<{ items: TpoNotification[] }>('/tpo/notifications').then((result) => result.items || [])
}

export function getLegacyResumeInventory() {
  return request<{ items: LegacyResumeItem[] }>('/tpo/legacy-resumes').then((result) => result.items || [])
}

export function assignLegacyResume(legacyResumeId: string, input: { studentId: string; replaceExisting: boolean; confirmed: boolean }) {
  return request<{ legacyResume: LegacyResumeItem; studentId: string; analysisStatus: string; assignedAt: string }>(`/tpo/legacy-resumes/${encodeURIComponent(legacyResumeId)}/assign`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  })
}

export async function getLegacyResumePreviewBlob(legacyResumeId: string) {
  const headers = new Headers()
  const token = getAuthToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let response: Response
  try {
    response = await fetch(`${API_URL}/tpo/legacy-resumes/${encodeURIComponent(legacyResumeId)}/preview`, { headers })
  } catch {
    throw new Error('Unable to load the secure resume preview.')
  }
  if (!response.ok) {
    let payload: { error?: { message?: string; code?: string } } | null = null
    try { payload = await response.json() } catch { /* a non-JSON error is still safely handled below */ }
    if (response.status === 401) clearAuthSession()
    throw new ApiRequestError(payload?.error?.message || 'Unable to load the secure resume preview.', response.status, payload?.error?.code)
  }
  return { blob: await response.blob(), contentType: response.headers.get('content-type') || '' }
}

export function updateCampusApplicationStatus(applicationId: string, status: string) {
  return request<PlacementApplication>(`/jobs/manage/applications/${encodeURIComponent(applicationId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
}

export function getApplications() {
  return request<{ items: PlacementApplication[] }>('/applications').then((result) => result.items || [])
}

export function applyToPlacementJob(jobId: string) {
  return request<ApplicationTrackingResult>('/applications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }) })
}

export function getNotifications() {
  return request<{ items: InAppNotification[]; unreadCount: number }>('/notifications')
}

export function markNotificationRead(notificationId: string) {
  return request<InAppNotification>(`/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PUT' })
}

export function markAllNotificationsRead() {
  return request<{ updated: number }>('/notifications/read-all', { method: 'PUT' })
}

export type DsaProblem = { id: string; title: string; difficulty: string; topics: string[]; url: string | null; status: 'solved' | 'unsolved' }
type DsaProblemResponse = { problems: DsaProblem[]; pagination: { page: number; limit: number; total: number } }
export type DsaDashboard = { totalQuestions: number; solved: number; completionPercentage: number; currentStreak: number; longestStreak: number; activity: { date: string; solvedCount: number }[]; difficultyCounts: Record<string, number> }
export function getDsaProblems(filters: { search?: string; difficulty?: string; topic?: string; status?: 'all' | 'solved' | 'unsolved'; page?: number; limit?: number }) { const params = new URLSearchParams(); Object.entries(filters).forEach(([key, value]) => { if (value !== undefined && value !== '') params.set(key, String(value)) }); return request<DsaProblemResponse>(`/api/dsa/problems?${params.toString()}`) }
export function getDsaTopics() { return request<{ items: string[] }>('/api/dsa/topics').then((result) => result.items || []) }
export function getDsaDifficulties() { return request<{ items: string[] }>('/api/dsa/difficulties').then((result) => result.items || []) }
export function getDsaDashboard() { return request<DsaDashboard>('/api/dsa/dashboard') }
export function updateDsaProblemStatus(problemId: string, status: 'solved' | 'unsolved') { return request<{ dashboard: DsaDashboard }>(`/api/dsa/problems/${encodeURIComponent(problemId)}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }) }

export type PrepDashboard = {
  availableQuestions: number
  topicCount: number
  categoryCounts: Record<string, number>
  totalQuestionsAttempted: number
  correctAnswers: number
  accuracy: number | null
  averageTimePerQuestion: number | null
  mockTestsCompleted: number
  practiceSessionsCompleted: number
  timedTestsCompleted: number
  overallProgress: number
  topicPerformance: { topic: string; attempted: number; correct: number; accuracy: number }[]
  recommendedTopics: string[]
  recentActivity: PrepHistoryItem[]
}
export type PrepHistoryItem = {
  incorrect: number
  unattempted: number
  id: string
  title: string
  mode: string
  totalQuestions: number
  correct: number
  attempted: number
  accuracy: number | null
  elapsedSeconds: number | null
  completedAt: string | null
}
export type PrepQuestion = {
  id: string
  category: string
  topic: string
  subtopic: string
  type: 'mcq' | 'descriptive' | 'discussion'
  difficulty: string
  question: string
  options: string[]
  supportingData?: Record<string, number> | null
  discussionGuidance?: Record<string, unknown> | null
  correctAnswer?: string
  explanation?: string
  source: string
  verificationStatus: string
}
export type PrepSession = { id: string; mode: string; durationSeconds: number | null; questions: PrepQuestion[]; startedAt: string; deadlineAt: string | null; serverNow: string }
export type StoredPrepSession = PrepSession & {
  currentQuestionIndex?: number | null
  status: 'active' | 'expired' | 'completed'
  answers: Record<string, string>
  answerVersions: Record<string, number>
  evaluations?: Record<string, InterviewEvaluation>
  pendingEvaluationIds?: string[]
  result?: PrepResult
}
export type InterviewEvaluation = {
  source: 'Reviewed answer key' | 'Gemini evaluation' | 'Deterministic fallback'
  isCorrect: boolean | null
  referenceAnswer: string
  explanation: string
  feedback: Record<string, unknown>
}
export type PrepResult = {
  sessionId: string
  completionReason: 'expired' | 'submitted'
  total: number
  attempted: number
  correct: number
  incorrect: number
  unattempted: number
  accuracy: number | null
  elapsedSeconds: number | null
  averageTimePerQuestion: number | null
  weakTopics: string[]
  recommendedTopics: string[]
  results: { questionId: string; question: string; answer: string | null; correctAnswer: string | null; isCorrect: boolean | null; explanation: string; topic: string; evaluation?: InterviewEvaluation }[]
}

export function getPrepDashboard(module: 'aptitude' | 'interview') {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<PrepDashboard>(`${path}/dashboard`).then(readDashboard)
}
export type PreparationAvailability = { category: string; topic: string; difficulty: string; count: number }
export function getPrepTopics(module: 'aptitude' | 'interview') {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<{ categories: string[]; topics: string[]; availability: PreparationAvailability[] }>(`${path}/topics`).then(readTopics)
}
export function getPrepQuestions(module: 'aptitude' | 'interview', filters: { category?: string; topic?: string; difficulty?: string; page?: number; limit?: number } = {}) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => { if (value !== undefined && value !== '') params.set(key, String(value)) })
  return request<{ questions: PrepQuestion[]; pagination: { page: number; limit: number; total: number } }>(`${path}/questions?${params.toString()}`)
}
export function createPrepSession(module: 'aptitude' | 'interview', input: { mode: string; category?: string; topic?: string; difficulty?: string; questionCount: number; durationSeconds?: number; afterSessionId?: string }) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<PrepSession>(`${path}/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }).then(s => readSession(s, module))
}
export type ActivePrepSession = { id: string; status: 'active' | 'expired'; mode: string; startedAt?: string; questionCount: number }
export function getActivePrepSessions(module: 'aptitude' | 'interview') {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<{ items: ActivePrepSession[] }>(`${path}/sessions/active`, { cache: 'no-store' }).then(readActiveList)
}
export async function savePrepPosition(module: 'aptitude' | 'interview', id: string, index: number, previousIndex: number) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  const saved = await request<{ currentQuestionIndex: number }>(`${path}/sessions/${encodeURIComponent(id)}/position`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentQuestionIndex: index, previousIndex })
  })
  if (saved?.currentQuestionIndex !== index) throw new Error('Question position could not be confirmed. Please retry.')
}
type PrepCompletion = { answers?: Record<string, string>; answerVersions?: Record<string, number>; markedForReview?: string[]; requireEvaluatedAnswers?: boolean }

export function submitPrepSession(module: 'aptitude' | 'interview', sessionId: string, input: PrepCompletion) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<PrepResult>(`${path}/sessions/${encodeURIComponent(sessionId)}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }).then(r => readResult(r, sessionId))
}
export function savePrepSessionAnswers(module: 'aptitude' | 'interview', sessionId: string, answers: Record<string, string>, answerVersions: Record<string, number>) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<{ saved: number; stale: string[] }>(`${path}/sessions/${encodeURIComponent(sessionId)}/answers`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers, answerVersions }) }).then(ack => {
    if (!Number.isInteger(ack?.saved) || !Array.isArray(ack.stale) || !ack.stale.every(id => typeof id === 'string')) throw new Error('Answer save could not be confirmed. Please retry.')
    return ack
  })
}
export function completePrepSession(module: 'aptitude' | 'interview', sessionId: string, input: PrepCompletion) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<PrepResult>(`${path}/sessions/${encodeURIComponent(sessionId)}/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
}
export function getPrepPerformance(module: 'aptitude' | 'interview') {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<PrepDashboard>(`${path}/performance`)
}
export function getGroupDiscussionResources() {
  return request<{ questions: PrepQuestion[]; pagination: { page: number; limit: number; total: number } }>('/api/interview-prep/group-discussions')
}
export function getPrepHistory(module: 'aptitude' | 'interview') {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<{ items: PrepHistoryItem[] }>(`${path}/history`).then(readHistory)
}
export function getPrepSession(module: 'aptitude' | 'interview', sessionId: string) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<StoredPrepSession>(`${path}/sessions/${encodeURIComponent(sessionId)}`, { cache: 'no-store' }).then(s => readStoredSession(s, sessionId, module))
}
export function evaluatePrepAnswer(module: 'aptitude' | 'interview', questionId: string, answer: string, sessionId?: string, answerVersion?: number) {
  const path = module === 'aptitude' ? '/api/aptitude' : '/api/interview-prep'
  return request<InterviewEvaluation>(`${path}/evaluate-answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questionId, answer, sessionId, answerVersion }) })
}

export type IndustryDomain = {
  id: string
  title: string
  description: string
  focusAreas: string[]
  accent: string
  source: { sourceUrl: string; sourceTitle: string; publisher: string; verificationStatus: string; lastVerifiedAt: string | null }
}

export type IndustryAccess = {
  branch: { id: string; label: string }
  permittedDomains: { id: string; label: string }[]
}

export type IndustryJobRole = {
  id: string
  domain: { id: string; label: string }
  title: string
  description: string
  responsibilities: string[]
  requiredSkills: string[]
  recommendedTopics: string[]
  interviewTopics: string[]
  preparationPath: { title: string; detail: string }[]
  recommendedModules: string[]
  source: { verificationStatus: string }
}

export type IndustryCompany = {
  id: string
  name: string
  description: string
  domains: { id: string; label: string }[]
  relevantRoleIds: string[]
  careerPageUrl: string
  source: { sourceUrl: string; sourceTitle: string; publisher: string; verificationStatus: string; lastVerifiedAt: string | null }
  availabilityNotice: string
}

export type IndustryCourseRecommendation = {
  id: string
  title: string
  provider: string
  instructor?: string
  thumbnailUrl?: string
  skills: string[]
  matchedSkills: string[]
  difficulty?: string
  estimatedHours?: number | null
  priceStatus?: 'FREE' | 'PAID' | 'UNVERIFIED'
  price?: number | null
  currency?: string | null
  url: string
  sourceUrl: string
  sourceVerifiedAt: string | null
  sourceVerificationStatus: 'VERIFIED_PAGE' | 'VERIFIED_LISTING_URL'
  progress: 'saved' | 'in_progress' | 'completed' | null
  relevance: 'HIGHLY_RELEVANT' | 'RELATED_DOMAIN' | 'JOB_ROLE_RECOMMENDED'
  reason: string
}

export type CatalogPagination = { page: number; limit: number; total: number; totalPages: number }
type CatalogFilters = { search?: string; domainId?: string; page?: number; limit?: number }

function catalogQuery(filters: CatalogFilters) {
  const params = new URLSearchParams()
  Object.entries(filters).forEach(([key, value]) => { if (value !== undefined && value !== '') params.set(key, String(value)) })
  return params.toString() ? `?${params.toString()}` : ''
}

export function getIndustryPreparationAccess() {
  return request<IndustryAccess>('/api/industry-preparation/access')
}

export function getIndustryCourseRecommendations(roleId?: string) {
  const query = roleId ? `?roleId=${encodeURIComponent(roleId)}` : ''
  return request<{
    branch: IndustryAccess['branch']
    domains: IndustryAccess['permittedDomains']
    selectedRole: { id: string; title: string; domain: { id: string; label: string } } | null
    items: IndustryCourseRecommendation[]
  }>(`/api/industry-preparation/recommended-courses${query}`)
}

export function getIndustryDomains(filters: CatalogFilters = {}) {
  return request<{ industries: IndustryDomain[]; pagination: CatalogPagination; access: IndustryAccess }>(`/api/industry-preparation/industries${catalogQuery(filters)}`)
}

export function getIndustryDomain(industryId: string) {
  return request<{ industry: IndustryDomain; jobRoles: IndustryJobRole[]; companies: IndustryCompany[]; access: IndustryAccess }>(`/api/industry-preparation/industries/${encodeURIComponent(industryId)}`)
}

export function getIndustryJobRoles(filters: CatalogFilters = {}) {
  return request<{ jobRoles: IndustryJobRole[]; pagination: CatalogPagination; access: IndustryAccess }>(`/api/industry-preparation/job-roles${catalogQuery(filters)}`)
}

export function getIndustryJobRole(roleId: string) {
  return request<{ role: IndustryJobRole; companies: IndustryCompany[]; access: IndustryAccess }>(`/api/industry-preparation/job-roles/${encodeURIComponent(roleId)}`)
}

export function getIndustryCompanies(filters: CatalogFilters = {}) {
  return request<{ companies: IndustryCompany[]; pagination: CatalogPagination; access: IndustryAccess }>(`/api/industry-preparation/companies${catalogQuery(filters)}`)
}

export function getIndustryCompany(companyId: string) {
  return request<{ company: IndustryCompany; jobRoles: IndustryJobRole[]; access: IndustryAccess }>(`/api/industry-preparation/companies/${encodeURIComponent(companyId)}`)
}
