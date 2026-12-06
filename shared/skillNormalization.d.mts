export function extractSkillName(value: unknown): string;
export function canonicalSkill(value: unknown): string;
export function normalizeSkill(value: unknown): string;
export function skillsMatch(left: unknown, right: unknown): boolean;
export function matchesSkillFilter(skills: readonly string[], query?: string): boolean;
export function extractSkills(value: unknown): string[];
export function uniqueSkills(value: unknown): string[];
export function isCatalogSkill(value: unknown): boolean;
export function catalogSkills(): string[];
