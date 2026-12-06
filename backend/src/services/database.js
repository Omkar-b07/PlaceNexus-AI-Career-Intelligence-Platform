import { MongoClient } from 'mongodb';

let databasePromise;
let legacyResumeAssignmentsCollectionPromise;

function configurationError(message) {
  const error = new Error(message);
  error.code = 'DATABASE_CONFIGURATION_ERROR';
  error.statusCode = 503;
  return error;
}

async function connectClient(uri) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}

function seedListUri(srvUri) {
  const hosts = process.env.MONGODB_SEED_HOSTS?.trim();
  if (!hosts || !srvUri.startsWith('mongodb+srv://')) return null;

  const authorityEnd = srvUri.indexOf('@');
  if (authorityEnd < 0) return null;
  const authority = srvUri.slice('mongodb+srv://'.length, authorityEnd);
  const query = new URL(srvUri).searchParams;
  query.set('tls', 'true');
  query.set('authSource', query.get('authSource') || 'admin');
  const replicaSet = process.env.MONGODB_REPLICA_SET?.trim();
  if (replicaSet) query.set('replicaSet', replicaSet);
  return `mongodb://${authority}@${hosts}/?${query.toString()}`;
}

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw configurationError('MongoDB is not configured. Set MONGODB_URI in backend/.env.');
  }

  if (!databasePromise) {
    databasePromise = (async () => {
      let client;
      try {
        client = await connectClient(uri);
      } catch (error) {
        const fallbackUri = seedListUri(uri);
        if (!fallbackUri || !/^(ECONNREFUSED|EAI_AGAIN|ENOTFOUND|ETIMEOUT)$/.test(String(error?.code || ''))) throw error;
        console.warn('MongoDB SRV lookup failed; using the configured Atlas seed-list fallback.');
        client = await connectClient(fallbackUri);
      }
      const database = client.db(process.env.MONGODB_DB_NAME?.trim() || 'placenexus');
      await database.collection('users').createIndexes([
        { key: { email: 1 }, name: 'unique_user_email', unique: true },
        { key: { googleSubject: 1 }, name: 'unique_google_subject', unique: true, sparse: true }
      ]);
      await database.collection('career_analyses').createIndex(
        { userId: 1, createdAt: -1 },
        { name: 'career_analysis_history_by_user' }
      );
      await database.collection('student_profiles').createIndex(
        { userId: 1 },
        { name: 'unique_profile_user', unique: true }
      );
      await database.collection('jobs').createIndexes([
        { key: { deadline: 1 }, name: 'jobs_by_deadline' },
        { key: { sourceType: 1, jobStatus: 1, deadline: 1 }, name: 'jobs_by_channel_status_deadline' },
        { key: { source: 1, externalId: 1 }, name: 'unique_external_job_source', unique: true, sparse: true }
      ]);
      await database.collection('applications').createIndexes([
        { key: { userId: 1, jobId: 1 }, name: 'unique_user_job_application', unique: true },
        { key: { userId: 1, updatedAt: -1 }, name: 'applications_by_user' }
      ]);
      await database.collection('notifications').createIndex(
        { userId: 1, read: 1, createdAt: -1 },
        { name: 'notifications_by_user_and_read' }
      );
      await database.collection('instant_plans').createIndex(
        { userId: 1, updatedAt: -1 },
        { name: 'instant_plans_by_user' }
      );
      await database.collection('career_roadmaps').createIndexes([
        { key: { userId: 1, updatedAt: -1 }, name: 'career_roadmaps_by_user' },
        { key: { userId: 1, requestHash: 1 }, name: 'unique_career_roadmap_generation', unique: true }
      ]);
      await database.collection('student_learning_progress').createIndex(
        { userId: 1, resourceType: 1, resourceId: 1 },
        { name: 'unique_student_learning_resource', unique: true }
      );
      await database.collection('prep_sessions').createIndexes([
        { key: { userId: 1, module: 1, startAfter: 1 }, name: 'unique_active_prep_start', unique: true,
          partialFilterExpression: { status: 'active', startAfter: { $type: 'string' } } },
        { key: { userId: 1, module: 1, completedAt: -1 }, name: 'prep_sessions_by_user_module' },
        { key: { userId: 1, sessionId: 1 }, name: 'unique_prep_session_user', unique: true }
      ]);
      await database.collection('prep_questions').createIndexes([
        { key: { module: 1, active: 1, category: 1, topic: 1 }, name: 'prep_questions_by_module_topic' }
      ]);
      await database.collection('branch_domain_mappings').createIndexes([
        { key: { branchId: 1, domainId: 1 }, name: 'unique_branch_domain_mapping', unique: true },
        { key: { branchId: 1, active: 1, domainId: 1 }, name: 'branch_domain_mappings_by_branch_access' },
        { key: { active: 1, updatedAt: -1 }, name: 'branch_domain_mappings_by_status' }
      ]);
      await database.collection('industry_domains').createIndexes([
        { key: { id: 1 }, name: 'unique_industry_domain_id', unique: true },
        { key: { active: 1, title: 1 }, name: 'industry_domains_by_status_title' }
      ]);
      await database.collection('industry_job_roles').createIndexes([
        { key: { id: 1 }, name: 'unique_industry_job_role_id', unique: true },
        { key: { domainId: 1, active: 1, title: 1 }, name: 'industry_job_roles_by_domain' },
        { key: { active: 1, title: 1 }, name: 'industry_job_roles_by_title' }
      ]);
      await database.collection('industry_companies').createIndexes([
        { key: { id: 1 }, name: 'unique_industry_company_id', unique: true },
        { key: { domainIds: 1, active: 1, name: 1 }, name: 'industry_companies_by_domain' },
        { key: { active: 1, name: 1 }, name: 'industry_companies_by_name' }
      ]);
      return database;
    })().catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }

  return databasePromise;
}

