import type { PrepSession } from '../services/api'

export function synchronizeClock(session: PrepSession) {
  return {
    timeLeftMs: session.deadlineAt ? Date.parse(session.deadlineAt) - Date.parse(session.serverNow) : null,
    wall: Date.now(), monotonic: performance.now()
  }
}

export function remainingSeconds(clock: ReturnType<typeof synchronizeClock>) {
  if (clock.timeLeftMs === null) return null
  // Wall time includes device sleep on platforms that pause the monotonic clock.
  const elapsedMs = Math.max(0, Date.now() - clock.wall, performance.now() - clock.monotonic)
  return Math.max(0, Math.ceil((clock.timeLeftMs - elapsedMs) / 1000))
}
