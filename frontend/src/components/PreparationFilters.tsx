import { useState } from 'react'
import type { PreparationAvailability } from '../services/api'
import { configurationOptions, recommendedSelection, type Selection } from './preparationConfiguration'

export function usePreparationConfiguration(module: 'aptitude' | 'interview', rows: PreparationAvailability[] = []) {
  const [message, setMessage] = useState('')
  const [selection, setSelection] = useState<Selection>({ category: module === 'interview' ? 'Technical Interview' : '',
    topic: '', difficulty: module === 'interview' ? 'Beginner' : '', size: null })
  function select(update: (previous: Selection) => Selection) {
    setMessage('')
    setSelection(update)
  }
  return { ...selection, ...configurationOptions(rows, selection, module === 'interview' ? 5 : 10),
    categories: [...new Set(rows.map(row => row.category))].sort(), message, setMessage,
    hasTopic: (topic: string) => rows.some(row => row.topic === topic),
    selectCategory: (category: string) => select(s => ({ ...s, category, topic: '' })),
    selectTopic: (topic: string) => select(s => ({ ...s, topic })),
    selectDifficulty: (difficulty: string) => select(s => ({ ...s, difficulty })),
    selectSize: (size: number) => select(s => ({ ...s, size })),
    recommend: (topic: string) => select(s => recommendedSelection(rows, s, topic)) }
}

type Builder = ReturnType<typeof usePreparationConfiguration>

export function PreparationFilters({ builder, mixedLevels = false }: { builder: Builder; mixedLevels?: boolean }) {
  return <>
    <label>Topic<select value={builder.topic} onChange={event => builder.selectTopic(event.target.value)}>
      {builder.topic && !builder.topics.includes(builder.topic) && <option value={builder.topic} disabled>{builder.topic} (unavailable)</option>}
      <option value="">All available topics</option>{builder.topics.map(topic => <option key={topic}>{topic}</option>)}
    </select></label>
    <label>Difficulty<select value={builder.difficulty} disabled={!builder.difficulties.length} onChange={event => builder.selectDifficulty(event.target.value)}>
      {mixedLevels && <option value="">All available levels</option>}{builder.difficulties.map(level => <option key={level}>{level}</option>)}
    </select></label>
    <label>Questions<select value={builder.canStart ? builder.count : ''} disabled={!builder.maxSize} onChange={event => builder.selectSize(Number(event.target.value))}>
      {!builder.canStart && <option value="" disabled>{builder.maxSize ? 'Choose a size' : 'None available'}</option>}
      {Array.from({ length: builder.maxSize }, (_, i) => <option value={i + 1} key={i}>{i + 1}</option>)}
    </select></label>
  </>
}

export function PreparationCount({ builder }: { builder: Builder }) {
  return <p aria-live="polite">{builder.available} {builder.available === 1 ? 'question' : 'questions'} available.
    {builder.available > 0 && !builder.canStart && ` You selected ${builder.count}. Choose a smaller size or change the filters.`}
    {!builder.available && (builder.categories.length ? ' Change the filters to start a session.' : ' This module has no eligible questions.')}</p>
}