export async function getUsersCollection() {
  return (await connectDatabase()).collection('users');
}

export async function getSystemSettingsCollection() {
  return (await connectDatabase()).collection('system_settings');
}

export async function getCareerAnalysesCollection() {
  return (await connectDatabase()).collection('career_analyses');
}

export async function getStudentProfilesCollection() {
  return (await connectDatabase()).collection('student_profiles');
}

export async function getJobsCollection() {
  return (await connectDatabase()).collection('jobs');
}

export async function getApplicationsCollection() {
  return (await connectDatabase()).collection('applications');
}

export async function getNotificationsCollection() {
  return (await connectDatabase()).collection('notifications');
}

export async function getInstantPlansCollection() {
  return (await connectDatabase()).collection('instant_plans');
}

export async function getCareerRoadmapsCollection() {
  return (await connectDatabase()).collection('career_roadmaps');
}

export async function getStudentLearningProgressCollection() {
  return (await connectDatabase()).collection('student_learning_progress');
}

export async function getPrepSessionsCollection() {
  return (await connectDatabase()).collection('prep_sessions');
}

export async function getPrepQuestionsCollection() {
  return (await connectDatabase()).collection('prep_questions');
}

export async function getBranchDomainMappingsCollection() {
  return (await connectDatabase()).collection('branch_domain_mappings');
}

export async function getIndustryDomainsCollection() {
  return (await connectDatabase()).collection('industry_domains');
}

export async function getIndustryJobRolesCollection() {
  return (await connectDatabase()).collection('industry_job_roles');
}

export async function getIndustryCompaniesCollection() {
  return (await connectDatabase()).collection('industry_companies');
}

/**
 * Operational/audit records for explicitly TPO-assigned historical uploads.
 * This never stores resume text and is separate from the canonical student
 * profile resume object so a unique file reservation can prevent races.
 */
export async function getLegacyResumeAssignmentsCollection() {
  if (!legacyResumeAssignmentsCollectionPromise) {
    legacyResumeAssignmentsCollectionPromise = (async () => {
      const collection = (await connectDatabase()).collection('legacy_resume_assignments');
      await collection.createIndex(
        { legacyResumeId: 1 },
        { name: 'unique_legacy_resume_assignment', unique: true }
      );
      return collection;
    })().catch((error) => {
      legacyResumeAssignmentsCollectionPromise = undefined;
      throw error;
    });
  }
  return legacyResumeAssignmentsCollectionPromise;
}
