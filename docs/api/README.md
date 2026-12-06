# API reference

The backend listens on port `5000` by default.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health check |
| `POST` | `/resume/upload` | Upload and extract PDF, DOCX, JPG, JPEG, PNG, or WEBP resumes |
| `POST` | `/analyze` | Compare `resumeText` with `jobDescription` |
| `POST` | `/job/analyze` | Alias for career analysis |
| `POST` | `/career/simulate` | Recompute a score with selected skills |
| `GET` | `/career/history` | List the signed-in student's saved analyses |
| `GET` | `/career/history/:historyId` | Retrieve one saved analysis |
| `GET` | `/api/career-roadmaps/evidence` | Return the signed-in student's canonical profile skills and resume availability (never resume text) |
| `POST` | `/api/career-roadmaps/generate` | Generate/cache a JD preparation roadmap from `jobId` or `jobDescription`, `evidenceMode`, `weeks`, and study preferences |
| `GET` | `/api/career-roadmaps` | List the signed-in student's saved roadmaps |
| `GET` | `/api/career-roadmaps/:roadmapId` | Retrieve an owned roadmap and its current stale status |
| `PATCH` | `/api/career-roadmaps/:roadmapId/tasks/:taskId` | Update one owned roadmap task using `{ "completed": true }` |
| `POST` | `/api/career-roadmaps/:roadmapId/regenerate` | Regenerate an owned roadmap using its saved target and evidence mode |
| `GET` | `/api/recommendations/courses` | List curated course records; supports `skill`, `provider`, `difficulty`, and `budget` filters |
| `GET` | `/api/recommendations/certifications` | List curated professional certification records with the same filters |
| `POST` | `/api/recommendations/courses/:resourceId/save` | Save a catalog course for the signed-in student |
| `PATCH` | `/api/recommendations/courses/:resourceId/progress` | Set course progress to `saved`, `in_progress`, or `completed` |
| `POST` | `/api/recommendations/certifications/:resourceId/save` | Save a certification as `interested` |
| `PATCH` | `/api/recommendations/certifications/:resourceId/progress` | Set certification progress to `interested`, `preparing`, `completed`, or `obtained` |

Successful API responses use `{ success: true, data: ... }`. Upload files use the multipart field name `resume`.

Roadmap endpoints require a signed-in student account. `evidenceMode` must be `profile` or `resume`; the server reads only the selected canonical source. Valid roadmap lengths are 2, 4, 6, and 8 weeks. A request may select a published on-campus `jobId` or provide a JD snapshot, but not both. Roadmap task and learning progress are scoped to the authenticated student. Generation and regeneration are limited to four requests per user per minute in each backend process, with identical in-flight and cached requests coalesced.

Course and professional certification records are maintained separately in `backend/src/services/careerResourceCatalog.js`. Roadmap generation includes courses covering at least one missing JD skill, or curated target-role resources when no gaps are identified. Skill aliases are normalized before matching, and unknown price or difficulty metadata does not by itself remove an otherwise relevant course. Budget and difficulty preferences rank relevant matches without suppressing them; explicit catalog filters can still narrow the results and be reset. The catalog currently contains 30 courses (26 from Udemy) and 2 professional certifications. Links, prices, durations, prerequisite details, and certificate availability are labeled according to the evidence stored with each record; no catalog listing uses model-generated URLs or prices. `GEMINI_API_KEY` and optional `GEMINI_MODEL` are backend-only configuration; unavailable or invalid Gemini responses produce an API error with a retryable message.

DSA practice uses the separate `PREPARATION_MONGODB_URI` connection and the `dsaProblems` / `dsaProgress` collections in `PREPARATION_MONGODB_DB_NAME` (default `PlaceNexusPreparation`). If Node's DNS resolver cannot reach the system-configured resolver, `PREPARATION_MONGODB_DNS_SERVERS` may contain a comma-separated list of resolver IP addresses; it affects Node DNS lookups in that backend process. Preparation database connection failures are retried once, logged without connection-string details, and returned as actionable API errors. The DSA page's Try again action reloads the problem list, dashboard, and topic filters.
