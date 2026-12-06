import type { PreparationAvailability } from '../services/api'

export type Selection = { category: string; topic: string; difficulty: string; size: number | null }
const levels = ['Beginner', 'Intermediate', 'Advanced']

export function configurationOptions(rows: PreparationAvailability[], selection: Selection, defaultSize: number) {
  const categoryRows = rows.filter(row => !selection.category || row.category === selection.category)
  const topicRows = categoryRows.filter(row => !selection.topic || row.topic === selection.topic)
  const difficulties = levels.filter(level => topicRows.some(row => row.difficulty === level))
  const difficulty = selection.difficulty && !difficulties.includes(selection.difficulty) ? difficulties[0] ?? '' : selection.difficulty
  const available = topicRows.reduce((sum, row) => sum + (!difficulty || row.difficulty === difficulty ? row.count : 0), 0)
  const maxSize = Math.min(40, available)
  const count = selection.size ?? Math.min(defaultSize, maxSize)
  return { topics: [...new Set(categoryRows.map(row => row.topic))].sort(), difficulties, difficulty, available, maxSize, count,
    canStart: Number.isInteger(count) && count > 0 && count <= maxSize }
}

export function recommendedSelection(rows: PreparationAvailability[], selection: Selection, topic: string): Selection {
  const matches = rows.filter(row => row.topic === topic)
  const category = matches.find(row => row.category === selection.category)?.category ?? matches[0]?.category
  if (!category) return selection
  const supported = levels.filter(level => matches.some(row => row.category === category && row.difficulty === level))
  return { ...selection, category, topic, difficulty: supported.includes(selection.difficulty) ? selection.difficulty : supported[0] }
}
