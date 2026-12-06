import { useEffect, useState } from 'react'
import { BarChart3, Bell, BookOpen, BriefcaseBusiness, CheckCircle2, ClipboardList, FileBarChart, FileCheck2, GraduationCap, LayoutDashboard, LoaderCircle, LogOut, Menu, Plus, UserRound, UsersRound, X } from 'lucide-react'
import applicationStatuses from '../../../shared/applicationStatuses.json'
import { getCampusDriveAnalytics, getManagedCampusJobs, getTpoApplications, getTpoDashboard, getTpoNotifications, updateCampusApplicationStatus } from '../services/api'
import TpoStudents from './TpoStudents'
import type { DriveAnalytics, PlacementJob, TpoApplication, TpoDashboard, TpoNotification } from '../types/placement'
import TpoDriveAnalytics from './TpoDriveAnalytics'
import TpoDriveManagement from './TpoDriveManagement'
import TpoLegacyResumeReattachment from './TpoLegacyResumeReattachment'
import '../placement.css'

type TpoPage = 'dashboard' | 'drives' | 'driveNew' | 'driveDetail' | 'analytics' | 'studentAnalysis' | 'students' | 'studentDetail' | 'applications' | 'placementStatus' | 'training' | 'legacyResumes' | 'reports' | 'notifications' | 'profile'
type RouteState = { page: TpoPage; id: string | null }
type TpoWorkspaceProps = { user: { email?: string; role?: 'TPO' | 'ADMIN' | 'STUDENT' } | null; onLogout: () => void }

