import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { LoaderCircle, UsersRound, UserRound } from 'lucide-react'
import catalog from '../../../shared/profileCatalog.json'
import { ApiRequestError, editDirectoryStudent, getTpoStudent, getTpoStudents, profilePhotoUrl, setDirectoryStudentStatus } from '../services/api'
import type { StudentAccountStatus, StudentDirectoryEdit, TpoStudent, TpoStudentDetail } from '../types/placement'
import ProfileMultiSelect from './ProfileMultiSelect'

const labels = { active: 'Active', inactive: 'Inactive', removed: 'Removed' }
const actionLabels = { active: 'Reactivate Student', inactive: 'Deactivate Student', removed: 'Remove from Active Directory' }
const explanations = {
  active: 'The student will return to the active directory and can sign in again.',
  inactive: 'The student will be signed out and cannot sign in until reactivated. Their applications and placement history are preserved.',
  removed: 'The student will no longer appear in the active directory or be able to sign in. Their resume, applications and placement history are preserved. You can reactivate them from Removed students.'
}
const skillGroups = catalog.skillCategories.map(group => ({ name: group.name, options: group.skills }))
const nameOf = (s: TpoStudent) => s.fullName || s.email || s.studentId
const branchLabel = (branch: string) => catalog.branchOptions.find(o => o.value === branch)?.label || branch
const date = (value?: string | null) => value ? new Date(value).toLocaleDateString() : 'Not recorded'
const message = (e: unknown) => e instanceof Error ? e.message : 'The request failed. Please retry.'

function useLoad<T>(fetcher: () => Promise<T>, revision = 0) {
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState<{ fetcher: typeof fetcher; revision: number; retry: number; data?: T; error?: string }>()
  useEffect(() => {
    let current = true
    fetcher().then(data => { if (current) setState({ fetcher, revision, retry, data }) })
      .catch(err => { if (current) setState({ fetcher, revision, retry, error: message(err) }) })
    return () => { current = false }
  }, [fetcher, revision, retry])
  const visible = state?.fetcher === fetcher && state.revision === revision && state.retry === retry ? state : undefined
  return { data: visible?.data, error: visible?.error, reload: () => setRetry(n => n + 1) }
}

function LoadState({ error, reload, label }: { error?: string; reload: () => void; label: string }) {
  return error ? <div role="alert" className="error-banner">{error} <button className="text-button" onClick={reload}>Retry {label}</button></div>
    : <p role="status" className="muted"><LoaderCircle size={15} className="spin" /> Loading {label}…</p>
}

function Modal({ title, close, busy, children }: { title: string; close: () => void; busy: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); return () => dialog.close() }, [])
  return <dialog ref={ref} className="placement-card student-management-dialog" aria-labelledby="student-dialog-heading"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <h2 id="student-dialog-heading">{title}</h2>{children}
  </dialog>
}

