import { listCampusApplicationsForManagement } from './applicationService.js';
import { listCampusJobsForManagement } from './jobService.js';
import { getStudentProfile, listStudentProfilesForTpo, normalizeSocialLinks, profileBranchLabel, profileCompletion, updateStudentProfile } from './profileService.js';
import { getUsersCollection } from './database.js';
import { uniqueSkills } from './skillNormalization.js';

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function placementStatus(applications) {
  return applications.some((application) => application.status === 'Offer') ? 'Placed' : 'Seeking placement';
}

function publicStudent(profile, applications = []) {
  return {
    studentId: String(profile.userId),
    email: profile.email || '',
    studentStatus: profile.studentStatus ?? 'active',
    fullName: String(profile.fullName || '').trim(),
    profilePhotoUrl: typeof profile.profilePhotoUrl === 'string' ? profile.profilePhotoUrl : null,
    branch: String(profile.branch || '').trim(),
    cgpa: numberOrNull(profile.cgpa),
    backlogs: numberOrNull(profile.backlogs),
    graduationYear: numberOrNull(profile.graduationYear),
    skills: uniqueSkills(profile.skills),
    projects: Array.isArray(profile.projects) ? profile.projects.map((project) => ({
      title: String(project?.title || ''),
      description: String(project?.description || ''),
      technologies: uniqueSkills(project?.technologies || project?.skills),
      githubUrl: String(project?.githubUrl || ''),
      liveUrl: String(project?.liveUrl || project?.url || '')
    })) : [],
    resume: profile.resume && typeof profile.resume === 'object' ? {
      originalName: String(profile.resume.originalName || ''),
      fileType: String(profile.resume.fileType || ''),
      updatedAt: String(profile.resume.updatedAt || '')
    } : null,
    socialLinks: normalizeSocialLinks(profile.socialLinks, { validate: false }),
    profileComplete: profileCompletion(profile).missingMandatory.length === 0,
    placementStatus: placementStatus(applications),
    applicationCount: applications.length,
    applications
  };
}

function studentsWithApplications(profiles, applications) {
  const byStudent = new Map();
  for (const application of applications) {
    const studentApplications = byStudent.get(application.studentId) || [];
    studentApplications.push(application);
    byStudent.set(application.studentId, studentApplications);
  }
  return profiles.map(profile => publicStudent(profile, byStudent.get(String(profile.userId)) || []));
}

function branchPlacement(students) {
  const branches = new Map();
  for (const student of students) {
    const branch = student.branch || 'Not provided';
    const summary = branches.get(branch) || { branch, totalStudents: 0, placedStudents: 0 };
    summary.totalStudents += 1;
    if (student.placementStatus === 'Placed') summary.placedStudents += 1;
    branches.set(branch, summary);
  }
  return [...branches.values()]
    .map((branch) => ({ ...branch, placementPercentage: branch.totalStudents ? (branch.placedStudents / branch.totalStudents) * 100 : 0 }))
    .sort((left, right) => right.totalStudents - left.totalStudents || left.branch.localeCompare(right.branch));
}

function statusDistribution(applications) {
  const counts = new Map();
  for (const application of applications) counts.set(application.status, (counts.get(application.status) || 0) + 1);
  return [...counts.entries()]
    .map(([status, count]) => ({ status, applications: count }))
    .sort((left, right) => right.applications - left.applications || left.status.localeCompare(right.status));
}

function attachStudentToApplication(application, studentsById) {
  const student = studentsById.get(application.studentId);
  return {
    ...application,
    student: student ? {
      studentId: student.studentId,
      fullName: student.fullName,
      branch: student.branch,
      cgpa: student.cgpa,
      graduationYear: student.graduationYear,
      placementStatus: student.placementStatus
    } : null
  };
}

export async function getTpoDataset() {
  const [profiles, drives] = await Promise.all([
    listStudentProfilesForTpo(),
    listCampusJobsForManagement()
  ]);
  const applications = await listCampusApplicationsForManagement(drives);
  const students = studentsWithApplications(profiles, applications);
  const studentsById = new Map(students.map((student) => [student.studentId, student]));
  return { students, applications: applications.map((application) => attachStudentToApplication(application, studentsById)), drives };
}

export async function getTpoDashboard() {
  const { students, applications, drives } = await getTpoDataset();
  const now = Date.now();
  const activeDrives = drives.filter((drive) => drive.jobStatus === 'PUBLISHED' && drive.status === 'active');
  const upcomingDrives = activeDrives
    .filter((drive) => drive.deadline && new Date(drive.deadline).getTime() >= now)
    .sort((left, right) => new Date(left.deadline || 0).getTime() - new Date(right.deadline || 0).getTime())
    .slice(0, 6);
  const placedStudents = students.filter((student) => student.placementStatus === 'Placed').length;
  return {
    summary: {
      totalStudents: students.length,
      completeProfiles: students.filter((student) => student.profileComplete).length,
      activeDrives: activeDrives.length,
      totalApplications: applications.length,
      shortlistedStudents: new Set(applications.filter((application) => application.status === 'Shortlisted').map((application) => application.studentId)).size,
      studentsPlaced: placedStudents,
      studentsSeekingPlacement: students.length - placedStudents
    },
    upcomingDrives,
    recentApplications: applications.slice(0, 8),
    recentPlacementActivity: applications.filter((application) => ['Offer', 'Shortlisted', 'Interview'].includes(application.status)).slice(0, 8),
    branchPlacement: branchPlacement(students),
    applicationStatusDistribution: statusDistribution(applications),
    placementDataModelNote: 'Placement is currently derived from recorded Offer-stage applications. Dedicated placement-status and CTC records are not stored yet.'
  };
}

