import React from 'react'
import { createRoot } from 'react-dom/client'
import TpoWorkspace from '../src/components/TpoWorkspace'

const realFetch = window.fetch.bind(window)
let firstList = true, failSave = false, writes = 0
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
window.fetch = async (input, init) => {
  if (firstList && String(input).includes('/fixture/tpo/students?')) {
    firstList = false; await pause(200)
    return Response.json({ error: { message: 'Directory temporarily unavailable' } }, { status: 503 })
  }
  if (init?.method === 'PATCH') {
    writes++
    if (failSave) { failSave = false; return Response.json({ error: { message: 'Update temporarily unavailable' } }, { status: 503 }) }
  }
  return realFetch(input, init)
}
const text = () => document.body.innerText
async function wait(check: () => unknown, label: string) {
  for (let i = 0; i < 200; i++) { if (check()) return; await pause(20) }
  throw Error(label + '\n' + text())
}
const see = (s: string) => wait(() => text().includes(s), s)
const button = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label && !b.disabled)
async function click(label: string) { await wait(() => button(label), label); button(label)!.click(); await pause(15) }
function change(el: HTMLSelectElement | HTMLInputElement, value: string) {
  const select = el instanceof HTMLSelectElement
  Object.getOwnPropertyDescriptor(select ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el,value)
  el.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }))
}
const field = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('label')].find(l => l.firstChild?.textContent?.trim() === label)!.querySelector('select,input') as HTMLSelectElement | HTMLInputElement
const menu = (name = 'Sample Student') => [...document.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Actions for ' + name)
async function action(value: string) {
  await wait(() => menu(), 'Student actions'); change(menu()!, value); await pause(15)
}
async function statusFilter(value: string) {
  change(field('Account status'), value); await pause(20); await wait(() => !text().includes('Loading students'), 'Filtered list')
}
async function run() {
  createRoot(document.getElementById('root')!).render(<TpoWorkspace user={{ role: 'TPO', email: 'tpo@example.invalid' }} onLogout={() => {}} />)
  await see('Loading students'); await see('Directory temporarily unavailable'); await click('Retry students')
  await wait(() => menu(), 'Directory'); change(field('Search'), 'student@example'); await pause(20)
  if (menu('blank@example.invalid') || !menu()) throw Error('Email search')
  change(field('Search'), 'no match'); await see('No students match'); change(field('Search'), 'react'); await wait(() => menu(), 'Skill search')
  change(field('Branch'), 'computer-science-engineering'); await action('view'); await see('fixture.pdf'); await see('Example Company')
  await see('student@example.invalid'); await see('Campus application history (1)'); await click('Back to students')
  await action('edit'); await see('Technical skills')
  const dialog = document.querySelector('dialog')!
  if (field('Full name',dialog).value !== 'Sample Student' || field('CGPA',dialog).value !== '8') throw Error('Prepopulated fields')
  change(field('Phone',dialog), 'letters'); await click('Save changes'); await see('valid phone number')
  change(field('Phone',dialog), '+1 555 0101234'); change(field('CGPA',dialog), '9')
  failSave = true; await click('Save changes'); await see('Update temporarily unavailable'); await click('Save changes')
  await see('Student profile saved.'); await wait(() => menu()?.closest('tr')?.innerText.includes('9'), 'Refreshed CGPA')
  const before = writes
  await action('inactive'); await see('will be signed out'); await click('Cancel')
  if (writes !== before) throw Error('Cancel submitted a status change')
  await action('inactive'); await click('Deactivate Student'); await see('No students match')
  await statusFilter('inactive'); await action('active'); await click('Reactivate Student'); await see('No students match')
  await statusFilter('active'); await action('removed'); await see('will no longer appear'); await click('Cancel')
  await action('removed'); await click('Remove from Active Directory'); await see('No students match')
  await click('Manage all students'); await wait(() => menu()?.closest('tr')?.innerText.includes('Removed'), 'Removed row')
  await statusFilter('removed'); await action('view'); await see('Campus application history (1)'); await see('fixture.pdf')
  await click('Back to students'); await action('active'); await click('Reactivate Student'); await see('No students match')
  await statusFilter('active'); await wait(() => menu(), 'Restored active student')
  await realFetch('/done', { method: 'POST', body: 'PASS' })
}
run().catch(e => realFetch('/done', { method: 'POST', body: 'FAIL ' + e.message }))
