import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BadgeCheck,
  BookmarkCheck,
  BookOpen,
  BriefcaseBusiness,
  Building2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Code2,
  Compass,
  ExternalLink,
  Layers3,
  LoaderCircle,
  Route,
  Search,
  Sparkles,
  Target,
  X
} from 'lucide-react'
import {
  getIndustryCompanies,
  getIndustryCompany,
  getIndustryCourseRecommendations,
  getIndustryDomain,
  getIndustryDomains,
  getIndustryJobRole,
  getIndustryJobRoles,
  getIndustryPreparationAccess,
  updateResourceProgress,
  type IndustryAccess,
  type IndustryCompany,
  type IndustryCourseRecommendation,
  type IndustryDomain,
  type IndustryJobRole
} from '../services/api'

type ExploreMode = 'industry' | 'role'
type CourseMode = 'branch' | 'role'
type WorkspaceTarget = 'careerRoadmap' | 'dsa' | 'interviewPrep' | 'aptitudePrep' | 'profile'

type Props = { onNavigate: (target: WorkspaceTarget) => void }

const moduleLabels: Record<string, { label: string; target: WorkspaceTarget }> = {
  careerRoadmap: { label: 'Career Roadmap', target: 'careerRoadmap' },
  dsa: { label: 'DSA Preparation', target: 'dsa' },
  interview: { label: 'Interview Prep', target: 'interviewPrep' },
  aptitude: { label: 'Aptitude Prep', target: 'aptitudePrep' }
}

function lower(value: string) { return value.toLocaleLowerCase() }

function hasSearch(values: string[], search: string) {
  const needle = lower(search.trim())
  return !needle || values.some((value) => lower(value).includes(needle))
}

function SourceBadge({ status }: { status: string }) {
  const verified = status === 'VERIFIED'
  return <span className={`industry-source-badge ${verified ? 'verified' : 'curated'}`}>{verified ? <BadgeCheck size={12} /> : <Sparkles size={12} />}{verified ? 'Official source' : 'Curated guide'}</span>
}

