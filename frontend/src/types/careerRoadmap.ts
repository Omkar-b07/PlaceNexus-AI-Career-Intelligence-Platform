export type RoadmapEvidenceMode = 'profile' | 'resume'

export type RoadmapTask = {
  id: string
  title: string
  description: string
  skill: string
  estimatedHours: number
  completed: boolean
}

export type RoadmapCourse = {
  id: string
  title: string
  provider: string
  skills: string[]
  matchedSkills: string[]
  difficulty: string
  prerequisites: string[]
  prerequisiteStatus: 'VERIFIED' | 'UNVERIFIED'
  estimatedHours: number | null
  priceStatus: 'FREE' | 'PAID' | 'UNVERIFIED'
  price: number | null
  currency: string | null
  certificateStatus: 'AVAILABLE' | 'UNAVAILABLE' | 'UNVERIFIED'
  url: string
  sourceUrl: string
  sourceVerifiedAt: string
  sourceVerificationStatus?: 'VERIFIED_PAGE' | 'VERIFIED_LISTING_URL' | 'UNVERIFIED_CANDIDATE'
  roleKeywords: string[]
  reason: string
  relatedSkills: string[]
  relatedTasks: { week: number; taskId: string; title: string }[]
  progress?: string | null
}

export type RoadmapCertification = {
  id: string
  name: string
  issuer: string
  skills: string[]
  roleKeywords: string[]
  prerequisites: string[]
  prerequisiteStatus: 'VERIFIED' | 'UNVERIFIED'
  difficulty: string
  examCost: number | null
  currency: string | null
  costStatus: 'FREE' | 'PAID' | 'UNVERIFIED'
  classification: string
  url: string
  sourceUrl: string
  sourceVerifiedAt: string
  reason: string
  relatedSkills: string[]
  relatedTasks: { week: number; taskId: string; title: string }[]
  progress?: string | null
}

export type CareerRoadmap = {
  id: string
  target: {
    jobId: string | null
    companyName: string
    role: string
    jobDescription: string
    updatedAt: string | null
  }
  targetRole: string
  jdSummary: string
  jdAnalysis: {
    requiredSkills: string[]
    preferredSkills: string[]
    responsibilities: string[]
    roleKeywords: string[]
  }
  evidenceMode: RoadmapEvidenceMode
  skillMatch: {
    requiredMatched: string[]
    requiredMissing: string[]
    preferredMatched: string[]
    preferredMissing: string[]
    partiallyDemonstrated: string[]
    matchPercentage: number
  }
  prioritizedGaps: { skill: string; priority: 'High' | 'Medium' | 'Low'; reason: string }[]
  weeks: 2 | 4 | 6 | 8
  preferences: { budget: 'ANY' | 'FREE' | 'PAID'; difficulty: string; hoursPerWeek: number }
  weeklyPlan: { week: number; objective: string; tasks: RoadmapTask[] }[]
  technicalQuestions: { question: string; answer: string; explanation: string; relatedSkills: string[] }[]
  hrQuestions: { question: string; answerGuidance: string }[]
  dsaTopics: { topic: string; reason: string; practicePrompts: string[] }[]
  practicalExercises: { title: string; description: string; relatedSkills: string[]; estimatedHours: number }[]
  courseRecommendations: RoadmapCourse[]
  certificationRecommendations: RoadmapCertification[]
  generationSource: 'gemini'
  roadmapVersion: number
  generatedAt: string
  updatedAt: string
  stale: boolean
}

export type RoadmapSummary = Pick<CareerRoadmap, 'id' | 'target' | 'evidenceMode' | 'weeks' | 'roadmapVersion' | 'generatedAt' | 'updatedAt' | 'skillMatch'>

export type RoadmapEvidence = {
  profileSkills: string[]
  resumeAvailability: 'NO_UPLOAD' | 'PARSED' | 'PARSING_FAILED' | 'PARSING_PENDING' | 'LEGACY_METADATA'
  resumeName: string | null
}
