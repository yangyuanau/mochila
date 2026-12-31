import type { EngineInterface } from 'claude-code'

import type { Bringing, Window } from '../types'
import { hasBegun, loadConversations, stillThere } from './conversations'
import { supportOf } from './entry'
import { BRING, LISTS, START } from './helper'
import { wordsOf } from './language'
import { fileOf, homeOf, openWindows, output } from './mac'
import { noteBringing, show, view } from './state'

/** Each one that is shown is a process of about 250 MB. Claude ends it 15 to 30 minutes after another one is shown. */
const MOST = 30
/** As many come when the memory of this Mac is not known. */
const FEW = 8
/** One that has not loaded by then is skipped. */
const SECONDS_EACH = '15'
const SECOND = 1_000
/** The helper writes down a step more often than this, unless it was ended. */
const LONGEST_STEP = 60_000
/** How many seconds it has to begin. */
const TO_BEGIN = 10

/** A conversation as an account's window lists it. */
export type Listed = {
  id: string
  cwd: string
  at: number
  isArchived: boolean
  /** Whether a scheduled task began it. */
  isRun: boolean
  /** How often Claude has answered there, in this window. */
  turns: number
  /** The conversation it was started from, which it stands below on that list; empty for none. */
  parent: string
  /** Whether its file and its folder are still there. */
  isThere: boolean
  /** Whether the person has told Claude to trust its folder. */
  isTrusted: boolean
}

/** What is to come, how many there is no room for, and how many are in a folder that is not trusted yet. */
type Missing = { sessions: string[]; left: number; untrusted: number }

/**
 * What scheduled tasks did by themselves, by id. The window it comes from does not list that among the conversations, but
 * one that it was brought to does. A task takes one turn. With more of them, somebody has gone on there.
 */
function runsIn(all: readonly Listed[]): Set<string> {
  const turnsOf = (run: string) => all.reduce((sum, { id, turns }) => sum + (id === run ? turns : 0), 0)

  return new Set(all.filter(({ id, isRun }) => isRun && turnsOf(id) <= 1).map(({ id }) => id))
}

/**
 * These in the order of the list they come from: the latest first, but each one right above those that were started from
 * it.
 */
function asListed(all: readonly Listed[]): Listed[] {
  const latestFirst = all.toSorted((a, b) => b.at - a.at)
  const placed = new Set<Listed>()

  function place(one: Listed): void {
    if (!placed.has(one)) {
      placed.add(one)
      latestFirst.filter(({ parent }) => parent === one.id).forEach(place)
    }
  }

  /** The one on top of them all. `way` are those already passed, should two ever stand below each other. */
  function topOf(one: Listed, way: readonly Listed[] = []): Listed {
    const above = latestFirst.find(({ id }) => id === one.parent)

    return above && !way.includes(above) ? topOf(above, [...way, one]) : one
  }

  latestFirst.forEach(one => place(topOf(one)))

  return [...placed]
}

/**
 * Which conversations other accounts list and this one does not, and how many of them are too many. Then the latest one
 * of each folder comes before the rest. One that was archived here is known here. The first on the list comes last, since
 * the one that is opened last ends on top.
 *
 * Claude takes the folder of a conversation that is opened by a link for trusted from then on, without asking. That is
 * for the person to say, so a conversation stays behind until they have.
 */
export function toBring(mine: readonly Listed[], others: readonly Listed[], most: number): Missing {
  const known = new Set([...mine.map(({ id }) => id), ...runsIn(others)])
  const missing: Listed[] = []

  for (const one of others.toSorted((a, b) => b.at - a.at)) {
    if (!known.has(one.id) && !one.isArchived && one.isThere) {
      known.add(one.id)
      missing.push(one)
    }
  }

  const trusted = missing.filter(({ isTrusted }) => isTrusted)
  const latest = new Set(new Map(trusted.toReversed().map(one => [one.cwd, one])).values())
  const inOrder = [...trusted.filter(one => latest.has(one)), ...trusted.filter(one => !latest.has(one))]
  const chosen = asListed(inOrder.slice(0, most)).toReversed()

  return {
    sessions: chosen.map(({ id }) => id),
    left: trusted.length - chosen.length,
    untrusted: missing.length - trusted.length,
  }
}

