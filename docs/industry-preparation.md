# Industry Preparation data foundation

Milestone 1 adds only branch-to-domain access mappings. It does not add company, role, recruitment, assessment, or Gemini-generated data.

## Branch-domain mappings

`branch_domain_mappings` is stored in the existing `placenexus` database and uses the canonical branch IDs from `shared/profileCatalog.json`. A mapping has a unique `(branchId, domainId)` pair, an `active` flag, timestamps, and server-recorded administrator identity. The optional `administrativeNote` is intended for TPO/ADMIN context.

Run the non-destructive seed explicitly from `backend`:

```bash
npm run seed:branch-domain-mappings
```

The seed uses `$setOnInsert` only. It creates missing initial mappings but never changes an existing mapping, including its active state or administrator note.

## Provenance required for future catalog entities

Future industry, company, job-role, and recruitment records must use `normalizeContentProvenance` from `backend/src/services/industryPreparation/provenance.js` when creating or revising data. The persisted provenance object contains:

- `sourceUrl`, `sourceTitle`, `publisher`, `accessedAt`, and `evidenceSummary`
- `verificationStatus`: `VERIFIED`, `NEEDS_REVIEW`, `UNVERIFIED`, or `OUTDATED`
- `verifiedBy`, `lastVerifiedAt`, and server-generated `revisionTimestamp`

Records presented as verified student-facing catalog content must pass `assertVerifiedContentProvenance`. A `VERIFIED` record requires complete source and reviewer metadata. Gemini output must never be treated as a source of record or used to create factual catalog entries without this provenance.

## Industry Intelligence MVP catalog

The MVP uses three additional collections in the existing main database: `industry_domains`, `industry_job_roles`, and `industry_companies`. The explicit seed is non-destructive:

```bash
cd backend
npm run seed:industry-catalog
```

It inserts only missing records by stable `id`; it does not replace any edited industry, role, or company document.

Student APIs are under `/api/industry-preparation` and require both an authenticated student account and a permitted branch-domain mapping. The API never accepts a client-supplied branch as authorization.

Company cards are source links, not job listings. They intentionally do not state current vacancies, recruitment stages, eligibility requirements, or salary data. The initial official sources are:

- [TCS Careers](https://www.tcs.com/careers)
- [NVIDIA Careers](https://jobs.nvidia.com/)
- [Qualcomm Careers](https://www.qualcomm.com/company/careers)
- [Siemens Jobs & Careers](https://www.siemens.com/en-gb/company/jobs/)
- [Bosch in India Careers](https://www.bosch.in/careers/)
- [Tata Motors Careers](https://www.tatamotors.com/careers/)
- [L&T Corporate Careers](https://www.larsentoubro.com/corporate/careers)

## Udemy course recommendations

`GET /api/industry-preparation/recommended-courses` reuses the existing course catalog and student learning-progress store; it adds no course database or alternate progress mechanism. Recommendations are scoped to active job roles in the student's permitted branch domains and match role skills/topics against course metadata, including alternatives such as `MATLAB/Simulink`.

Only Udemy records with a verified course page or verified Udemy listing URL are eligible. `sourceVerifiedAt` and `sourceVerificationStatus` distinguish those cases. Instructor names and thumbnails are optional and are included only when present in the official listing; thumbnails are restricted to Udemy's image CDN. Unverified price, prerequisite, and certificate metadata remain explicitly unverified.
