import { expect, test } from 'claude-code/testing'

import type { Reading } from '../types'
import {
  agoOf,
  endsIn,
  firstToEnd,
  isUsedUp,
  levelOf,
  loadReadings,
  percentAt,
  resetsAt,
  resetTime,
  runsOutAt,
  saveReading,
  toReading,
  updatedAgo,
  usedOf,
} from '../hooks/usage'
import { WORDS } from '../hooks/words'
import { fakeEngine } from './fakes'

const NOW = Date.UTC(2026, 11, 30, 4, 0)
const HOUR = 3_600_000
const week = (percent: number, hours = 50): Reading => ({ fiveHour: null, week: { percent, resetsAt: NOW + hours * HOUR }, at: NOW })
const { zh, en } = WORDS

test('takes the two windows the engine reports, and none when it reports none', async () => {
  const reported = [
    { kind: 'seven_day', percentUsed: 38.2, resetsAt: '2026-12-30T06:00:00.000Z' },
    { kind: 'five_hour', percentUsed: 7 },
    { kind: 'something_new', percentUsed: 99 },
  ] as any
  expect(toReading(reported, NOW)).toEqual({
    fiveHour: { percent: 7, resetsAt: null },
    week: { percent: 38.2, resetsAt: NOW + 2 * HOUR },
    at: NOW,
  })
  expect(toReading([reported[0]], NOW)?.fiveHour).toBe(null)
  expect(toReading([reported[2]], NOW)).toBe(null)
  expect(toReading([], NOW)).toBe(null)
})

test('a window past its reset counts as empty', async () => {
  expect(percentAt({ percent: 93, resetsAt: NOW - 1 }, NOW)).toBe(0)
  expect(percentAt({ percent: 93, resetsAt: NOW + 1 }, NOW)).toBe(93)
  expect(percentAt({ percent: 46.4, resetsAt: null }, NOW)).toBe(46)
  expect(percentAt({ percent: 104, resetsAt: null }, NOW)).toBe(100)
  // Not used up yet, so it must not read as 100%.
  expect(percentAt({ percent: 99.9, resetsAt: null }, NOW)).toBe(99)
})

test('the colour says how much is used, whatever the plan', async () => {
  expect([0, 69, 70, 89, 90, 100].map(levelOf)).toEqual(['suggestion', 'suggestion', 'warning', 'warning', 'error', 'error'])
})

test('a reset is given as a time of day, and on another day with that day', async () => {
  const wednesday = (hours: number, minutes = 0) => new Date(2026, 11, 30, hours, minutes).getTime()
  const at = (resetsAt: number | null) => ({ percent: 1, resetsAt })
  const saturday = new Date(2027, 0, 2, 9, 5).getTime()
  const now = wednesday(20)
  expect(resetTime(at(wednesday(23, 10)), now, zh)).toBe('23:10')
  expect(resetTime(at(wednesday(23, 10)), now, en)).toBe('11:10 PM')
  expect(resetTime(at(wednesday(24, 0)), now, zh)).toBe('周四 00:00')
  expect(resetTime(at(wednesday(24, 0)), now, en)).toBe('Thu 12 AM')
  expect(resetTime(at(saturday), now, zh)).toBe('周六 09:05')
  expect(resetTime(at(saturday), now, en)).toBe('Sat 9:05 AM')
  expect(resetTime(at(wednesday(36, 0)), now, en)).toBe('Thu 12 PM')
  expect(resetsAt(at(saturday), now, zh)).toBe('周六 09:05 重置')
  expect(resetsAt(at(saturday), now, en)).toBe('resets Sat 9:05 AM')
  // Once it has passed, or when it was not reported.
  expect([resetTime(at(now), now, zh), resetsAt(at(now), now, zh), resetsAt(at(now), now, en)]).toEqual(['已重置', '已重置', 'has reset'])
  expect([resetTime(at(null), now, zh), resetsAt(at(null), now, zh)]).toEqual(['', ''])
})