const navItems: { page: TpoPage; path: string; label: string; icon: typeof LayoutDashboard }[] = [
  { page: 'dashboard', path: '/tpo/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { page: 'drives', path: '/tpo/drives', label: 'Manage Drives', icon: BriefcaseBusiness },
  { page: 'studentAnalysis', path: '/tpo/student-analysis', label: 'Student Analysis', icon: BarChart3 },
  { page: 'students', path: '/tpo/students', label: 'Students', icon: UsersRound },
  { page: 'applications', path: '/tpo/applications', label: 'Applications', icon: ClipboardList },
  { page: 'placementStatus', path: '/tpo/placement-status', label: 'Placement Status', icon: GraduationCap },
  { page: 'training', path: '/tpo/training', label: 'Training & Development', icon: BookOpen },
  { page: 'legacyResumes', path: '/tpo/legacy-resumes', label: 'Resume Reattachment', icon: FileCheck2 },
  { page: 'reports', path: '/tpo/reports', label: 'Reports & Analytics', icon: FileBarChart },
  { page: 'notifications', path: '/tpo/notifications', label: 'Notifications', icon: Bell }
]

function routeFromPath(): RouteState {
  const path = window.location.pathname
  const analytics = path.match(/^\/tpo\/drives\/([^/]+)\/analytics$/)
  if (analytics) return { page: 'analytics', id: decodeURIComponent(analytics[1]) }
  const drive = path.match(/^\/tpo\/drives\/([^/]+)$/)
  if (drive && drive[1] !== 'new') return { page: 'driveDetail', id: decodeURIComponent(drive[1]) }
  if (path === '/tpo/drives/new') return { page: 'driveNew', id: null }
  const student = path.match(/^\/tpo\/students\/([^/]+)$/)
  if (student) return { page: 'studentDetail', id: decodeURIComponent(student[1]) }
  const map: Record<string, TpoPage> = {
    '/tpo/dashboard': 'dashboard', '/tpo/drives': 'drives', '/tpo/student-analysis': 'studentAnalysis', '/tpo/students': 'students', '/tpo/applications': 'applications', '/tpo/placement-status': 'placementStatus', '/tpo/training': 'training', '/tpo/legacy-resumes': 'legacyResumes', '/tpo/reports': 'reports', '/tpo/notifications': 'notifications', '/tpo/profile': 'profile'
  }
  return { page: map[path] || 'dashboard', id: null }
}

function formatDate(value: string | null | undefined) { return value ? new Date(value).toLocaleDateString('en-IN') : 'Not provided' }
function round(value: number) { return `${Math.round(value)}%` }

function TpoDashboardPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [data, setData] = useState<TpoDashboard | null>(null); const [error, setError] = useState('')
  useEffect(() => { void getTpoDashboard().then(setData).catch((err) => setError(err instanceof Error ? err.message : 'Unable to load the TPO dashboard.')) }, [])
  if (!data && !error) return <section className="placement-card placement-loading"><LoaderCircle className="spin" size={24} /><p>Loading live placement data...</p></section>
  if (error || !data) return <section className="placement-card analytics-error"><p>{error || 'Dashboard data is unavailable.'}</p></section>
  const cards = [['Total students', data.summary.totalStudents], ['Active drives', data.summary.activeDrives], ['Total applications', data.summary.totalApplications], ['Shortlisted students', data.summary.shortlistedStudents], ['Students placed', data.summary.studentsPlaced], ['Seeking placement', data.summary.studentsSeekingPlacement]]
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">TPO WORKSPACE</p><h2>Placement dashboard</h2><p className="muted">Live institution-level placement operations from MongoDB.</p></div><button className="primary-button" onClick={() => onNavigate('/tpo/drives/new')}><Plus size={16} />Create drive</button></section><section className="tpo-overview-grid">{cards.map(([label, value]) => <article className="tpo-overview-card" key={String(label)}><span>{label}</span><strong>{value}</strong></article>)}</section><section className="analytics-two-column"><section className="placement-card"><div className="result-header"><div><p className="eyebrow">UPCOMING DRIVES</p><h3>Upcoming application deadlines</h3></div><button className="text-button" onClick={() => onNavigate('/tpo/drives')}>Manage drives</button></div>{data.upcomingDrives.length ? <div className="tpo-row-list">{data.upcomingDrives.map((drive) => <button key={drive.id} onClick={() => onNavigate(`/tpo/drives/${drive.id}`)}><span><b>{drive.companyName || 'Campus drive'}</b><small>{drive.role || 'Role not provided'}</small></span><small>{formatDate(drive.deadline)}</small></button>)}</div> : <p className="muted">No published drives with upcoming deadlines.</p>}</section><section className="placement-card"><div className="result-header"><div><p className="eyebrow">RECENT APPLICATIONS</p><h3>Latest placement activity</h3></div><button className="text-button" onClick={() => onNavigate('/tpo/applications')}>View applications</button></div>{data.recentApplications.length ? <div className="tpo-row-list">{data.recentApplications.map((application) => <button key={application.id} onClick={() => onNavigate('/tpo/applications')}><span><b>{application.student?.fullName || application.studentId}</b><small>{application.job?.companyName || 'Campus drive'} · {application.job?.role || 'Role'}</small></span><small>{application.status}</small></button>)}</div> : <p className="muted">No campus applications yet.</p>}</section></section><section className="analytics-two-column"><section className="placement-card"><div className="result-header"><div><p className="eyebrow">PLACEMENT OVERVIEW</p><h3>Branch-wise placement</h3></div></div>{data.branchPlacement.length ? <div className="branch-readiness-list">{data.branchPlacement.map((branch) => <div key={branch.branch}><div><strong>{branch.branch}</strong><span>{branch.placedStudents}/{branch.totalStudents} placed</span></div><div className="branch-readiness-track"><i style={{ width: `${branch.placementPercentage}%` }} /></div><b>{round(branch.placementPercentage)}</b></div>)}</div> : <p className="muted">No student records are available.</p>}</section><section className="placement-card"><div className="result-header"><div><p className="eyebrow">APPLICATION STATUS</p><h3>Status distribution</h3></div></div>{data.applicationStatusDistribution.length ? <div className="tpo-status-list">{data.applicationStatusDistribution.map((item) => <div key={item.status}><span>{item.status}</span><b>{item.applications}</b></div>)}</div> : <p className="muted">No campus applications yet.</p>}</section></section><p className="tpo-data-note">{data.placementDataModelNote}</p></section>
}

function StudentAnalysisPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [drives, setDrives] = useState<PlacementJob[]>([]); const [overview, setOverview] = useState<TpoDashboard | null>(null); const [driveId, setDriveId] = useState('')
  useEffect(() => { void Promise.all([getManagedCampusJobs(), getTpoDashboard()]).then(([items, dashboard]) => { setDrives(items); setOverview(dashboard) }).catch(() => { setDrives([]); setOverview(null) }) }, [])
  if (driveId) return <TpoDriveAnalytics driveId={driveId} onBack={() => setDriveId('')} onEditDrive={() => onNavigate(`/tpo/drives/${driveId}`)} />
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">STUDENT ANALYSIS</p><h2>Readiness by placement drive</h2><p className="muted">Select a drive to reuse its official eligibility and skill-gap analytics.</p></div></section>{overview && <section className="tpo-overview-grid"><article className="tpo-overview-card"><span>Total students</span><strong>{overview.summary.totalStudents}</strong></article><article className="tpo-overview-card"><span>Complete profiles</span><strong>{overview.summary.completeProfiles}</strong></article><article className="tpo-overview-card"><span>Active drives</span><strong>{overview.summary.activeDrives}</strong></article></section>}<section className="placement-card"><div className="analytics-filters"><label>Placement drive<select value={driveId} onChange={(event) => setDriveId(event.target.value)}><option value="">Select a campus drive</option>{drives.map((drive) => <option key={drive.id} value={drive.id}>{drive.companyName || 'Campus drive'} · {drive.role || 'Role'}</option>)}</select></label></div>{!drives.length && <p className="muted">Create a placement drive before running drive-specific student analysis.</p>}<button className="secondary-button" onClick={() => onNavigate('/tpo/drives/new')}><Plus size={15} />Create drive</button></section></section>
}

