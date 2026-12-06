import React from 'react'
import { createRoot } from 'react-dom/client'
import AptitudePrep from '../src/components/AptitudePrep'
import InterviewPrep from '../src/components/InterviewPrep'
import { canLeavePreparation } from '../src/hooks/usePreparationResume'

const root = createRoot(document.getElementById('root')!)
const realFetch = window.fetch.bind(window)
const stage = location.hash.slice(1)
const requests = new Map<string, number>()
let failHistory = false, failDashboard = !stage, failTopics = !stage, malformed = stage === 'aptitude'
let failDiscovery = !stage
window.fetch = async (input, init) => {
  const path = new URL(String(input), location.href).pathname
  requests.set(path, (requests.get(path) ?? 0) + 1)
  if (failHistory && path.endsWith('/history') || failDashboard && path.endsWith('/dashboard') || failTopics && path.endsWith('/topics')
    || failDiscovery && path.endsWith('/sessions/active')) {
    return Response.json({ error: { message: 'Temporary test outage' } }, { status: 503 })
  }
  if (malformed && /\/sessions\/[^/]+$/.test(path) && !path.endsWith('/active')) {
    malformed = false
    return Response.json({ data: { questions: null } })
  }
  return realFetch(input, init)
}
const text = () => document.body.innerText
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent!.trim() === label)
const wait = async (check: () => unknown, label: string) => {
  for (let i = 0; i < 250; i++) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 16))
  }
  throw new Error(label + '\n' + text())
}
const click = async (label: string) => {
  await wait(() => button(label) && !button(label)!.disabled, label)
  button(label)!.click()
}
const has = (value: string) => wait(() => text().includes(value), value)
const selectSize = async (size: string) => {
  await wait(() => [...document.querySelectorAll('label')].some(l => l.firstChild?.textContent === 'Questions' && !l.querySelector('select')?.disabled), 'Question count')
  const select = [...document.querySelectorAll('label')].find(l => l.firstChild?.textContent === 'Questions')!.querySelector('select')!
  select.value = size; select.dispatchEvent(new Event('change', { bubbles: true }))
}
const typeAnswer = (value: string) => {
  const field = document.querySelector('textarea')!
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
function reload(next: string) {
  // Stage is the test step only. The application gets all student state over HTTP.
  sessionStorage.clear(); localStorage.clear()
  location.hash = next; location.reload()
}

async function scenario() {
  if (stage.startsWith('interview')) root.render(<InterviewPrep />)
  else root.render(<AptitudePrep />)
  if (!stage) {
    await has('No completed sessions yet.')
    await has('Retry dashboard'); await has('Retry topics')
    if (text().includes('0 questions available')) throw new Error('An outage appeared as an empty bank')
    failTopics = false; await click('Retry topics'); await has('3 questions available')
    if (requests.get('/fixture/api/aptitude/dashboard') !== 1) throw new Error('Topics retry reloaded the dashboard')
    failDashboard = false; await click('Retry dashboard')
    await has('Retry active sessions')
    if (!button('Start preparation')!.disabled) throw new Error('Start enabled before discovery succeeded')
    failDiscovery = false; await click('Retry active sessions')
    await click('Timed'); await click('Start preparation'); await has('Question 1 of 3')
    await click('A'); await click('Next'); await has('Question 2 of 3'); await click('B')
    await wait(() => button('B')?.getAttribute('aria-pressed') === 'true' && !button('Save and return')?.disabled, 'Saved answer')
    await realFetch('/advance'); reload('aptitude'); return
  }
  if (stage === 'aptitude') {
    await has('Resume session')
    if (!button('Start preparation')?.disabled) throw new Error('Start allowed before recovery choice')
    await click('Start new session'); await wait(() => !button('Start preparation')?.disabled, 'Explicit start choice')
    await click('Start preparation'); await has('Question 1 of 3'); await click('Save and return')
    await wait(() => document.querySelectorAll('.prep-recovery-row').length === 2, 'Both sessions are recoverable')
    await click('Resume session'); await has('response was incomplete')
    await click('Resume session'); await has('Question 1 of 3')
    await click('Submit & evaluate'); await has('No scored attempts'); await click('Back to preparation')
    await wait(() => document.querySelectorAll('.prep-recovery-row').length === 1, 'Original timed session is still active')
    await click('Resume session'); await has('Question 2 of 3')
    await wait(() => button('B')?.getAttribute('aria-pressed') === 'true' && /14:00|13:59/.test(text()), 'Restored answer and original deadline')
    await click('Previous'); await wait(() => button('A')?.getAttribute('aria-pressed') === 'true', 'Earlier answer')
    failHistory = true; await click('Submit & evaluate'); await has('50% accuracy'); await has('Retry history')
    await has('Question review'); failHistory = false; await click('Retry history'); await click('Back to preparation')
    const scoredRow = () => [...document.querySelectorAll('.prep-history-list article')].find(row => row.textContent?.includes('50% accuracy'))
    await wait(() => scoredRow()?.querySelector('button'), 'History contains the completed timed session')
    scoredRow()!.querySelector('button')!.click()
    await has('PRACTICE RESULTS'); await has('50% accuracy'); await click('Back to preparation')
    await click('Timed'); await click('Start preparation'); await has('Question 1 of 3')
    await realFetch('/expire'); reload('expired'); return
  }
  if (stage === 'expired') {
    await click('View expired result'); await has('Time expired. Your saved answers were graded.')
    await has('No scored attempts'); reload('interview-start'); return
  }
  if (stage === 'interview-start') {
    await selectSize('2'); await click('Start mock interview'); await has('Question 1 of 2')
    typeAnswer('First saved response'); await click('Evaluate answer'); await click('Next question')
    await has('Question 2 of 2'); typeAnswer('Second saved draft')
    await has('Saving draft')
    const originalConfirm = window.confirm
    window.confirm = () => false
    try { if (canLeavePreparation()) throw new Error('Unsaved navigation could not be cancelled') }
    finally { window.confirm = originalConfirm }
    await wait(() => !text().includes('Saving draft'), 'Interview draft autosaved')
    if (!canLeavePreparation()) throw new Error('Navigation was blocked after saving')
    root.render(<AptitudePrep />); await has('Start preparation')
    root.render(<InterviewPrep />); await click('Resume session'); await has('Question 2 of 2')
    if (document.querySelector('textarea')?.value !== 'Second saved draft') throw new Error('Section change lost a saved draft')
    reload('interview-draft'); return
  }
  await click('Resume session'); await has('Question 2 of 2')
  if (document.querySelector('textarea')?.value !== 'Second saved draft') throw new Error('Missing restored draft')
  if (stage === 'interview-draft') {
    await click('Evaluate answer'); await has('Reference approach')
    await click('Save and return'); await click('Resume session'); await has('Reference approach')
    reload('interview-review'); return
  }
  await has('Reference approach')
  failHistory = true; await click('Complete interview'); await has('Interview review'); await has('Retry history')
  await has('First saved response'); await has('Second saved draft'); await has('No scored attempts'); await has('Reviewed approach')
  failHistory = false; await click('Retry history'); await click('Back to interview preparation')
  await click('Review interview'); await has('First saved response'); await has('Reviewed approach'); await has('No scored attempts')
  await realFetch('/done', { method: 'POST', body: 'PASS' })
}
scenario().catch(error => realFetch('/done', { method: 'POST', body: 'FAIL ' + error.message }))
