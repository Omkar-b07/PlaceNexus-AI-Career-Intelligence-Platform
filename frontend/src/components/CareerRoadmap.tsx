import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Award, BookOpen, Check, Circle, LoaderCircle, RefreshCcw, Sparkles } from 'lucide-react'
import { matchesSkillFilter } from '../../../shared/skillNormalization.mjs'
import {
  generateCareerRoadmap,
  getDsaProblems,
  getDsaTopics,
  getCareerRoadmap,
  getCareerRoadmaps,
  getOnCampusJobs,
  getRecommendationCatalog,
  getRoadmapEvidence,
  regenerateCareerRoadmap,
  updateCareerRoadmapTask,
  updateResourceProgress
} from '../services/api'
import type { CareerRoadmap, RoadmapEvidence, RoadmapEvidenceMode, RoadmapSummary } from '../types/careerRoadmap'
import type { PlacementJob } from '../types/placement'
import type { DsaProblem } from '../services/api'

type RoadmapWeeks = 2 | 4 | 6 | 8
type Budget = 'ANY' | 'FREE' | 'PAID'
type Difficulty = 'ANY' | 'Beginner' | 'Intermediate' | 'Advanced'
type RoadmapRequest = Parameters<typeof generateCareerRoadmap>[0]

const resumeIsAvailable = (state: RoadmapEvidence['resumeAvailability']) => state === 'PARSED' || state === 'PARSING_PENDING'

