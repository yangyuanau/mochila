import type { EngineInterface } from 'claude-code'

import type { Conversation, Offer, Window } from '../types'
import { change } from './store'

const KEY = 'conversations'
const MOST_KEPT = 50
const MOST_LISTED = 8
/** A running conversation says so every minute. After this long without a word, it no longer counts as running. */
const RUNNING_FOR = 3 * 60_000
const TAIL_BYTES = 1024 * 1024
const MESSAGES_COMPARED = 50

/**
 * The other conversations that are running in the windows that are open. One whose window has closed since was stopped
 * with it. What cannot be told counts as running, since the person is asked before it stops.
 */
export function runningBeside(all: readonly Conversation[], me: string, now: number, open: readonly Window[]): Conversation[] {
  const isOpen = (window: number | null) => window === null || open.length === 0 || open.some(({ pid }) => pid === window)

  return all.filter(({ id, busyAt, window }) => id !== me && busyAt !== null && now - busyAt < RUNNING_FOR && isOpen(window))
}

/** The conversations last used in another account than this one, the latest first. */
export function fromElsewhere(all: readonly Conversation[], account: string): Conversation[] {
  return all.filter(conversation => conversation.account !== account).sort((a, b) => b.at - a.at)
}

/** What this plugin reads of a line in a conversation's file. */
export type Row = {
  type?: unknown
  uuid?: unknown
  timestamp?: unknown
  cwd?: unknown
  isSidechain?: unknown
  isCompactSummary?: unknown
  /** Written by Claude Code, and not shown to the person. */
  isMeta?: unknown
  isApiErrorMessage?: unknown
  /** Who wrote a user's message; older ones do not say. */
  origin?: { kind?: unknown }
  message?: { content?: unknown }
  customTitle?: unknown
}

export function rowIn(line: string): Row | null {
  try {
    return JSON.parse(line) as Row | null
  } catch {
    return null
  }
}

/** A message of the conversation itself, not of a subagent's on the side. */
export const isMessage = ({ type, isSidechain }: Row) => (type === 'user' || type === 'assistant') && !isSidechain

/** The rows at the end of a conversation's file, the last one first. */
function* rowsBack(tail: string): Generator<Row> {
  const lines = tail.split('\n')

  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const row = rowIn(lines[i]!)

    if (row) {
      yield row
    }
  }
}

/**
 * The id of the newest message, leaving out the side conversations of subagents and what Claude Code writes for itself,
 * which no window lists. A compaction puts its summary after that message, although it is no news: then the summary's id
 * comes first, and the message's after it.
 */
export function newestIn(tail: string): string[] {
  const ids: string[] = []

  for (const row of rowsBack(tail)) {
    if (isMessage(row) && !row.isMeta && typeof row.uuid === 'string') {
      ids.push(row.uuid)

      if (!row.isCompactSummary) {
        break
      }
    }
  }

  return ids
}

/** When something was last said, compactions aside; null when the rows do not tell. */
function saidAtIn(tail: string): number | null {
  for (const row of rowsBack(tail)) {
    if (isMessage(row) && !row.isCompactSummary && typeof row.timestamp === 'string') {
      return Date.parse(row.timestamp)
    }
  }

  return null
}

export function titleIn(tail: string): string | null {
  for (const { type, customTitle } of rowsBack(tail)) {
    if (type === 'custom-title' && typeof customTitle === 'string') {
      return customTitle
    }
  }

  return null
}

/** The end of a file, which may start in the middle of a line. */
async function tailOf($: EngineInterface, path: string): Promise<string> {
  const { size } = await $.fs.stat(path)

  return $.fs.read(path, { offset: Math.max(0, size - TAIL_BYTES), length: TAIL_BYTES })
}

/** Those whose file is still there: Claude deletes old conversations, and so may the person. */
export async function stillThere($: EngineInterface, all: readonly Conversation[]): Promise<Conversation[]> {
  const isThere = await Promise.all(all.map(({ path }) => $.fs.exists(path)))

  return all.filter((_, i) => isThere[i])
}

async function offerOf($: EngineInterface, { id, path, cwd, at }: Conversation): Promise<Offer | null> {
  try {
    const tail = await tailOf($, path)
    const folder = cwd.split('/').at(-1) || cwd

    return { id, title: titleIn(tail) ?? folder, folder, at: saidAtIn(tail) ?? at }
  } catch {
    return null
  }
}

/** What the list shows of the first few, the latest first. One that cannot be read is left out. */
export async function offersOf($: EngineInterface, all: readonly Conversation[]): Promise<Offer[]> {
  const offers = await Promise.all(all.slice(0, MOST_LISTED).map(conversation => offerOf($, conversation)))

  return offers.flatMap(offer => offer ?? []).sort((a, b) => b.at - a.at)
}

/** Whether anything has been said here yet. Until then there is nothing that another window could open. */
export async function hasBegun($: EngineInterface): Promise<boolean> {
  const messages = await $.session.messages({ last: 1 })

  return 'deny' in messages || messages.length > 0
}

/** What this conversation's file ends in; nothing when that cannot be told. */
export async function lastWritten($: EngineInterface): Promise<string[]> {
  try {
    const { transcriptPath } = await $.session.info()

    return newestIn(await tailOf($, transcriptPath))
  } catch {
    return []
  }
}

/** The latest messages this window lists, or fewer. */
export async function lastListed($: EngineInterface, most = 1): Promise<string[]> {
  const messages = await $.session.messages({ last: most })

  return 'deny' in messages ? [] : messages.flatMap(({ uuid }) => uuid ?? [])
}

/**
 * Whether this conversation has gone on in another window: its file ends in a message this window neither lists nor has
 * had before, as `hadLast` tells. When that cannot be told, it says no, so that nobody is locked out of their own
 * conversation.
 */
export async function isStale($: EngineInterface, hadLast: readonly string[] = []): Promise<boolean> {
  // The file first: what this window adds in between is then in the window's list as well.
  const newest = await lastWritten($)
  const held = newest.length > 0 ? await lastListed($, MESSAGES_COMPARED) : []

  return held.length > 0 && !newest.some(id => held.includes(id) || hadLast.includes(id))
}

function conversationsIn(value: unknown): Conversation[] {
  const rows: unknown[] = Array.isArray(value) ? value : []

  return rows.flatMap(row => {
    const { id, path, cwd, account, at, busyAt, window } = (row ?? {}) as Partial<Conversation>
    const numberIn = (field: unknown) => (typeof field === 'number' ? field : null)
    const isText = [id, path, cwd, account].every(field => typeof field === 'string')

    return isText && typeof at === 'number'
      ? [{ id, path, cwd, account, at, busyAt: numberIn(busyAt), window: numberIn(window) } as Conversation]
      : []
  })
}

export async function loadConversations($: EngineInterface): Promise<Conversation[]> {
  return conversationsIn(await $.store.get(KEY))
}

export async function noteConversation($: EngineInterface, seen: Conversation): Promise<void> {
  await change($, KEY, held =>
    [seen, ...conversationsIn(held).filter(({ id }) => id !== seen.id)].sort((a, b) => b.at - a.at).slice(0, MOST_KEPT),
  )
}
