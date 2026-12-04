function studentAccessError() {
  const error = new Error('This feature is available to student accounts.');
  error.statusCode = 403;
  error.code = 'STUDENT_ACCESS_REQUIRED';
  return error;
}

export function requireStudent(req, _res, next) {
  if (req.user?.role !== 'STUDENT') return next(studentAccessError());
  return next();
}