export default function CareerRoadmap() {
  const [evidence, setEvidence] = useState<RoadmapEvidence | null>(null)
  const [jobs, setJobs] = useState<PlacementJob[]>([])
  const [savedRoadmaps, setSavedRoadmaps] = useState<RoadmapSummary[]>([])
  const [roadmap, setRoadmap] = useState<CareerRoadmap | null>(null)
  const [retryInput, setRetryInput] = useState<RoadmapRequest | null>(null)
  const [selectedJob, setSelectedJob] = useState('')
  const [jobDescription, setJobDescription] = useState('')
  const [targetRole, setTargetRole] = useState('')
  const [evidenceMode, setEvidenceMode] = useState<RoadmapEvidenceMode>('profile')
  const [weeks, setWeeks] = useState<RoadmapWeeks>(4)
  const [budget, setBudget] = useState<Budget>('ANY')
  const [difficulty, setDifficulty] = useState<Difficulty>('ANY')
  const [hoursPerWeek, setHoursPerWeek] = useState(6)
  const [providerFilter, setProviderFilter] = useState('')
  const [skillFilter, setSkillFilter] = useState('')
  const [resourceBudget, setResourceBudget] = useState('ANY')
  const [resourceDifficulty, setResourceDifficulty] = useState('ANY')
  const [showAllCourses, setShowAllCourses] = useState(false)
  const [resourceProgress, setResourceProgress] = useState<Record<string, string> | null>()
  const [dsaRecommendations, setDsaRecommendations] = useState<{ topic: string; problems: DsaProblem[] }[]>([])
  const [dsaError, setDsaError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [pendingAction, setPendingAction] = useState('')
  const [error, setError] = useState('')

  const activeResourceFilters = [
    providerFilter.trim() ? `provider/title “${providerFilter.trim()}”` : '',
    skillFilter.trim() ? `skill “${skillFilter.trim()}”` : '',
    resourceBudget !== 'ANY' ? `price status “${resourceBudget.toLowerCase()}”` : '',
    resourceDifficulty !== 'ANY' ? `difficulty “${resourceDifficulty}”` : ''
  ].filter(Boolean)

  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.allSettled([getRoadmapEvidence(), getOnCampusJobs(), getCareerRoadmaps()])
      .then(([evidenceResult, jobsResult, roadmapsResult]) => {
        if (!active) return
        const failures: string[] = []
        if (evidenceResult.status === 'fulfilled') setEvidence(evidenceResult.value)
        else failures.push('Unable to load your evidence options.')
        if (jobsResult.status === 'fulfilled') setJobs(jobsResult.value)
        else failures.push('Saved placement jobs are unavailable.')
        if (roadmapsResult.status === 'fulfilled') setSavedRoadmaps(roadmapsResult.value)
        else failures.push('Saved roadmaps are unavailable.')
        if (failures.length) setError(failures.join(' '))
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!roadmap?.dsaTopics.length) {
      setDsaRecommendations([])
      setDsaError('')
      return
    }
    let active = true
    const loadProblems = async () => {
      try {
        const catalogTopics = await getDsaTopics()
        const entries = await Promise.all(roadmap.dsaTopics.map(async (topic) => {
          const normalized = topic.topic.toLowerCase().replace(/[^a-z0-9]/g, '')
          const match = catalogTopics.find((value) => value.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized)
            || catalogTopics.find((value) => value.toLowerCase().includes(topic.topic.toLowerCase()))
          if (!match) return { topic: topic.topic, problems: [] }
          const result = await getDsaProblems({ topic: match, status: 'all', limit: 3 })
          return { topic: match, problems: result.problems }
        }))
        if (active) {
          setDsaRecommendations(entries)
          setDsaError('')
        }
      } catch (err) {
        if (active) {
          setDsaRecommendations([])
          setDsaError(err instanceof Error ? err.message : 'DSA problem recommendations are currently unavailable.')
        }
      }
    }
    void loadProblems()
    return () => { active = false }
  }, [roadmap?.id, roadmap?.roadmapVersion])

  useEffect(() => {
    if (!roadmap) return
    let active = true
    setResourceProgress(undefined)
    Promise.all([getRecommendationCatalog('courses'), getRecommendationCatalog('certifications')])
      .then(([courses, certifications]) => {
        if (!active) return
        const progress = [...courses, ...certifications].reduce<Record<string, string>>((result, item) => {
          if (item.progress) result[item.id] = item.progress
          return result
        }, {})
        setResourceProgress(progress)
      })
      .catch((err: unknown) => {
        if (active) {
          setResourceProgress(null)
          setError(err instanceof Error ? err.message : 'Unable to load saved learning progress.')
        }
      })
    return () => { active = false }
  }, [roadmap?.id, roadmap?.roadmapVersion])

  const courseFilterResult = useMemo(() => {
    const courses = roadmap?.courseRecommendations || []
    const providerMatches = courses.filter((course) => {
      const query = `${course.title} ${course.provider}`.toLowerCase()
      return !providerFilter || query.includes(providerFilter.toLowerCase())
    })
    const skillMatches = providerMatches.filter((course) =>
      matchesSkillFilter(course.skills, skillFilter)
    )
    const priceMatches = skillMatches.filter((course) =>
      resourceBudget === 'ANY' || !course.priceStatus || course.priceStatus === resourceBudget
    )
    const items = priceMatches.filter((course) =>
      resourceDifficulty === 'ANY' || !course.difficulty || course.difficulty === resourceDifficulty
    )
    const exclusions = courses.flatMap((course) => {
      const reasons = []
      const query = `${course.title} ${course.provider}`.toLowerCase()
      if (providerFilter && !query.includes(providerFilter.toLowerCase())) reasons.push('provider/title filter')
      if (!matchesSkillFilter(course.skills, skillFilter)) reasons.push('skill filter')
      if (resourceBudget !== 'ANY' && course.priceStatus && course.priceStatus !== resourceBudget) reasons.push('price filter')
      if (resourceDifficulty !== 'ANY' && course.difficulty && course.difficulty !== resourceDifficulty) reasons.push('difficulty filter')
      return reasons.length ? [{ title: course.title, reasons }] : []
    })
    return {
      items,
      counts: [courses.length, providerMatches.length, skillMatches.length, priceMatches.length, items.length],
      exclusions
    }
  }, [roadmap, providerFilter, skillFilter, resourceBudget, resourceDifficulty])
  const visibleCourses = courseFilterResult.items

  const visibleCertifications = useMemo(() => {
    const certifications = roadmap?.certificationRecommendations || []
    return certifications.filter((certification) =>
      (!providerFilter || `${certification.name} ${certification.issuer}`.toLowerCase().includes(providerFilter.toLowerCase()))
      && matchesSkillFilter(certification.skills, skillFilter)
      && (resourceBudget === 'ANY' || !certification.costStatus || certification.costStatus === resourceBudget)
      && (resourceDifficulty === 'ANY' || !certification.difficulty || certification.difficulty === resourceDifficulty)
    )
  }, [roadmap, providerFilter, skillFilter, resourceBudget, resourceDifficulty])

  useEffect(() => {
    setShowAllCourses(false)
  }, [roadmap?.id, providerFilter, skillFilter, resourceBudget, resourceDifficulty])

  const displayedCourses = showAllCourses ? visibleCourses : visibleCourses.slice(0, 6)

  const loadSavedRoadmap = async (roadmapId: string) => {
    setBusy(true)
    setError('')
    setRetryInput(null)
    try {
      setRoadmap(await getCareerRoadmap(roadmapId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load that saved roadmap.')
    } finally {
      setBusy(false)
    }
  }

  const runGeneration = async (input: RoadmapRequest) => {
    setBusy(true)
    setError('')
    setRoadmap(null)
    let generated: CareerRoadmap
    try {
      generated = await generateCareerRoadmap(input)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate the roadmap. Please retry.')
      setRetryInput(input)
      setBusy(false)
      return
    }
    setRoadmap(generated)
    setRetryInput(null)
    try {
      setSavedRoadmaps(await getCareerRoadmaps())
      setRetryInput(null)
    } catch (err) {
      setError(err instanceof Error ? `Roadmap generated, but saved roadmaps could not be refreshed: ${err.message}` : 'Roadmap generated, but saved roadmaps could not be refreshed.')
    } finally {
      setBusy(false)
    }
  }

  const generate = async () => {
    if (!selectedJob && jobDescription.trim().length < 50) {
      setError('Select a saved job or enter a job description with at least 50 characters.')
      return
    }
    const input: RoadmapRequest = {
      ...(selectedJob ? { jobId: selectedJob } : { jobDescription: jobDescription.trim(), targetRole: targetRole.trim() }),
      evidenceMode,
      weeks,
      preferences: { budget, difficulty, hoursPerWeek }
    }
    setRetryInput(null)
    await runGeneration(input)
  }

  const toggleTask = async (taskId: string, completed: boolean) => {
    if (!roadmap) return
    setPendingAction(taskId)
    setError('')
    setRetryInput(null)
    try {
      setRoadmap(await updateCareerRoadmapTask(roadmap.id, taskId, completed))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update task progress.')
    } finally {
      setPendingAction('')
    }
  }

  const regenerate = async () => {
    if (!roadmap || !window.confirm('Regenerate this roadmap? This replaces the current AI plan and resets its task checklist.')) return
    setBusy(true)
    setError('')
    setRetryInput(null)
    try {
      const updated = await regenerateCareerRoadmap(roadmap.id)
      setRoadmap(updated)
      setSavedRoadmaps(await getCareerRoadmaps())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to regenerate the roadmap.')
    } finally {
      setBusy(false)
    }
  }

  const updateProgress = async (resourceType: 'courses' | 'certifications', id: string, status: string) => {
    setPendingAction(id)
    setError('')
    setRetryInput(null)
    try {
      await updateResourceProgress(resourceType, id, status)
      setResourceProgress((current) => ({ ...current, [id]: status }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save learning progress.')
    } finally {
      setPendingAction('')
    }
  }

  const totalTasks = roadmap?.weeklyPlan.reduce((total, week) => total + week.tasks.length, 0) || 0
  const completedTasks = roadmap?.weeklyPlan.reduce((total, week) => total + week.tasks.filter((task) => task.completed).length, 0) || 0

  return (
    <div className="roadmap-page">
      <section className="roadmap-intro">
        <div>
          <p className="eyebrow">CAREER ROADMAP</p>
          <h1>Turn a role into a <em>plan you can follow.</em></h1>
          <p>Use one evidence source, map your job-specific gaps, and track preparation, learning, and interview practice in one place.</p>
        </div>
        <Sparkles aria-hidden="true" size={28} />
      </section>

      {error && <div className="roadmap-error" role="alert">{error}{retryInput && <button type="button" onClick={() => void runGeneration(retryInput)} disabled={busy}>Retry generation</button>}</div>}

      {loading ? (
        <div className="roadmap-state" role="status"><LoaderCircle className="spin" /> Loading your roadmap options…</div>
      ) : (
        <>
          <section className="single-panel roadmap-builder">
            <div className="section-heading">
              <div><p className="eyebrow">BUILD A ROADMAP</p><h2>Choose role, evidence, and pace</h2></div>
              <Sparkles aria-hidden="true" />
            </div>

            <label className="roadmap-field">
              <span>Existing placement job</span>
              <select value={selectedJob} onChange={(event) => setSelectedJob(event.target.value)}>
                <option value="">Enter a job description instead</option>
                {jobs.map((job) => <option value={job.id} key={job.id}>{job.companyName} · {job.role}</option>)}
              </select>
              <small>Saved jobs are targets only. Official placement eligibility is evaluated separately.</small>
            </label>
            {!selectedJob && (
              <>
                <label className="roadmap-field">
                  <span>Target role (optional)</span>
                  <input value={targetRole} onChange={(event) => setTargetRole(event.target.value)} maxLength={120} placeholder="e.g. Frontend Developer" />
                </label>
                <label className="roadmap-field">
                  <span>Job description</span>
                  <textarea value={jobDescription} onChange={(event) => setJobDescription(event.target.value)} maxLength={12_000} placeholder="Paste the job description you want to prepare for…" />
                  <small>{jobDescription.length.toLocaleString()} / 12,000 characters · at least 50 required</small>
                </label>
              </>
            )}

            <fieldset className="roadmap-evidence">
              <legend>Evidence source</legend>
              <label>
                <input type="radio" name="roadmap-evidence" checked={evidenceMode === 'profile'} onChange={() => setEvidenceMode('profile')} />
                <span><b>Profile Skills</b><small>{evidence?.profileSkills.length ? evidence.profileSkills.join(', ') : 'No canonical skills are listed in your profile.'}</small></span>
              </label>
              <label className={!resumeIsAvailable(evidence?.resumeAvailability || 'NO_UPLOAD') ? 'disabled' : ''}>
                <input type="radio" name="roadmap-evidence" checked={evidenceMode === 'resume'} onChange={() => setEvidenceMode('resume')} />
                <span><b>Resume Analysis</b><small>{resumeIsAvailable(evidence?.resumeAvailability || 'NO_UPLOAD')
                  ? `Parsed resume available${evidence?.resumeName ? `: ${evidence.resumeName}` : ''}. Resume text stays server-side.`
                  : evidence?.resumeAvailability === 'PARSING_FAILED'
                    ? 'The latest resume could not be parsed. Replace it or retry after fixing the file.'
                    : evidence?.resumeAvailability === 'LEGACY_METADATA'
                      ? 'A resume upload is recorded, but parsed text is unavailable. Upload a readable resume.'
                      : 'Upload a readable resume before using resume evidence.'}</small></span>
              </label>
              {evidenceMode === 'resume' && !resumeIsAvailable(evidence?.resumeAvailability || 'NO_UPLOAD') && (
                <p className="roadmap-warning"><AlertTriangle size={15} /> Resume mode is unavailable until a canonical resume has been parsed.</p>
              )}
            </fieldset>

            <div className="roadmap-options">
              <label className="roadmap-field"><span>Roadmap length</span>
                <select value={weeks} onChange={(event) => setWeeks(Number(event.target.value) as RoadmapWeeks)}>
                  {[2, 4, 6, 8].map((value) => <option value={value} key={value}>{value} weeks</option>)}
                </select>
              </label>
              <label className="roadmap-field"><span>Study hours per week</span>
                <input type="number" min={1} max={60} value={hoursPerWeek} onChange={(event) => setHoursPerWeek(Number(event.target.value))} />
              </label>
              <label className="roadmap-field"><span>Course budget</span>
                <select value={budget} onChange={(event) => setBudget(event.target.value as Budget)}>
                  <option value="ANY">Any / unverified</option><option value="FREE">Verified free</option><option value="PAID">Verified paid</option>
                </select>
              </label>
              <label className="roadmap-field"><span>Preferred difficulty</span>
                <select value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}>
                  {['ANY', 'Beginner', 'Intermediate', 'Advanced'].map((value) => <option key={value} value={value}>{value === 'ANY' ? 'Any level' : value}</option>)}
                </select>
              </label>
            </div>
            <button className="primary-button" type="button" onClick={generate} disabled={busy || (evidenceMode === 'resume' && !resumeIsAvailable(evidence?.resumeAvailability || 'NO_UPLOAD'))}>
              {busy ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}
              Generate personalized roadmap
            </button>
          </section>

          {savedRoadmaps.length > 0 && (
            <section className="single-panel roadmap-saved">
              <div className="section-heading"><div><p className="eyebrow">SAVED ROADMAPS</p><h2>Continue a previous plan</h2></div></div>
              <div className="roadmap-saved-list">
                {savedRoadmaps.map((item) => (
                  <button type="button" key={item.id} disabled={busy} onClick={() => void loadSavedRoadmap(item.id)}>
                    <span><b>{item.target.role || item.target.companyName || 'Career target'}</b><small>{item.weeks} weeks · {item.evidenceMode === 'profile' ? 'Profile Skills' : 'Resume Analysis'} · {new Date(item.generatedAt).toLocaleDateString()}</small></span>
                    <span>{item.skillMatch.matchPercentage}% fit</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {roadmap && (
            <div className="roadmap-results" aria-live="polite">
              {roadmap.stale && (
                <div className="roadmap-warning"><AlertTriangle size={17} /><span>This roadmap is stale because its job description or selected student evidence has changed. Regenerate to use current information.</span></div>
              )}
              <section className="single-panel roadmap-overview">
                <div className="result-header">
                  <div><p className="eyebrow">{roadmap.target.companyName ? `${roadmap.target.companyName} · ` : ''}{roadmap.evidenceMode === 'profile' ? 'PROFILE SKILLS' : 'RESUME ANALYSIS'}</p>
                    <h2>{roadmap.targetRole}</h2><p>{roadmap.jdSummary}</p></div>
                  <button className="text-button" type="button" onClick={() => void regenerate()} disabled={busy}><RefreshCcw size={16} /> Regenerate</button>
                </div>
                <div className="roadmap-score">
                  <strong>{roadmap.skillMatch.matchPercentage}%</strong><span>Deterministic JD role fit · {completedTasks}/{totalTasks} tasks complete · {roadmap.weeks} weeks</span>
                </div>
                <p className="roadmap-integrity">Role fit is not official placement eligibility. Gemini creates the learning content; matched and missing skills come from deterministic analysis.</p>
                <div className="roadmap-skill-groups">
                  <div><b>Matched</b>{roadmap.skillMatch.requiredMatched.concat(roadmap.skillMatch.preferredMatched).map((skill) => <span className="skill-pill good" key={`m-${skill}`}><Check size={13} />{skill}</span>)}</div>
                  <div><b>Prioritized gaps</b>{roadmap.prioritizedGaps.length
                    ? roadmap.prioritizedGaps.map((gap) => <span className={`skill-pill ${gap.priority === 'High' ? 'gap' : 'good'}`} key={`g-${gap.skill}`}>{gap.priority}: {gap.skill}</span>)
                    : <span className="roadmap-integrity">No missing listed skill requirements in this evidence source.</span>}</div>
                </div>
                <p className="roadmap-integrity">Partially demonstrated: {roadmap.skillMatch.partiallyDemonstrated.length ? roadmap.skillMatch.partiallyDemonstrated.join(', ') : 'not assessed by the current evidence model'}. An unlisted skill is not proof of zero proficiency.</p>
              </section>

              <section className="single-panel">
                <div className="section-heading"><div><p className="eyebrow">WEEKLY PLAN</p><h2>Preparation roadmap</h2></div><BookOpen aria-hidden="true" /></div>
                <div className="roadmap-weeks">
                  {roadmap.weeklyPlan.map((week) => (
                    <article className="roadmap-week" key={week.week}>
                      <p className="eyebrow">WEEK {week.week}</p><h3>{week.objective}</h3>
                      {week.tasks.map((task) => (
                        <label className={`roadmap-task ${task.completed ? 'completed' : ''}`} key={task.id}>
                          <input type="checkbox" checked={task.completed} disabled={pendingAction === task.id} onChange={(event) => void toggleTask(task.id, event.target.checked)} />
                          <span><b>{task.title}</b><small>{task.description}</small><small>{task.skill || 'Role preparation'} · {task.estimatedHours} hours</small></span>
                        </label>
                      ))}
                    </article>
                  ))}
                </div>
              </section>

              {roadmap.practicalExercises.length > 0 && <section className="single-panel">
                <div className="section-heading"><div><p className="eyebrow">PROJECT PRACTICE</p><h2>Build practical evidence</h2></div></div>
                <div className="roadmap-resource-grid">{roadmap.practicalExercises.map((exercise) => <article className="roadmap-resource" key={exercise.title}>
                  <h3>{exercise.title}</h3><p>{exercise.description}</p><small>{exercise.relatedSkills.join(', ')} · about {exercise.estimatedHours} hours</small>
                </article>)}</div>
              </section>}

              <section className="single-panel">
                <div className="section-heading"><div><p className="eyebrow">INTERVIEW PRACTICE</p><h2>Technical questions and answers</h2></div></div>
                <div className="roadmap-question-list">{roadmap.technicalQuestions.map((item, index) => <details key={`${index}-${item.question}`}>
                  <summary>{item.question}</summary><p><b>Answer guide:</b> {item.answer}</p><p>{item.explanation}</p><small>{item.relatedSkills.join(', ')}</small>
                </details>)}</div>
                {roadmap.hrQuestions.length > 0 && <div className="roadmap-question-list">
                  <h3>HR interview</h3>{roadmap.hrQuestions.map((item) => <details key={item.question}><summary>{item.question}</summary><p>{item.answerGuidance}</p></details>)}
                </div>}
                {roadmap.dsaTopics.length > 0 && <div className="roadmap-dsa"><h3>DSA preparation</h3>{roadmap.dsaTopics.map((item) => {
                  const recommendations = dsaRecommendations.find((entry) => entry.topic.toLowerCase() === item.topic.toLowerCase() || item.topic.toLowerCase().includes(entry.topic.toLowerCase()))
                  return <article key={item.topic}><b>{item.topic}</b><p>{item.reason}</p>{recommendations?.problems.length
                    ? <ul>{recommendations.problems.map((problem) => <li key={problem.id}>{problem.url ? <a href={problem.url} target="_blank" rel="noreferrer">{problem.title}</a> : problem.title} · {problem.difficulty}</li>)}</ul>
                    : <small>{dsaError ? 'Problem catalog unavailable.' : 'No exact topic match in the current practice catalog.'} {item.practicePrompts.length > 0 ? `Practice prompt: ${item.practicePrompts[0]}` : ''}</small>}</article>
                })}{dsaError && <p className="roadmap-integrity" role="status">{dsaError}</p>}<a href="/dsa-preparation">Open the DSA practice library</a></div>}
              </section>

              <section className="single-panel">
                <div className="section-heading"><div><p className="eyebrow">VERIFIED CATALOG MATCHES</p><h2>Courses and certifications</h2></div><Award aria-hidden="true" /></div>
                <p className="roadmap-integrity">Catalog listings link to provider/issuer pages. Pricing, certificate terms, and exam policies are shown only when verified and current.</p>
                <p className="roadmap-integrity">Progress states are student-reported; PlaceX does not independently verify course completion or credentials.</p>
                <div className="roadmap-filter-row">
                  <label>Provider or title<input value={providerFilter} onChange={(event) => setProviderFilter(event.target.value)} placeholder="Filter provider" /></label>
                  <label>Skill<input value={skillFilter} onChange={(event) => setSkillFilter(event.target.value)} placeholder="Filter skill" /></label>
                  <label>Price status<select value={resourceBudget} onChange={(event) => setResourceBudget(event.target.value)}><option value="ANY">Any</option><option value="FREE">Verified free</option><option value="PAID">Verified paid</option><option value="UNVERIFIED">Unverified</option></select></label>
                  <label>Difficulty<select value={resourceDifficulty} onChange={(event) => setResourceDifficulty(event.target.value)}><option value="ANY">Any</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option><option>All Levels</option><option>Unverified</option></select></label>
                  {activeResourceFilters.length > 0 && <button type="button" onClick={() => {
                    setProviderFilter('')
                    setSkillFilter('')
                    setResourceBudget('ANY')
                    setResourceDifficulty('ANY')
                  }}>Reset filters</button>}
                </div>
                <div className="roadmap-resource-grid">
                  {displayedCourses.map((course) => <article className="roadmap-resource" key={course.id}>
                    <p className="eyebrow">COURSE · {course.provider}</p><h3>{course.title}</h3><p>{course.reason}</p><small>Skills: {course.skills.join(', ')} · {course.difficulty || 'Unverified'} · {course.estimatedHours === null || course.estimatedHours === undefined ? 'Duration unverified' : `${course.estimatedHours} hours`} · Prerequisites {(course.prerequisiteStatus || 'UNVERIFIED').toLowerCase()} · Course access price {(course.priceStatus || 'UNVERIFIED').toLowerCase()} · Certificate {(course.certificateStatus || 'UNVERIFIED').toLowerCase()}</small>
                    {course.relatedTasks.length > 0 && <small>Supports: {course.relatedTasks.map((task) => `Week ${task.week}: ${task.title}`).join(' · ')}</small>}
                    <a href={course.url} target="_blank" rel="noreferrer">View course</a>
                    <small>{course.sourceVerificationStatus === 'VERIFIED_LISTING_URL' ? 'Direct URL verified from an official Udemy listing' : 'Course page verified'} · Last source check: {new Date(course.sourceVerifiedAt).toLocaleDateString()}</small>
                    <div className="roadmap-resource-actions">
                      {resourceProgress == null ? (
                        <small>{resourceProgress === undefined ? 'Loading course progress…' : 'Course progress unavailable'}</small>
                      ) : resourceProgress[course.id] ? (
                        <label>Status
                          <select aria-label={`Progress for ${course.title}`} value={resourceProgress[course.id]}
                            disabled={Boolean(pendingAction)}
                            onChange={(event) => void updateProgress('courses', course.id, event.currentTarget.value)}>
                            <option value="saved">Saved</option>
                            <option value="in_progress">In progress</option>
                            <option value="completed">Completed</option>
                          </select>
                        </label>
                      ) : (
                        <button type="button" disabled={Boolean(pendingAction)} onClick={() => void updateProgress('courses', course.id, 'saved')}>
                          <BookOpen size={15} /> Save course
                        </button>
                      )}
                    </div>
                  </article>)}
                  {visibleCertifications.map((certification) => <article className="roadmap-resource" key={certification.id}>
                    <p className="eyebrow">CERTIFICATION · {certification.issuer}</p><h3>{certification.name}</h3><p>{certification.reason}</p><small>{certification.classification} · {certification.difficulty} · Exam cost {certification.costStatus.toLowerCase()} · Prerequisites {certification.prerequisiteStatus.toLowerCase()}</small>
                    {certification.relatedTasks.length > 0 && <small>Supports: {certification.relatedTasks.map((task) => `Week ${task.week}: ${task.title}`).join(' · ')}</small>}
                    <a href={certification.url} target="_blank" rel="noreferrer">View official issuer page</a><small>Last source check: {new Date(certification.sourceVerifiedAt).toLocaleDateString()}</small>
                    <div className="roadmap-resource-actions"><label>Status<select aria-label={`Progress for ${certification.name}`} value={resourceProgress?.[certification.id] || 'interested'} disabled={!resourceProgress || Boolean(pendingAction)} onChange={(event) => void updateProgress('certifications', certification.id, event.target.value)}><option value="interested">Interested</option><option value="preparing">Preparing</option><option value="completed">Completed</option><option value="obtained">Obtained</option></select></label></div>
                  </article>)}
                  {visibleCourses.length === 0 && <p className="roadmap-empty" role="status">
                    {activeResourceFilters.length > 0
                      ? `No courses match the selected ${activeResourceFilters.join(', ')} filter${activeResourceFilters.length > 1 ? 's' : ''}. Clear or reset the filters to see other relevant courses.`
                      : roadmap.courseRecommendations.length > 0
                        ? 'No courses are currently visible for these filters.'
                        : roadmap.prioritizedGaps.length > 0
                          ? `The catalog has no matching course recommendations for the identified JD gaps: ${roadmap.prioritizedGaps.map((gap) => gap.skill).join(', ')}.`
                          : `No skill gaps were identified for ${roadmap.target.role}. Role-specific catalog resources will appear here when available.`}
                  </p>}
                  {visibleCourses.length === 0 && courseFilterResult.exclusions.length > 0 && <p className="roadmap-integrity">
                    Filter counts (recommendations → provider/title → skill → price → difficulty): {courseFilterResult.counts.join(' → ')}.
                    Exclusion examples: {courseFilterResult.exclusions.slice(0, 3).map((item) => `${item.title} (${item.reasons.join(', ')})`).join('; ')}.
                    {courseFilterResult.exclusions.length > 3 ? ` ${courseFilterResult.exclusions.length - 3} more excluded.` : ''}
                  </p>}
                </div>
                {visibleCourses.length > 6 && <div className="roadmap-resource-pagination">
                  <button type="button" onClick={() => setShowAllCourses((visible) => !visible)}>
                    {showAllCourses ? 'Show fewer courses' : `Show more courses (${visibleCourses.length - 6} more)`}
                  </button>
                </div>}
              </section>
            </div>
          )}

          {!roadmap && savedRoadmaps.length === 0 && !busy && <div className="roadmap-state"><Circle size={18} /> Choose an opportunity and evidence source to create your first roadmap.</div>}
          {busy && !roadmap && <div className="roadmap-state" role="status"><LoaderCircle className="spin" /> Generating or loading your personalized roadmap…</div>}

        </>
      )}
    </div>
  )
}