function managementError(message, statusCode = 400, code = 'INVALID_STUDENT_REQUEST') {
  return Object.assign(new Error(message), { statusCode, code });
}

const statuses = ['active', 'inactive', 'removed'];
const studentRoles = { $in: ['STUDENT', null] };

export async function getTpoStudents({ status = 'active', search = '', branch = '' } = {}) {
  if (![...statuses, 'all'].includes(status) || typeof search !== 'string' || typeof branch !== 'string' ||
      search.length > 200 || branch.length > 120) throw managementError('Invalid student directory filters.');
  const [profiles, applications] = await Promise.all([listStudentProfilesForTpo(), listCampusApplicationsForManagement()]);
  const students = studentsWithApplications(profiles, applications);
  const term = search.trim().toLowerCase();
  return students.filter(s => (status === 'all' || s.studentStatus === status) && (!branch || s.branch === branch)
    && [s.fullName, s.email, s.branch, profileBranchLabel(s.branch), ...s.skills].join(' ').toLowerCase().includes(term));
}

async function studentAccount(studentId) {
  if (typeof studentId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(studentId)) {
    throw managementError('Invalid student ID.');
  }
  const users = await getUsersCollection();
  const user = await users.findOne({ _id: studentId, role: studentRoles }, {
    projection: { email: 1, studentStatus: 1, statusChangedAt: 1, statusChangedBy: 1 }
  });
  if (!user) throw managementError('That student was not found.', 404, 'STUDENT_NOT_FOUND');
  return user;
}

export async function getTpoStudent(studentId) {
  const user = await studentAccount(studentId);
  const [profile, applications] = await Promise.all([
    getStudentProfile({ id: studentId, email: user.email }), listCampusApplicationsForManagement(undefined, studentId)
  ]);
  return { ...publicStudent({ ...profile, skills: [...profile.skills, ...profile.legacySkills], userId: studentId, studentStatus: user.studentStatus }, applications),
    phone: profile.phone, college: profile.college, preferredRoles: profile.preferredRoles, preferredLocations: profile.preferredLocations,
    projects: profile.projects, resume: profile.resume, statusChangedAt: user.statusChangedAt ?? null,
    statusChangedBy: user.statusChangedBy ?? null };
}

export async function editTpoStudent(studentId, input) {
  const user = await studentAccount(studentId);
  const textLimits = { fullName: 120, phone: 30, college: 160, branch: 120 };
  const numericFields = ['cgpa', 'backlogs', 'graduationYear'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) throw managementError('Choose at least one profile field to edit.');
  for (const [field, value] of Object.entries(input)) {
    if (Object.hasOwn(textLimits, field)) {
      if (typeof value !== 'string' || value.trim().length > textLimits[field]) throw managementError(`Invalid value for ${field}.`);
    } else if (numericFields.includes(field)) {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) throw managementError(`Provide a number or a blank value for ${field}.`);
    } else if (field === 'skills') {
      if (!Array.isArray(value) || value.length > 50 || value.some(s => typeof s !== 'string' || !s.trim() || s.length > 80)) {
        throw managementError('Choose up to 50 skills from the catalog.');
      }
    } else throw managementError('Only directory profile fields can be edited.');
  }
  await updateStudentProfile({ id: studentId, email: user.email }, input);
  return { studentId, saved: true };
}

export async function changeStudentStatus(studentId, input, actorId) {
  const user = await studentAccount(studentId);
  if (!input || input.confirmed !== true || !statuses.includes(input.status) || !statuses.includes(input.expectedStatus)
    || Object.keys(input).some(k => !['status', 'expectedStatus', 'confirmed'].includes(k))) {
    throw managementError('Confirm the requested account status change.');
  }
  const current = user.studentStatus ?? 'active';
  if (current === input.status) return { studentId, studentStatus: current };
  const conflict = () => managementError('The account status has changed. Refresh the directory before continuing.', 409, 'STUDENT_STATUS_CONFLICT');
  if (current !== input.expectedStatus) throw conflict();
  if (current === 'removed' && input.status === 'inactive') throw managementError('Reactivate a removed student to restore directory access.');
  const users = await getUsersCollection();
  const result = await users.updateOne({ _id: studentId, role: studentRoles, studentStatus: user.studentStatus ?? null }, {
    $set: { studentStatus: input.status, statusChangedAt: new Date().toISOString(), statusChangedBy: actorId },
    $inc: { sessionVersion: 1 }
  });
  if (!result.matchedCount && (await studentAccount(studentId)).studentStatus !== input.status) throw conflict();
  return { studentId, studentStatus: input.status };
}

export async function getTpoApplications() {
  const { applications } = await getTpoDataset();
  return applications;
}

export async function getTpoNotifications() {
  const dashboard = await getTpoDashboard();
  const deadlineItems = dashboard.upcomingDrives.map((drive) => ({
    id: `deadline-${drive.id}`,
    type: 'drive_deadline',
    title: `${drive.companyName || 'Campus drive'} deadline approaching`,
    message: `${drive.role || 'Role'} closes on ${drive.deadline ? new Date(drive.deadline).toLocaleDateString('en-IN') : 'an upcoming date'}.`,
    createdAt: drive.deadline,
    relatedJobId: drive.id
  }));
  const applicationItems = dashboard.recentApplications.map((application) => ({
    id: `application-${application.id}`,
    type: 'application',
    title: `Application: ${application.job?.companyName || 'Campus drive'}`,
    message: `${application.student?.fullName || 'A student'} is currently ${String(application.status || '').toLowerCase() || 'in process'}.`,
    createdAt: application.updatedAt || application.appliedAt,
    relatedJobId: application.jobId
  }));
  return [...deadlineItems, ...applicationItems]
    .sort((left, right) => new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime())
    .slice(0, 20);
}
