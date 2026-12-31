import type { EngineInterface, SessionRateLimit } from 'claude-code'

import type { Limit, Reading, Readings } from '../types'
import { change } from './store'
import type { Words } from './words'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const LENGTHS = { fiveHour: 5 * HOUR, week: 7 * 24 * HOUR }
/**
 * How much of a window has to pass before its pace tells anything. At first it does not: the first message after a move
 * reads the whole conversation again, which can take a good part of five hours' allowance within a minute.
 */
const TELLING = 0.2

export type Which = keyof typeof LENGTHS
/** In the order in which they are listed. */
export const LIMITS = ['fiveHour', 'week'] as const

function limitOf(limits: readonly SessionRateLimit[], kind: string): Limit | null {
  const found = limits.find(limit => limit.kind === kind)

  if (!found) {
    return null
  }

  const resetsAt = Date.parse(found.resetsAt ?? '')

  return { percent: found.percentUsed, resetsAt: Number.isNaN(resetsAt) ? null : resetsAt }
}

/** What the engine reports now, as a reading; null when it reports neither window. */
export function toReading(limits: readonly SessionRateLimit[], at: number): Reading | null {
  const fiveHour = limitOf(limits, 'five_hour')
  const week = limitOf(limits, 'seven_day')

  return fiveHour || week ? { fiveHour, week, at } : null
}

/** The percentage to show: a window whose reset has passed is empty again, and only a used-up one says 100. */
export function percentAt(limit: Limit, now: number): number {
  const isReset = limit.resetsAt !== null && limit.resetsAt <= now

  return isReset ? 0 : Math.min(100, Math.max(0, Math.floor(limit.percent)))
}

/** The colour of a percentage, with the borders of Claude Code's own example: https://code.claude.com/docs/en/statusline */
export function levelOf(percent: number): 'suggestion' | 'warning' | 'error' {
  return percent >= 90 ? 'error' : percent >= 70 ? 'warning' : 'suggestion'
}

/** The time of day at which a limit resets, with the weekday when that is not today. */
export function resetTime({ resetsAt }: Limit, now: number, { isReset, clock, weekdays }: Words): string {
  if (resetsAt === null) {
    return ''
  }

  const then = new Date(resetsAt)
  const time = clock(then.getHours(), then.getMinutes())
  const isToday = then.toDateString() === new Date(now).toDateString()

  return resetsAt <= now ? isReset : isToday ? time : `${weekdays[then.getDay()]} ${time}`
}

/** The same as part of a sentence. */
export function resetsAt(limit: Limit, now: number, words: Words): string {
  const time = resetTime(limit, now, words)

  return time === '' || time === words.isReset ? time : words.resets(time)
}

/** How long something lasts at the pace so far, in one unit: more would promise too much. */
export function endsIn(endsAt: number, now: number, { ends, minutes, hours, days }: Words): string {
  const left = endsAt - now

  if (left < HOUR) {
    return ends(minutes(Math.max(1, Math.round(left / MINUTE))))
  }

  return ends(left < 48 * HOUR ? hours(Math.round(left / HOUR)) : days(Math.round(left / (24 * HOUR))))
}

/** When a limit is used up at the pace so far; null when it lasts until its reset, or when that cannot be told. */
export function runsOutAt(which: Which, limit: Limit, now: number): number | null {
  const percent = percentAt(limit, now)

  if (limit.resetsAt === null || percent === 0 || percent >= 100) {
    return null
  }

  const passed = now - (limit.resetsAt - LENGTHS[which])
  const end = now - passed + (passed * 100) / percent

  return passed >= LENGTHS[which] * TELLING && end < limit.resetsAt ? end : null
}

export function agoOf(at: number, now: number, words: Words): string {
  const minutes = Math.floor((now - at) / MINUTE)
  const hours = Math.floor(minutes / 60)

  if (minutes < 1) {
    return words.justNow
  }

  return words.ago(minutes < 60 ? words.minutes(minutes) : hours < 24 ? words.hours(hours) : words.days(Math.floor(hours / 24)))
}

export function updatedAgo(at: number, now: number, words: Words): string {
  return words.updated(agoOf(at, now, words))
}

export const isFresh = (reading: Reading, now: number) => now - reading.at < HOUR

/** A limit that an account reported. `endsAt` is when it runs out at the pace so far. */
export type Used = { which: Which; limit: Limit; percent: number; endsAt: number | null }

/**
 * The limits an account reported, the one used most first, and of two alike the one with the later reset. Only an
 * account that is in use, and has been used within the hour, is about to run out.
 */
export function usedOf(reading: Reading | undefined, now: number, isInUse: boolean): Used[] {
  const isGoing = isInUse && reading !== undefined && isFresh(reading, now)
  const used = LIMITS.flatMap(which => {
    const limit = reading?.[which]

    return limit ? [{ which, limit, percent: percentAt(limit, now), endsAt: isGoing ? runsOutAt(which, limit, now) : null }] : []
  })

  return used.sort((a, b) => b.percent - a.percent || (b.limit.resetsAt ?? 0) - (a.limit.resetsAt ?? 0))
}

export function isUsedUp(reading: Reading | undefined, now: number): boolean {
  return usedOf(reading, now, false)[0]?.percent === 100
}

/** The limit that runs out first at the pace so far; null when each lasts until its reset, or one has run out already. */
export function firstToEnd(used: readonly Used[]): (Used & { endsAt: number }) | null {
  const isStopped = used.some(({ percent }) => percent === 100)
  const ending = isStopped ? [] : used.flatMap(one => (one.endsAt === null ? [] : { ...one, endsAt: one.endsAt }))

  return ending.sort((a, b) => a.endsAt - b.endsAt)[0] ?? null
}

function limitIn(value: unknown): Limit | null {
  const { percent, resetsAt } = (value ?? {}) as Partial<Limit>

  return typeof percent === 'number' ? { percent, resetsAt: typeof resetsAt === 'number' ? resetsAt : null } : null
}

function readingsIn(value: unknown): Readings {
  const found: Readings = {}

  for (const [id, entry] of Object.entries(value ?? {})) {
    const { fiveHour, week, at } = (entry ?? {}) as Partial<Reading>

    if (typeof at === 'number') {
      found[id] = { fiveHour: limitIn(fiveHour), week: limitIn(week), at }
    }
  }

  return found
}

export async function loadReadings($: EngineInterface): Promise<Readings> {
  return readingsIn(await $.store.get('readings'))
}

export async function saveReading($: EngineInterface, id: string, reading: Reading): Promise<void> {
  await change($, 'readings', held => ({ ...readingsIn(held), [id]: reading }))
}

export async function forgetReading($: EngineInterface, id: string): Promise<void> {
  await change($, 'readings', held => {
    const { [id]: _, ...others } = readingsIn(held)

    return others
  })
}