function StudentEditor({ student, busy, save, cancel }: { student: TpoStudentDetail; busy: boolean; save: (fields: Partial<StudentDirectoryEdit>) => void; cancel: () => void }) {
  const [draft, setDraft] = useState<StudentDirectoryEdit>(() => ({
    fullName: student.fullName, phone: student.phone, college: student.college, branch: student.branch,
    graduationYear: student.graduationYear, cgpa: student.cgpa, backlogs: student.backlogs, skills: student.skills
  }))
  const [error, setError] = useState('')
  function update<K extends keyof StudentDirectoryEdit>(key: K, value: StudentDirectoryEdit[K]) {
    setDraft(current => ({ ...current, [key]: value })); setError('')
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const changes = Object.fromEntries(Object.entries(draft).filter(([key, value]) =>
      JSON.stringify(student[key as keyof StudentDirectoryEdit]) !== JSON.stringify(value)))
    if (!Object.keys(changes).length) { setError('Change a profile field before saving.'); return }
    save(changes)
  }
  return <form onSubmit={submit}><fieldset disabled={busy} className="student-edit-fields">
    <label>Full name<input maxLength={120} value={draft.fullName} onChange={e => update('fullName', e.target.value)} /></label>
    <label>Phone<input type="tel" maxLength={30} value={draft.phone} onChange={e => update('phone', e.target.value)} /></label>
    <label>College<input maxLength={160} value={draft.college} onChange={e => update('college', e.target.value)} /></label>
    <label>Branch<select value={draft.branch} onChange={e => update('branch', e.target.value)}>
      <option value="" disabled>Choose branch</option>
      {draft.branch && !catalog.branchOptions.some(o => o.value === draft.branch) && <option>{draft.branch}</option>}
      {catalog.branchOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
    {([{ key: 'graduationYear', label: 'Graduation year', min: 2020, max: 2045, step: 1 },
      { key: 'cgpa', label: 'CGPA', min: 0, max: 10, step: 'any' },
      { key: 'backlogs', label: 'Backlogs', min: 0, max: 50, step: 1 }] as const).map(f => <label key={f.key}>{f.label}
      <input type="number" min={f.min} max={f.max} step={f.step} value={draft[f.key] ?? ''}
        onChange={e => update(f.key, e.target.value === '' ? null : e.target.valueAsNumber)} /></label>)}
    <ProfileMultiSelect label="Technical skills" placeholder="Choose skills" groups={skillGroups} selected={draft.skills} onChange={s => update('skills', s)} />
  </fieldset>{error && <p role="alert">{error}</p>}<div className="student-management-buttons">
    <button type="button" className="secondary-button" disabled={busy} onClick={cancel}>Cancel</button>
    <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div></form>
}

type Action = 'edit' | StudentAccountStatus
function StudentAction({ student, action, close, finished }: {
  student: TpoStudent; action: Action; close: () => void; finished: (notice: string) => void
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const pending = useRef(false)
  const fetchProfile = useCallback(() => action === 'edit' ? getTpoStudent(student.studentId) : Promise.resolve(null), [action, student.studentId])
  const profile = useLoad(fetchProfile)
  async function perform(fields?: Partial<StudentDirectoryEdit>) {
    if (pending.current) return
    pending.current = true; setBusy(true); setError('')
    try {
      if (action === 'edit' && fields) await editDirectoryStudent(student.studentId, fields)
      else if (action !== 'edit') await setDirectoryStudentStatus(student.studentId, action, student.studentStatus)
      finished(action === 'edit' ? 'Student profile saved.' : `Student status updated to ${labels[action].toLowerCase()}.`)
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) finished(err.message)
      else setError(message(err))
    } finally { pending.current = false; setBusy(false) }
  }
  return <Modal title={action === 'edit' ? 'Edit Student' : actionLabels[action]} busy={busy} close={close}>
    <p><strong>{nameOf(student)}</strong>{student.email && student.fullName && ' · ' + student.email}</p>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {action === 'edit' ? profile.data ? <StudentEditor student={profile.data} busy={busy} save={fields => void perform(fields)} cancel={close} />
      : <><LoadState {...profile} label="profile" /><button className="secondary-button" onClick={close}>Cancel</button></>
      : <><p>{explanations[action]}</p><div className="student-management-buttons"><button autoFocus className="secondary-button" disabled={busy} onClick={close}>Cancel</button>
        <button className="primary-button" disabled={busy} onClick={() => void perform()}>{busy ? 'Updating…' : actionLabels[action]}</button></div></>}
  </Modal>
}

function StudentDetail({ id, back }: { id: string; back: () => void }) {
  const load = useCallback(() => getTpoStudent(id), [id])
  const state = useLoad(load), s = state.data
  const photo = profilePhotoUrl(s?.profilePhotoUrl)
  return <section className="placement-workspace tpo-workspace"><button className="text-button analytics-back" onClick={back}>Back to students</button>
    {!s ? <section className="placement-card"><LoadState {...state} label="student profile" /></section> :
      <section className="placement-card student-detail"><div className="student-detail-heading">{photo ? <img src={photo} alt="" /> : <UserRound size={28} />}
        <div><p className="eyebrow">STUDENT PROFILE</p><h2>{nameOf(s)}</h2><p>{labels[s.studentStatus]} · {s.profileComplete ? 'Complete profile' : 'Incomplete profile'}</p></div></div>
        <dl className="student-facts">{Object.entries({ Email: s.email, Phone: s.phone, College: s.college, Branch: branchLabel(s.branch), 'Graduation year': s.graduationYear,
          CGPA: s.cgpa, Backlogs: s.backlogs, 'Placement status': s.placementStatus, 'Preferred roles': s.preferredRoles.join(', '),
          'Preferred locations': s.preferredLocations.join(', ') }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value === '' || value == null ? 'Not provided' : value}</dd></div>)}</dl>
        <section><h3>Technical skills</h3><p>{s.skills.join(', ') || 'No skills recorded.'}</p></section>
        <section><h3>Resume</h3><p>{s.resume ? [s.resume.originalName, s.resume.fileType, s.resume.size ? s.resume.size + ' bytes' : '', s.resume.updatedAt ? date(s.resume.updatedAt) : ''].filter(Boolean).join(' · ') : 'No resume on file.'}</p></section>
        <section><h3>Projects</h3>{s.projects.length ? s.projects.map((p, i) => <div className="compact-row" key={i}><strong>{p.title || 'Project'}</strong>
          <span>{[p.description, p.technologies.join(', '), [p.startDate, p.endDate].filter(Boolean).join(' – '), p.githubUrl, p.liveUrl].filter(Boolean).join(' · ')}</span></div>) : <p>No projects recorded.</p>}</section>
        {Object.values(s.socialLinks).some(Boolean) && <section><h3>Profile links</h3>{Object.entries(s.socialLinks).filter(([,url]) => url).map(([key,url]) => <p key={key}><a href={url} target="_blank" rel="noreferrer">{url}</a></p>)}</section>}
        <section><h3>Campus application history ({s.applicationCount})</h3>{s.applications.length ? s.applications.map(app => <div key={app.id} className="compact-row">
          <strong>{app.job?.companyName || 'Campus drive'} · {app.job?.role || app.jobId}</strong><span>{app.status} · Applied {date(app.appliedAt)} · Updated {date(app.updatedAt)}</span></div>) : <p>No campus applications recorded.</p>}</section>
        {s.statusChangedAt && <small>Status last changed {date(s.statusChangedAt)}{s.statusChangedBy && ' by ' + s.statusChangedBy}.</small>}
      </section>}</section>
}

