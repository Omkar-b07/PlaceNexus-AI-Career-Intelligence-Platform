import { changeStudentStatus, editTpoStudent, getTpoApplications, getTpoDashboard, getTpoNotifications, getTpoStudent, getTpoStudents } from '../services/tpoService.js';

export async function tpoDashboard(req, res, next) {
  try { return res.status(200).json({ success: true, data: await getTpoDashboard() }); }
  catch (error) { return next(error); }
}

export async function tpoStudents(req, res, next) {
  try { return res.set('Cache-Control', 'no-store').json({ success: true, data: { items: await getTpoStudents(req.query) } }); }
  catch (error) { return next(error); }
}

export async function tpoStudent(req, res, next) {
  try {
    const student = await getTpoStudent(req.params.studentId);
    return res.set('Cache-Control', 'no-store').json({ success: true, data: student });
  } catch (error) { return next(error); }
}

export async function updateTpoStudent(req, res, next) {
  try { return res.json({ success: true, data: await editTpoStudent(req.params.studentId, req.body) }); }
  catch (error) { return next(error); }
}

export async function updateTpoStudentStatus(req, res, next) {
  try { return res.json({ success: true, data: await changeStudentStatus(req.params.studentId, req.body, req.user.id) }); }
  catch (error) { return next(error); }
}

export async function tpoApplications(req, res, next) {
  try { return res.status(200).json({ success: true, data: { items: await getTpoApplications() } }); }
  catch (error) { return next(error); }
}

export async function tpoNotifications(req, res, next) {
  try { return res.status(200).json({ success: true, data: { items: await getTpoNotifications() } }); }
  catch (error) { return next(error); }
}

export function tpoProfile(req, res) {
  return res.status(200).json({ success: true, data: { user: req.user } });
}