export default function IndustryPreparation({ onNavigate }: Props) {
  const [mode, setMode] = useState<ExploreMode>('industry')
  const [courseMode, setCourseMode] = useState<CourseMode>('branch')
  const [search, setSearch] = useState('')
  const [access, setAccess] = useState<IndustryAccess | null>(null)
  const [industries, setIndustries] = useState<IndustryDomain[]>([])
  const [roles, setRoles] = useState<IndustryJobRole[]>([])
  const [companies, setCompanies] = useState<IndustryCompany[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detailLoading, setDetailLoading] = useState(false)
  const [industryDetail, setIndustryDetail] = useState<{ industry: IndustryDomain; jobRoles: IndustryJobRole[]; companies: IndustryCompany[] } | null>(null)
  const [roleDetail, setRoleDetail] = useState<{ role: IndustryJobRole; companies: IndustryCompany[] } | null>(null)
  const [companyDetail, setCompanyDetail] = useState<{ company: IndustryCompany; jobRoles: IndustryJobRole[] } | null>(null)
  const [courseRecommendations, setCourseRecommendations] = useState<IndustryCourseRecommendation[]>([])
  const [courseLoading, setCourseLoading] = useState(true)
  const [courseError, setCourseError] = useState('')
  const [pendingCourseId, setPendingCourseId] = useState('')
  const [courseReload, setCourseReload] = useState(0)

  const loadCatalog = async () => {
    setLoading(true)
    setError('')
    try {
      const [accessData, industriesData, rolesData, companiesData] = await Promise.all([
        getIndustryPreparationAccess(),
        getIndustryDomains({ limit: 50 }),
        getIndustryJobRoles({ limit: 50 }),
        getIndustryCompanies({ limit: 50 })
      ])
      setAccess(accessData)
      setIndustries(industriesData.industries)
      setRoles(rolesData.jobRoles)
      setCompanies(companiesData.companies)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load the industry preparation catalog.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadCatalog() }, [])

  useEffect(() => {
    let active = true
    const roleId = courseMode === 'role' ? roleDetail?.role.id : undefined
    if (courseMode === 'role' && !roleId) {
      setCourseRecommendations([])
      setCourseError('')
      setCourseLoading(false)
      return () => { active = false }
    }

    setCourseLoading(true)
    setCourseError('')
    setCourseRecommendations([])
    getIndustryCourseRecommendations(roleId)
      .then((result) => { if (active) setCourseRecommendations(result.items) })
      .catch((cause) => {
        if (active) setCourseError(cause instanceof Error ? cause.message : 'Unable to load course recommendations.')
      })
      .finally(() => { if (active) setCourseLoading(false) })
    return () => { active = false }
  }, [courseMode, roleDetail?.role.id, courseReload])

  const filteredIndustries = useMemo(() => industries.filter((industry) => hasSearch([industry.title, industry.description, ...industry.focusAreas], search)), [industries, search])
  const filteredRoles = useMemo(() => roles.filter((role) => hasSearch([role.title, role.description, role.domain.label, ...role.requiredSkills], search)), [roles, search])
  const filteredCompanies = useMemo(() => companies.filter((company) => hasSearch([company.name, company.description, ...company.domains.map((domain) => domain.label)], search)), [companies, search])

  const clearDetail = () => {
    setIndustryDetail(null)
    setRoleDetail(null)
    setCompanyDetail(null)
  }

  const openIndustry = async (id: string) => {
    setDetailLoading(true)
    setError('')
    try {
      const detail = await getIndustryDomain(id)
      setRoleDetail(null); setCompanyDetail(null)
      setIndustryDetail({ industry: detail.industry, jobRoles: detail.jobRoles, companies: detail.companies })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load industry details.') }
    finally { setDetailLoading(false) }
  }

  const openRole = async (id: string) => {
    setDetailLoading(true)
    setError('')
    try {
      const detail = await getIndustryJobRole(id)
      setIndustryDetail(null); setCompanyDetail(null)
      setRoleDetail({ role: detail.role, companies: detail.companies })
      setCourseMode('role')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load job-role details.') }
    finally { setDetailLoading(false) }
  }

  const openCompany = async (id: string) => {
    setDetailLoading(true)
    setError('')
    try {
      const detail = await getIndustryCompany(id)
      setIndustryDetail(null); setRoleDetail(null)
      setCompanyDetail({ company: detail.company, jobRoles: detail.jobRoles })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load company details.') }
    finally { setDetailLoading(false) }
  }

  const updateCourseProgress = async (course: IndustryCourseRecommendation, status: 'saved' | 'in_progress' | 'completed') => {
    setPendingCourseId(course.id)
    setCourseError('')
    try {
      await updateResourceProgress('courses', course.id, status)
      setCourseRecommendations((current) => current.map((item) => item.id === course.id ? { ...item, progress: status } : item))
    } catch (cause) {
      setCourseError(cause instanceof Error ? cause.message : 'Unable to update course progress.')
    } finally {
      setPendingCourseId('')
    }
  }

  const roleModules = roleDetail?.role.recommendedModules || []

  return <section className="industry-prep" aria-label="Industry preparation">
    <header className="industry-hero">
      <div>
        <p className="eyebrow">INDUSTRY INTELLIGENCE</p>
        <h1>Prepare for the engineering paths your branch can unlock.</h1>
        <p>Explore curated role guidance and company career sources selected for your registered branch. Current openings always stay on the official company page.</p>
      </div>
      <div className="industry-access-card">
        <span><Target size={15} /> Your preparation access</span>
        <strong>{access?.branch.label || 'Loading branch…'}</strong>
        <small>{access ? `${access.permittedDomains.length} permitted preparation domains` : 'Profile-based access'}</small>
      </div>
    </header>

    {error ? <div className="industry-alert" role="alert"><CircleAlert size={18} /><div><b>Catalog unavailable</b><span>{error}</span></div><button type="button" onClick={() => void loadCatalog()}>Retry</button>{error.includes('profile') && <button type="button" onClick={() => onNavigate('profile')}>Complete profile</button>}</div> : null}

    <div className="industry-toolbar">
      <div className="industry-mode-tabs" role="tablist" aria-label="Explore preparation catalog">
        <button type="button" role="tab" aria-selected={mode === 'industry'} className={mode === 'industry' ? 'active' : ''} onClick={() => { setMode('industry'); setCourseMode('branch'); clearDetail() }}><Layers3 size={16} />Explore by industry</button>
        <button type="button" role="tab" aria-selected={mode === 'role'} className={mode === 'role' ? 'active' : ''} onClick={() => { setMode('role'); setCourseMode('branch'); clearDetail() }}><BriefcaseBusiness size={16} />Explore by job role</button>
      </div>
      <label className="industry-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={mode === 'industry' ? 'Search industries or focus areas' : 'Search roles or skills'} aria-label="Search industry preparation catalog" /></label>
    </div>

    {loading ? <div className="industry-loading" role="status"><LoaderCircle size={20} /> Loading your branch-specific catalog…</div> : <>
      <div className="industry-layout">
        <div className="industry-main">
          {mode === 'industry' ? <>
            <div className="industry-section-heading"><div><p className="eyebrow">EXPLORE BY INDUSTRY</p><h2>{filteredIndustries.length} relevant industry {filteredIndustries.length === 1 ? 'path' : 'paths'}</h2></div><span>{access?.permittedDomains.length || 0} domains enabled</span></div>
            {filteredIndustries.length ? <div className="industry-card-grid">{filteredIndustries.map((industry) => <button className={`industry-card accent-${industry.accent}`} type="button" key={industry.id} onClick={() => void openIndustry(industry.id)}><span className="industry-card-icon"><Compass size={20} /></span><span className="industry-card-copy"><small>PREPARATION PATH</small><strong>{industry.title}</strong><em>{industry.description}</em></span><span className="industry-focus-list">{industry.focusAreas.slice(0, 2).map((area) => <i key={area}>{area}</i>)}</span><ChevronRight className="industry-chevron" size={18} /></button>)}</div> : <div className="industry-empty"><Search size={22} /><b>No industry paths match that search.</b><span>Try a broader term or clear the search field.</span></div>}
          </> : <>
            <div className="industry-section-heading"><div><p className="eyebrow">EXPLORE BY JOB ROLE</p><h2>{filteredRoles.length} role guides for your branch</h2></div><span>Skills • topics • pathway</span></div>
            {filteredRoles.length ? <div className="industry-role-grid">{filteredRoles.map((role) => <button className="industry-role-card" type="button" key={role.id} onClick={() => void openRole(role.id)}><span className="industry-role-top"><Code2 size={18} /><i>{role.domain.label}</i></span><strong>{role.title}</strong><p>{role.description}</p><span className="industry-skill-row">{role.requiredSkills.slice(0, 3).map((skill) => <i key={skill}>{skill}</i>)}</span><span className="industry-card-action">View preparation pathway <ChevronRight size={15} /></span></button>)}</div> : <div className="industry-empty"><Search size={22} /><b>No role guides match that search.</b><span>Try a role title, a domain, or a technical skill.</span></div>}
          </>}

          <section className="industry-recommended-section">
            <div className="industry-section-heading">
              <div><p className="eyebrow">CURATED LEARNING</p><h2>Recommended Courses for Your Branch</h2></div>
              <span>{access?.branch.label || 'Your registered branch'}</span>
            </div>
            <p className="industry-disclaimer">Discover curated courses selected according to your engineering branch, relevant industry domains and career interests.</p>
            <div className="industry-course-mode-tabs" role="tablist" aria-label="Course recommendation mode">
              <button type="button" role="tab" aria-selected={courseMode === 'branch'} className={courseMode === 'branch' ? 'active' : ''} onClick={() => setCourseMode('branch')}>Recommended for My Branch</button>
              <button type="button" role="tab" aria-selected={courseMode === 'role'} className={courseMode === 'role' ? 'active' : ''} onClick={() => setCourseMode('role')}>Recommended for Selected Job Role</button>
            </div>
            {courseMode === 'role' && !roleDetail ? <div className="industry-empty"><BriefcaseBusiness size={22} /><b>Select a job-role guide to see role-specific courses.</b><span>Choose a role from the cards above or switch back to branch recommendations.</span></div> : null}
            {courseError ? <div className="industry-alert" role="alert"><CircleAlert size={18} /><div><b>Course recommendations unavailable</b><span>{courseError}</span></div><button type="button" onClick={() => setCourseReload((current) => current + 1)}>Retry</button></div> : null}
            {courseLoading && (courseMode === 'branch' || roleDetail) ? <div className="industry-loading" role="status"><LoaderCircle size={20} /> Finding relevant courses…</div> : null}
            {!courseLoading && !courseError && courseMode === 'branch' && courseRecommendations.length === 0 ? <div className="industry-empty" role="status"><BookOpen size={22} /><b>No verified Udemy courses match the currently active branch domains.</b><span>Course matches will appear when the catalog contains verified listings for those domains and skills.</span><button type="button" onClick={() => onNavigate('careerRoadmap')}>Explore Career Roadmap</button></div> : null}
            {!courseLoading && !courseError && courseMode === 'role' && roleDetail && courseRecommendations.length === 0 ? <div className="industry-empty" role="status"><BookOpen size={22} /><b>No verified Udemy courses match this job role yet.</b><span>The recommendation uses catalog skills and role keywords; no unrelated course listings are substituted.</span></div> : null}
            {!courseLoading && !courseError && courseRecommendations.length > 0 ? <div className="industry-course-grid">
              {courseRecommendations.map((course) => <article className="industry-course-card" key={course.id}>
                <div className="industry-course-top"><span>UDEMY COURSE</span><i className={`industry-course-relevance ${course.relevance.toLowerCase().replaceAll('_', '-')}`}>{course.relevance === 'JOB_ROLE_RECOMMENDED' ? 'Job-Role Recommended' : course.relevance === 'HIGHLY_RELEVANT' ? 'Highly Relevant' : 'Related Domain'}</i></div>
                {course.thumbnailUrl ? <img className="industry-course-thumbnail" src={course.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
                <h3>{course.title}</h3>
                {course.instructor ? <small className="industry-course-instructor">By {course.instructor}</small> : null}
                <p>{course.reason}</p>
                <div className="industry-skill-row">{course.matchedSkills.map((skill) => <i key={skill}>{skill}</i>)}</div>
                <small className="industry-course-meta">{course.difficulty || 'Difficulty not listed'} · {course.estimatedHours == null ? 'Duration not listed' : `${course.estimatedHours} hours`}</small>
                <a className="industry-course-link" href={course.url} target="_blank" rel="noreferrer">View on Udemy <ExternalLink size={14} /></a>
                <small className="industry-course-source">{course.sourceVerificationStatus === 'VERIFIED_LISTING_URL' ? 'Udemy listing URL verified' : 'Course page verified'}{course.sourceVerifiedAt ? ` · Checked ${new Date(course.sourceVerifiedAt).toLocaleDateString()}` : ''}</small>
                <div className="industry-course-progress">
                  {!course.progress ? <button type="button" disabled={pendingCourseId === course.id} onClick={() => void updateCourseProgress(course, 'saved')}><BookmarkCheck size={15} />{pendingCourseId === course.id ? 'Saving…' : 'Save course'}</button> : <label>Status<select aria-label={`Progress for ${course.title}`} value={course.progress} disabled={pendingCourseId === course.id} onChange={(event) => { const status = event.target.value; if (status === 'saved' || status === 'in_progress' || status === 'completed') void updateCourseProgress(course, status) }}><option value="saved">Saved</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></label>}
                </div>
              </article>)}
            </div> : null}
          </section>

          <section className="industry-companies-section">
            <div className="industry-section-heading"><div><p className="eyebrow">COMPANY INTELLIGENCE</p><h2>Official career sources</h2></div><span>{filteredCompanies.length} relevant companies</span></div>
            <p className="industry-disclaimer">These links help you find official, current information. They do not claim an active vacancy or a fixed recruitment process.</p>
            <div className="industry-company-grid">{filteredCompanies.map((company) => <article className="industry-company-card" key={company.id}><div><span className="industry-company-mark"><Building2 size={18} /></span><SourceBadge status={company.source.verificationStatus} /></div><h3>{company.name}</h3><p>{company.description}</p><span className="industry-company-domains">{company.domains.slice(0, 2).map((domain) => <i key={domain.id}>{domain.label}</i>)}</span><div className="industry-company-actions"><button type="button" onClick={() => void openCompany(company.id)}>Details</button><a href={company.careerPageUrl} target="_blank" rel="noreferrer">Official careers <ArrowUpRight size={14} /></a></div></article>)}</div>
          </section>
        </div>

        <aside className="industry-detail-panel" aria-live="polite">
          {detailLoading ? <div className="industry-detail-loading"><LoaderCircle size={20} /> Loading details…</div> : null}
          {!detailLoading && !industryDetail && !roleDetail && !companyDetail ? <div className="industry-detail-empty"><Route size={25} /><h2>Choose a path</h2><p>Select an industry, job role, or company to see the skills, preparation topics, and useful next steps.</p></div> : null}
          {industryDetail ? <div className="industry-detail"><button type="button" className="industry-detail-close" onClick={clearDetail} aria-label="Close details"><X size={17} /></button><p className="eyebrow">INDUSTRY PATH</p><h2>{industryDetail.industry.title}</h2><p>{industryDetail.industry.description}</p><h3>Focus areas</h3><ul className="industry-detail-list">{industryDetail.industry.focusAreas.map((area) => <li key={area}>{area}</li>)}</ul><h3>Relevant job roles</h3><div className="industry-link-list">{industryDetail.jobRoles.map((role) => <button type="button" key={role.id} onClick={() => void openRole(role.id)}>{role.title}<ChevronRight size={14} /></button>)}</div><h3>Official company sources</h3><div className="industry-link-list">{industryDetail.companies.map((company) => <button type="button" key={company.id} onClick={() => void openCompany(company.id)}>{company.name}<ChevronRight size={14} /></button>)}</div></div> : null}
          {roleDetail ? <div className="industry-detail"><button type="button" className="industry-detail-close" onClick={clearDetail} aria-label="Close details"><X size={17} /></button><p className="eyebrow">JOB ROLE GUIDE</p><span className="industry-detail-domain">{roleDetail.role.domain.label}</span><h2>{roleDetail.role.title}</h2><p>{roleDetail.role.description}</p><h3>Required technical skills</h3><div className="industry-skill-row detail">{roleDetail.role.requiredSkills.map((skill) => <i key={skill}>{skill}</i>)}</div><h3>Recommended topics</h3><ul className="industry-detail-list">{roleDetail.role.recommendedTopics.map((topic) => <li key={topic}>{topic}</li>)}</ul><h3>Interview preparation</h3><ul className="industry-detail-list">{roleDetail.role.interviewTopics.map((topic) => <li key={topic}>{topic}</li>)}</ul><h3>Sample preparation pathway</h3><ol className="industry-pathway">{roleDetail.role.preparationPath.map((step, index) => <li key={step.title}><b>0{index + 1}</b><span><strong>{step.title}</strong><small>{step.detail}</small></span></li>)}</ol><h3>Continue in PlaceX</h3><div className="industry-module-actions">{roleModules.map((module) => { const item = moduleLabels[module]; return item ? <button type="button" key={module} onClick={() => onNavigate(item.target)}><BookOpen size={14} />{item.label}<ChevronRight size={14} /></button> : null })}</div><h3>Relevant company sources</h3><div className="industry-link-list">{roleDetail.companies.map((company) => <button type="button" key={company.id} onClick={() => void openCompany(company.id)}>{company.name}<ChevronRight size={14} /></button>)}</div></div> : null}
          {companyDetail ? <div className="industry-detail"><button type="button" className="industry-detail-close" onClick={clearDetail} aria-label="Close details"><X size={17} /></button><p className="eyebrow">COMPANY INTELLIGENCE</p><h2>{companyDetail.company.name}</h2><SourceBadge status={companyDetail.company.source.verificationStatus} /><p>{companyDetail.company.description}</p><h3>Relevant domains</h3><div className="industry-skill-row detail">{companyDetail.company.domains.map((domain) => <i key={domain.id}>{domain.label}</i>)}</div><h3>Preparation-relevant roles</h3><div className="industry-link-list">{companyDetail.jobRoles.map((role) => <button type="button" key={role.id} onClick={() => void openRole(role.id)}>{role.title}<ChevronRight size={14} /></button>)}</div><div className="industry-source-note"><BadgeCheck size={15} /><span><b>Source:</b> {companyDetail.company.source.publisher} · {companyDetail.company.source.sourceTitle || 'Official careers page'}<small>{companyDetail.company.availabilityNotice}</small></span></div><a className="industry-career-link" href={companyDetail.company.careerPageUrl} target="_blank" rel="noreferrer">Open official careers page <ArrowUpRight size={16} /></a></div> : null}
        </aside>
      </div>
    </>}
  </section>
}