/** One that this plugin has loaded in, as it does in no folder that is not trusted. */
const PLAIN = { isArchived: false, isRun: false, turns: 0, parent: '', isThere: true, isTrusted: true }

/** What the plugin itself has seen in other accounts, for when Claude's own lists tell nothing. */
async function seenElsewhere($: EngineInterface, here: string | undefined): Promise<Listed[]> {
  const seen = await stillThere($, (await loadConversations($)).filter(({ account }) => account !== here))

  const isThere = await Promise.all(seen.map(({ cwd }) => $.fs.exists(cwd)))

  return seen.map(({ id, cwd, at }, i) => ({ ...PLAIN, id, cwd, at, isThere: isThere[i]! }))
}

/** What the script that reads Claude's lists has printed. */
function listsIn(told: string | null): { memory: number; lists: Listed[][] } {
  try {
    return JSON.parse(told ?? '') as { memory: number; lists: Listed[][] }
  } catch {
    return { memory: FEW, lists: [] }
  }
}

/** Where the usual window keeps its data. */
async function usualFolder($: EngineInterface): Promise<string> {
  return `${supportOf(await homeOf($))}/Claude`
}

/** What the windows of the accounts list, this one's first; no lists when they cannot be read. */
async function readLists($: EngineInterface, window: Window): Promise<{ memory: number; lists: Listed[][] }> {
  const { accounts } = await view($)
  const usual = await usualFolder($)
  const folders = [window.folder, ...accounts.map(({ folder }) => folder).filter(folder => folder !== window.folder)]
  const own = (await $.session.info()).transcriptPath.split('/').slice(0, -3).join('/')
  // Claude Code keeps this file beside its usual folder, but inside another one that it was given.
  const config = own === `${await homeOf($)}/.claude` ? `${own}.json` : `${own}/.claude.json`
  const script = ['/usr/bin/osascript', '-l', 'JavaScript', '-e', LISTS]

  return listsIn(await output($, [...script, `${own}/projects`, config, ...folders.map(folder => folder || usual)]))
}

/** What scheduled tasks did by themselves, by id, as far as Claude's lists tell. */
export async function scheduledRuns($: EngineInterface): Promise<Set<string>> {
  const { window } = await view($)
  const { lists } = window ? await readLists($, window) : { lists: [] }

  return runsIn(lists.flat())
}

/** The conversations that this window does not list yet. */
async function missingHere($: EngineInterface, window: Window): Promise<Missing> {
  const { me } = await view($)
  const { memory, lists } = await readLists($, window)
  const [mine = [], ...others] = lists
  // This one is here, whether or not Claude has written that down by now.
  const here = { ...PLAIN, id: await $.session.id(), cwd: '', at: 0 }
  const theirs = others.some(list => list.length > 0) ? others.flat() : await seenElsewhere($, me?.id)

  return toBring([...mine, here], theirs, Math.min(MOST, memory))
}

/** Has the helper show these in this window, and `last` in the end. False when it cannot start. */
async function start($: EngineInterface, window: Window, { sessions, left, untrusted }: Missing, last: string): Promise<boolean> {
  const files = [await fileOf($, 'arriving'), await fileOf($, 'bringing')]
  const claude = [window.app, String(window.pid), window.folder || (await usualFolder($))]
  const given = [...claude, last, ...files, SECONDS_EACH, String(left), String(untrusted), ...sessions]

  return (await output($, ['/bin/bash', '-c', START, 'mochila', BRING, ...given])) !== null
}