function ApplicationsPage() {
  const [applications, setApplications] = useState<TpoApplication[]>([]); const [status, setStatus] = useState(''); const [error, setError] = useState('')
  useEffect(() => { void getTpoApplications().then(setApplications).catch((err) => setError(err instanceof Error ? err.message : 'Unable to load applications.')) }, [])
  const visible = applications.filter((application) => !status || application.status === status)
  const changeStatus = async (applicationId: string, nextStatus: string) => { try { const updated = await updateCampusApplicationStatus(applicationId, nextStatus); setApplications((items) => items.map((item) => item.id === updated.id ? { ...item, status: updated.status, updatedAt: updated.updatedAt } : item)) } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update application status.') } }
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">APPLICATIONS</p><h2>Application management</h2><p className="muted">Review campus applications and update their verified stage.</p></div></section><section className="placement-card">{error && <div className="error-banner">{error}</div>}<div className="analytics-filters"><label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All stages</option>{applicationStatuses.map((item) => <option key={item}>{item}</option>)}</select></label></div><div className="tpo-table-wrap"><table className="tpo-table"><thead><tr><th>Student</th><th>Drive</th><th>Branch</th><th>Applied</th><th>Stage</th></tr></thead><tbody>{visible.map((application) => <tr key={application.id}><td>{application.student?.fullName || application.studentId}</td><td>{application.job?.companyName || 'Campus drive'} · {application.job?.role || 'Role'}</td><td>{application.student?.branch || 'Not provided'}</td><td>{formatDate(application.appliedAt)}</td><td><select value={application.status} onChange={(event) => void changeStatus(application.id, event.target.value)}>{applicationStatuses.map((item) => <option key={item}>{item}</option>)}</select></td></tr>)}</tbody></table></div>{!visible.length && <p className="muted">No applications match the selected stage.</p>}</section></section>
}

function DashboardMetricsPage({ mode }: { mode: 'placementStatus' | 'reports' }) {
  const [data, setData] = useState<TpoDashboard | null>(null); useEffect(() => { void getTpoDashboard().then(setData).catch(() => setData(null)) }, [])
  const title = mode === 'placementStatus' ? 'Placement status' : 'Reports & analytics'
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">{mode === 'placementStatus' ? 'PLACEMENT STATUS' : 'REPORTS & ANALYTICS'}</p><h2>{title}</h2><p className="muted">Metrics derived from current student, drive, and application records.</p></div></section>{!data ? <section className="placement-card placement-loading"><LoaderCircle className="spin" size={24} /></section> : <><section className="tpo-overview-grid">{[['Total students', data.summary.totalStudents], ['Placed', data.summary.studentsPlaced], ['Seeking placement', data.summary.studentsSeekingPlacement], ['Applications', data.summary.totalApplications]].map(([label, value]) => <article className="tpo-overview-card" key={String(label)}><span>{label}</span><strong>{value}</strong></article>)}</section><section className="analytics-two-column"><section className="placement-card"><h3>Branch-wise placement</h3>{data.branchPlacement.map((item) => <div className="compact-row" key={item.branch}><strong>{item.branch}</strong><span>{item.placedStudents}/{item.totalStudents} · {round(item.placementPercentage)}</span></div>)}</section><section className="placement-card"><h3>Application status distribution</h3>{data.applicationStatusDistribution.map((item) => <div className="compact-row" key={item.status}><strong>{item.status}</strong><span>{item.applications}</span></div>)}</section></section><p className="tpo-data-note">{data.placementDataModelNote}</p></>}</section>
}

function TrainingPage() {
  const [drives, setDrives] = useState<PlacementJob[]>([]); const [driveId, setDriveId] = useState(''); const [analytics, setAnalytics] = useState<DriveAnalytics | null>(null)
  useEffect(() => { void getManagedCampusJobs().then(setDrives).catch(() => setDrives([])) }, [])
  useEffect(() => { if (!driveId) { setAnalytics(null); return } void getCampusDriveAnalytics(driveId).then(setAnalytics).catch(() => setAnalytics(null)) }, [driveId])
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">TRAINING & DEVELOPMENT</p><h2>Training requirements</h2><p className="muted">Drive-specific skill gaps identify students who could become eligible through targeted training.</p></div></section><section className="placement-card"><div className="analytics-filters"><label>Placement drive<select value={driveId} onChange={(event) => setDriveId(event.target.value)}><option value="">Select a campus drive</option>{drives.map((drive) => <option key={drive.id} value={drive.id}>{drive.companyName || 'Campus drive'} · {drive.role || 'Role'}</option>)}</select></label></div>{analytics ? <><div className="tpo-overview-grid"><article className="tpo-overview-card"><span>Training candidates</span><strong>{analytics.summary.partialMatch}</strong></article><article className="tpo-overview-card"><span>Students analyzed</span><strong>{analytics.summary.totalStudents}</strong></article></div><ol className="training-priority-list">{analytics.trainingPriorities.map((priority) => <li key={priority.skill}><b>{priority.skill}</b><span>{priority.studentsMissing} students missing this skill · {round(priority.percentage)}</span></li>)}</ol><p className="tpo-data-note">Training-program records are not yet modeled in MongoDB. This page intentionally identifies demand without pretending to enroll students or schedule a program.</p></> : <p className="muted">Select a drive to see its live training priorities.</p>}</section></section>
}

function NotificationsPage() {
  const [items, setItems] = useState<TpoNotification[]>([]); useEffect(() => { void getTpoNotifications().then(setItems).catch(() => setItems([])) }, [])
  return <section className="placement-workspace tpo-workspace"><section className="placement-header"><div><p className="eyebrow">NOTIFICATIONS</p><h2>Placement activity</h2><p className="muted">Live drive-deadline and recent-application signals.</p></div></section><section className="placement-card notification-list">{items.length ? items.map((item) => <article className="notification-item" key={item.id}><Bell size={16} /><div><strong>{item.title}</strong><p>{item.message}</p><small>{formatDate(item.createdAt)}</small></div></article>) : <p className="muted">No TPO-relevant activity is available yet.</p>}</section></section>
}

export default function TpoWorkspace({ user, onLogout }: TpoWorkspaceProps) {
  const [route, setRoute] = useState<RouteState>(routeFromPath); const [sidebarOpen, setSidebarOpen] = useState(false)
  useEffect(() => { const handler = () => setRoute(routeFromPath()); window.addEventListener('popstate', handler); return () => window.removeEventListener('popstate', handler) }, [])
  const navigate = (path: string) => { if (window.location.pathname !== path) window.history.pushState({}, '', path); setRoute(routeFromPath()); setSidebarOpen(false) }
  const renderPage = () => {
    if (route.page === 'dashboard') return <TpoDashboardPage onNavigate={navigate} />
    if (route.page === 'drives') return <TpoDriveManagement onNavigate={navigate} onOpenAnalytics={(id) => navigate(`/tpo/drives/${id}/analytics`)} />
    if (route.page === 'driveNew') return <TpoDriveManagement page="new" onNavigate={navigate} onOpenAnalytics={() => {}} />
    if (route.page === 'driveDetail') return <TpoDriveManagement page="detail" driveId={route.id} onNavigate={navigate} onOpenAnalytics={(id) => navigate(`/tpo/drives/${id}/analytics`)} />
    if (route.page === 'analytics' && route.id) return <TpoDriveAnalytics driveId={route.id} onBack={() => navigate('/tpo/drives')} onEditDrive={() => navigate(`/tpo/drives/${route.id}`)} />
    if (route.page === 'studentAnalysis') return <StudentAnalysisPage onNavigate={navigate} />
    if (route.page === 'students' || route.page === 'studentDetail') return <TpoStudents studentId={route.page === 'studentDetail' ? route.id : null} onNavigate={navigate} />
    if (route.page === 'applications') return <ApplicationsPage />
    if (route.page === 'placementStatus') return <DashboardMetricsPage mode="placementStatus" />
    if (route.page === 'training') return <TrainingPage />
    if (route.page === 'legacyResumes') return <TpoLegacyResumeReattachment />
    if (route.page === 'reports') return <DashboardMetricsPage mode="reports" />
    if (route.page === 'notifications') return <NotificationsPage />
    return <section className="placement-workspace tpo-workspace"><section className="placement-card"><p className="eyebrow">TPO PROFILE</p><h2>{user?.email || 'TPO account'}</h2><p className="muted">Role: {user?.role || 'TPO'}</p></section></section>
  }
  return <div className="app-shell"><div className="app-frame"><aside className={`sidebar tpo-sidebar ${sidebarOpen ? 'open' : ''}`} id="tpo-navigation"><div className="sidebar-brand"><span className="brand-mark"><span className="brand-mark-p">P</span><span className="brand-mark-n">X</span></span><span><span className="brand-name">PlaceX</span><span className="brand-subtitle">TPO workspace</span></span></div><nav className="sidebar-nav" aria-label="TPO workspace">{navItems.map((item) => { const Icon = item.icon; return <button key={item.path} className={route.page === item.page || (item.page === 'students' && route.page === 'studentDetail') || (item.page === 'drives' && ['driveNew', 'driveDetail', 'analytics'].includes(route.page)) ? 'active' : ''} onClick={() => navigate(item.path)}><span><Icon size={16} />{item.label}</span></button> })}</nav><div className="sidebar-actions"><button className={`sidebar-profile ${route.page === 'profile' ? 'active' : ''}`} onClick={() => navigate('/tpo/profile')}><UserRound size={16} />Profile</button><p className="sidebar-user"><span className="status-dot" />{user?.email || 'TPO workspace'}</p><button className="sidebar-logout" onClick={onLogout}><LogOut size={16} />Log out</button></div></aside><button className={`sidebar-overlay ${sidebarOpen ? 'visible' : ''}`} type="button" aria-label="Close navigation menu" onClick={() => setSidebarOpen(false)} /><div className="app-page"><header className="mobile-topbar"><div className="mobile-brand"><span className="brand-mark"><span className="brand-mark-p">P</span><span className="brand-mark-n">X</span></span><strong>PlaceX</strong></div><button className="mobile-menu-button" onClick={() => setSidebarOpen((open) => !open)}>{sidebarOpen ? <X size={20} /> : <Menu size={20} />}</button></header><main className="workspace main-content">{renderPage()}</main><footer>PlaceX <span>•</span> TPO placement management</footer></div></div></div>
}