test('words for how long something lasts, and how old it is', async () => {
  const ends = (ms: number, words = zh) => endsIn(NOW + ms, NOW, words)
  expect(ends(30_000)).toBe('约 1 分钟后用完')
  expect(ends(40 * 60_000)).toBe('约 40 分钟后用完')
  expect(ends(80 * 60_000)).toBe('约 1 小时后用完')
  expect(ends(3.6 * HOUR)).toBe('约 4 小时后用完')
  expect(ends(47 * HOUR)).toBe('约 47 小时后用完')
  expect(ends(50 * HOUR)).toBe('约 2 天后用完')
  expect([40 / 60, 3.6, 50].map(hours => ends(hours * HOUR, en))).toEqual(['runs out in ~40 min', 'runs out in ~4 h', 'runs out in ~2 d'])
  expect(agoOf(NOW, NOW + 59_000, zh)).toBe('刚刚')
  expect(updatedAgo(NOW, NOW + 59_000, zh)).toBe('刚刚更新')
  expect(updatedAgo(NOW, NOW + 11 * 60_000, zh)).toBe('11 分钟前更新')
  expect(updatedAgo(NOW, NOW + 3.5 * HOUR, zh)).toBe('3 小时前更新')
  expect(updatedAgo(NOW, NOW + 50 * HOUR, zh)).toBe('2 天前更新')
  expect(updatedAgo(NOW, NOW + 59 * 60_000, en)).toBe('updated 59 min ago')
  // With nothing to tell, a limit is still named.
  expect([zh.tells('本周', ''), en.tells('Weekly', '')]).toEqual(['本周额度', 'Weekly limit'])
})

test('tells when a limit runs out at the pace so far, once there is enough to go by', async () => {
  const inFiveHours = (percent: number, left: number) => runsOutAt('fiveHour', { percent, resetsAt: NOW + left * HOUR }, NOW)
  // Two of the five hours have passed and took 60 %: the rest lasts another 80 minutes.
  expect(inFiveHours(60, 3)).toBe(NOW + 80 * 60_000)
  expect(inFiveHours(40, 3)).toBe(null)
  // The first message after a move takes much at once, which says nothing about the hours to come.
  expect(inFiveHours(30, 4.5)).toBe(null)
  expect(inFiveHours(100, 3)).toBe(null)
  expect(inFiveHours(0, 3)).toBe(null)
  expect(runsOutAt('week', { percent: 96, resetsAt: NOW + 84 * HOUR }, NOW)).toBe(NOW + 3.5 * HOUR)
  expect(runsOutAt('week', { percent: 96, resetsAt: null }, NOW)).toBe(null)
  expect(runsOutAt('week', { percent: 96, resetsAt: NOW - 1 }, NOW)).toBe(null)
})

const both = (fiveHour: number, weekly: number): Reading => ({
  fiveHour: { percent: fiveHour, resetsAt: NOW + 3 * HOUR },
  week: { percent: weekly, resetsAt: NOW + 50 * HOUR },
  at: NOW,
})

test('of two limits the one that is used most comes first', async () => {
  const order = (reading: Reading | undefined) => usedOf(reading, NOW, false).map(({ which, percent }) => `${which} ${percent}`)
  expect(order(undefined)).toEqual([])
  expect(order(week(8))).toEqual(['week 8'])
  expect(order(both(10, 30))).toEqual(['week 30', 'fiveHour 10'])
  expect(order(both(94, 21))).toEqual(['fiveHour 94', 'week 21'])
  // With both used up, there is the later reset to wait for.
  expect(order(both(100, 100))).toEqual(['week 100', 'fiveHour 100'])
  expect([isUsedUp(both(100, 3), NOW), isUsedUp(both(99, 3), NOW), isUsedUp(undefined, NOW)]).toEqual([true, false, false])
})

test('only an account that is in use, and has been used within the hour, is about to run out', async () => {
  const first = (reading: Reading, isInUse = true) => firstToEnd(usedOf(reading, NOW, isInUse))
  expect(first(both(60, 65))).toMatchObject({ which: 'fiveHour', endsAt: NOW + 80 * 60_000 })
  expect(first(both(10, 30))).toBe(null)
  expect(first(both(60, 65), false)).toBe(null)
  expect(first({ ...both(60, 65), at: NOW - HOUR })).toBe(null)
  // With both about to run out, it is the one that does so first.
  expect(first(both(10, 96))?.which).toBe('week')
  expect(first(both(45, 96))?.which).toBe('fiveHour')
  // Once one has run out there is its reset to wait for, whatever the other does.
  expect(first(both(100, 96))).toBe(null)
})

test('two conversations saving at once both keep their reading', async () => {
  const { $ } = fakeEngine()
  await Promise.all([saveReading($, 'a', week(10)), saveReading($, 'b', week(20))])
  expect(await loadReadings($)).toEqual({ a: week(10), b: week(20) })
})

test('what is stored but is no reading is left out', async () => {
  const { $ } = fakeEngine({ stored: { readings: { a: week(10), b: 'junk', c: { week: { percent: 1 } }, d: { at: NOW, week: { percent: 'x' } } } } })
  expect(await loadReadings($)).toEqual({ a: week(10), d: { fiveHour: null, week: null, at: NOW } })
  expect(await loadReadings(fakeEngine({ stored: { readings: 7 } }).$)).toEqual({})
})