/** Brings every conversation here that this window does not list yet, and ends with `last`. Says why when none comes. */
async function bringAll($: EngineInterface, window: Window, last: string): Promise<string | null> {
  const { words } = await view($)

  // With a second window open, macOS would choose which one shows them.
  if ((await openWindows($)).length > 1) {
    return words.didNotComeHere.crowded
  }

  const missing = await missingHere($, window)
  const { sessions, left, untrusted } = missing

  if (sessions.length === 0) {
    return untrusted > 0 ? words.notTrusted(untrusted) : words.allHere
  }

  if (!(await start($, window, missing, last))) {
    return words.didNotComeHere.failed
  }

  await noteBringing($, { step: 1, total: sessions.length, left, untrusted, last })
  follow($, TO_BEGIN)

  return null
}

/** This conversation; empty while nothing has been said in it, since then no window can open it. */
async function thisOne($: EngineInterface): Promise<string> {
  return (await hasBegun($)) ? $.session.id() : ''
}

/** Brings them because the person asks for it, and ends with this conversation. */
export async function bringAllHere($: EngineInterface): Promise<void> {
  const { window, words } = await view($)
  const whyNot = window ? await bringAll($, window, await thisOne($)) : words.didNotComeHere.failed

  if (whyNot === null) {
    await show($, null)
  } else {
    $.ui.toast(whyNot)
  }
}

/** Leaves it at those that are here by now, and goes back to the conversation from before. */
export async function stopBringing($: EngineInterface): Promise<void> {
  const { window, bringing } = await view($)

  if (!window || !bringing) {
    return
  }

  if (await start($, window, { sessions: [], left: 0, untrusted: 0 }, bringing.last)) {
    await noteBringing($, null)
  } else {
    $.ui.toast((await wordsOf($)).didNotStop)
  }
}

/** How far the helper is; null when none is at it. */
async function stepNow($: EngineInterface): Promise<Bringing | null> {
  try {
    const { turn, at, step, total, left, untrusted, last } = JSON.parse(await $.fs.read(await fileOf($, 'bringing'))) as Bringing & { turn: string; at: number }
    const isNow = (await $.fs.read(await fileOf($, 'turn'))).trim() === turn && (await $.clock.now()) - at < LONGEST_STEP

    return isNow ? { step, total, left, untrusted, last } : null
  } catch {
    return null
  }
}

/** Shows each step, until there is none. `patience` is how many looks may find nothing before the first one. */
function follow($: EngineInterface, patience: number): void {
  let left = patience
  const timer = $.clock.every(SECOND, async () => {
    const step = await stepNow($)
    left = step ? 0 : left - 1

    if (step || left < 0) {
      await noteBringing($, step)
    }

    if (!step && left < 0) {
      timer.cancel()
    }
  })
}

/** Shows how far it is when conversations are being brought to this window. True when this one is only passing by. */
export async function followBringing($: EngineInterface): Promise<boolean> {
  const step = await stepNow($)

  if (step) {
    await noteBringing($, step)
    follow($, 0)
  }

  return step !== null && step.last !== (await $.session.id())
}

/** Where the way led that opened this window, for the first conversation in it that asks. */
async function takeMoved($: EngineInterface, window: Window): Promise<{ last: string } | null> {
  const file = await fileOf($, 'moved')
  const mine = `${file}.${await $.session.id()}`

  try {
    const { to, last } = JSON.parse(await $.fs.read(file)) as { to: string; last: string }

    if (to !== window.folder) {
      return null
    }

    // Of several that ask at once, one can rename it.
    await $.fs.rename(file, mine)
    await $.fs.remove(mine)

    return { last }
  } catch {
    return null
  }
}

/** After a change of accounts, brings along what this window does not list yet. */
export async function bringAlong($: EngineInterface, window: Window): Promise<void> {
  const moved = await takeMoved($, window)

  if (moved) {
    // An entry in the Dock cannot tell which one was on screen.
    await bringAll($, window, moved.last || (await thisOne($)))
  }
}