export default function TpoStudents({ studentId, onNavigate }: { studentId: string | null; onNavigate: (path: string) => void }) {
  const [status, setStatus] = useState<StudentAccountStatus | 'all'>('active')
  const [query, setQuery] = useState(''), [branch, setBranch] = useState('')
  const [revision, setRevision] = useState(0), [notice, setNotice] = useState('')
  const [selection, setSelection] = useState<{ student: TpoStudent; action: Action } | null>(null)
  const load = useCallback(() => studentId ? Promise.resolve([]) : getTpoStudents(status), [status, studentId])
  const state = useLoad(load, revision)
  if (studentId) return <StudentDetail key={studentId} id={studentId} back={() => onNavigate('/tpo/students')} />
  const students = state.data || [], term = query.trim().toLowerCase()
  const branches = [...new Set([...students.map(s => s.branch), branch].filter(Boolean))].sort()
  const visible = students.filter(s => (!branch || s.branch === branch) && [s.fullName, s.email, s.branch, branchLabel(s.branch), ...s.skills].join(' ').toLowerCase().includes(term))
  const view = (s: TpoStudent) => onNavigate('/tpo/students/' + encodeURIComponent(s.studentId))
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">STUDENTS</p><h2>Student directory</h2>
    <p className="muted">Authorized placement profiles and application activity.</p></div>
    <button className="secondary-button" onClick={() => { setStatus(status === 'all' ? 'active' : 'all'); setBranch(''); setQuery(''); setNotice('') }}><UsersRound size={16} />{status === 'all' ? 'Show active directory' : 'Manage all students'}</button></section>
    {notice && <p role="status">{notice}</p>}<section className="placement-card"><div className="analytics-filters">
      <label>Search<input placeholder="Name, email, branch or skill" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label>Branch<select value={branch} onChange={e => setBranch(e.target.value)}><option value="">All branches</option>{branches.map(b => <option value={b} key={b}>{branchLabel(b)}</option>)}</select></label>
      <label>Account status<select value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="all">All students</option>
        {Object.entries(labels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
      {!state.data ? <LoadState {...state} label="students" /> : <div className="tpo-table-wrap"><table className="tpo-table"><thead><tr>
        {['Student','Branch','CGPA','Graduation','Skills','Placement','Applications','Status','Actions'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{visible.map(s => <tr key={s.studentId} onClick={() => view(s)}><td><button className="text-button" onClick={e => { e.stopPropagation(); view(s) }}>{nameOf(s)}</button></td>
          <td>{branchLabel(s.branch) || 'Not provided'}</td><td>{s.cgpa ?? '—'}</td><td>{s.graduationYear ?? '—'}</td><td>{s.skills.join(', ') || '—'}</td><td>{s.placementStatus}</td><td>{s.applicationCount}</td><td>{labels[s.studentStatus]}</td>
          <td onClick={e => e.stopPropagation()}><select aria-label={'Actions for ' + nameOf(s)} value="" onChange={e => {
            if (e.target.value === 'view') view(s)
            else { setNotice(''); setSelection({ student: s, action: e.target.value as Action }) }
          }}><option value="" disabled>Actions</option><option value="view">View Profile</option><option value="edit">Edit Student</option>
            {s.studentStatus === 'active' ? <option value="inactive">Deactivate Student</option> : <option value="active">Reactivate Student</option>}
            {s.studentStatus !== 'removed' && <option value="removed">Remove from Active Directory</option>}</select></td></tr>)}</tbody></table>
          {!visible.length && <p className="muted">No students match the selected filters.</p>}</div>}</section>
    {selection && <StudentAction {...selection} close={() => setSelection(null)} finished={msg => {
      setSelection(null); setNotice(msg); setRevision(n => n + 1)
    }} />}</section>
}
