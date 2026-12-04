import dns from 'node:dns';
import { isIP } from 'node:net';
import { MongoClient } from 'mongodb';

let preparationDatabasePromise;
let preparationDnsConfigured = false;

function configurationError(message) {
  const error = new Error(message);
  error.code = 'PREPARATION_DATABASE_CONFIGURATION_ERROR';
  error.statusCode = 503;
  return error;
}

function configurePreparationDns() {
  if (preparationDnsConfigured) return;
  const configuredServers = process.env.PREPARATION_MONGODB_DNS_SERVERS?.split(',').map((server) => server.trim()).filter(Boolean) || [];
  if (configuredServers.some((server) => !isIP(server))) {
    throw configurationError('Preparation MongoDB DNS configuration is invalid.');
  }
  if (configuredServers.length) dns.setServers(configuredServers);
  preparationDnsConfigured = true;
}

function connectionCategory(error) {
  const causes = [];
  const seen = new Set();
  let current = error;
  while (current && !seen.has(current)) {
    causes.push(current);
    seen.add(current);
    current = current.cause;
  }
  if (causes.some((cause) => cause.name === 'MongoParseError')) return 'configuration';
  if (causes.some((cause) => cause.code === 18 || cause.code === 13
    || ['AuthenticationFailed', 'Unauthorized'].includes(cause.codeName))) return 'authentication';
  if (causes.some((cause) => ['querySrv', 'queryTxt'].includes(cause.syscall))) return 'dns';
  if (causes.some((cause) => cause.syscall === 'connect'
    || ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(cause.code))) return 'network';
  return 'unavailable';
}

function publicConnectionError(category, cause) {
  const messages = {
    configuration: 'The preparation database configuration is invalid. Contact support.',
    authentication: 'The preparation database rejected its configured credentials or permissions. Contact support.',
    dns: 'The preparation database DNS lookup failed. Try again; if it continues, contact support.',
    network: 'The preparation database could not be reached. Check Atlas network access for this backend and try again.',
    unavailable: 'The preparation database is temporarily unavailable. Try again shortly.'
  };
  const error = new Error(messages[category], { cause });
  error.code = `PREPARATION_DATABASE_${category.toUpperCase()}`;
  error.statusCode = 503;
  return error;
}

function retryableConnectionError(error) {
  const category = connectionCategory(error);
  return category === 'dns' || category === 'network' || category === 'unavailable';
}

async function connectWithRetry(uri) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
    try {
      await client.connect();
      const database = client.db(process.env.PREPARATION_MONGODB_DB_NAME?.trim() || 'PlaceNexusPreparation');
      await database.collection('dsaProblems').createIndexes([
        { key: { externalId: 1 }, name: 'unique_dsa_external_id', unique: true },
        { key: { title: 1 }, name: 'dsa_problems_by_title' },
        { key: { difficulty: 1 }, name: 'dsa_problems_by_difficulty' },
        { key: { topics: 1 }, name: 'dsa_problems_by_topic' }
      ]);
      await database.collection('dsaProgress').createIndexes([
        { key: { userId: 1 }, name: 'unique_dsa_progress_user', unique: true },
        { key: { 'solvedProblems.problemId': 1 }, name: 'dsa_progress_by_problem' }
      ]);
      return database;
    } catch (error) {
      await client.close().catch(() => {});
      lastError = error;
      const category = connectionCategory(error);
      console.error('[preparation-database] Connection attempt failed.', JSON.stringify({
        category,
        attempt,
        errorType: error.name || 'Error',
        code: error.code || null,
        syscall: error.syscall || null
      }));
      if (attempt === 2 || !retryableConnectionError(error)) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw publicConnectionError(connectionCategory(lastError), lastError);
}

export async function connectPreparationDatabase() {
  const uri = process.env.PREPARATION_MONGODB_URI?.trim();
  if (!uri) {
    throw configurationError('Preparation MongoDB is not configured. Set PREPARATION_MONGODB_URI in backend/.env.');
  }

  configurePreparationDns();
  if (!preparationDatabasePromise) {
    preparationDatabasePromise = connectWithRetry(uri).catch((error) => {
      preparationDatabasePromise = undefined;
      throw error;
    });
  }

  return preparationDatabasePromise;
}

export async function getDsaProblemsCollection() {
  return (await connectPreparationDatabase()).collection('dsaProblems');
}

export async function getDsaProgressCollection() {
  return (await connectPreparationDatabase()).collection('dsaProgress');
}

export const __test = Object.freeze({ connectionCategory, publicConnectionError, retryableConnectionError });
