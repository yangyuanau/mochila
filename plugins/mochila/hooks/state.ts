import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Account, Bringing, Conversation, FileProblem, Language, Panel, Readings, Unsent, Window } from '../types'
import { loadAccounts, saveAccounts } from './accounts'
import type { AccountsFile } from './accounts'
import { fromElsewhere, isStale, lastListed, lastWritten, loadConversations, stillThere } from './conversations'
import { languageOf } from './language'
import { loadReadings } from './usage'
import { WORDS } from './words'
import type { Words } from './words'

/** Each time a reply ends there is one more to know; going back to an earlier message needs only the latest few. */
const MOST_KNOWN = 20

/*
 * What this session knows and shows. The engine wants these values read and written in the file that declares them,
 * so the rest of the plugin goes through the functions below.
 */
const window = atom({ plugin: 'mochila', key: 'window' } as const, null as Window | null)
const accounts = atom({ plugin: 'mochila', key: 'accounts' } as const, [])
const fileProblem = atom({ plugin: 'mochila', key: 'fileProblem' } as const, null as FileProblem | null)
const readings = atom({ plugin: 'mochila', key: 'readings' } as const, {})
const conversations = atom({ plugin: 'mochila', key: 'conversations' } as const, [])
const background = atom({ plugin: 'mochila', key: 'background' } as const, 0)
const newHere = atom({ plugin: 'mochila', key: 'isNewHere' } as const, false)
const hadLast = atom({ plugin: 'mochila', key: 'hadLast' } as const, [])
const unsent = atom({ plugin: 'mochila', key: 'unsent' } as const, null as Unsent | null)
const mayBeStale = atom({ plugin: 'mochila', key: 'mayBeStale' } as const, false)
const bringing = atom({ plugin: 'mochila', key: 'bringing' } as const, null as Bringing | null)
const panel = atom({ plugin: 'mochila', key: 'panel' } as const, null as Panel | null)
const language = atom({ plugin: 'mochila', key: 'language' } as const, 'en' as Language)
const now = atom({ plugin: 'mochila', key: 'now' } as const, 0)

export type View = {
  /** The Claude window this session is in; null outside Claude Desktop. */
  window: Window | null
  /** The account of that window; null when the person has not added it yet. */
  me: Account | null
  accounts: Account[]
  fileProblem: FileProblem | null
  readings: Readings
  /** The conversations that were last used in another account, and can be brought here. */
  elsewhere: Conversation[]
  unsent: Unsent | null
  bringing: Bringing | null
  panel: Panel | null
  words: Words
  now: number
}

/** Everything there is to show. A row drawn from it is drawn again whenever some of it changes. */
export async function view($: EngineInterface): Promise<View> {
  const here = await read($, window)
  const all = await read($, accounts)
  const me = all.find(({ folder }) => folder === here?.folder) ?? null
  const seen = await read($, conversations)

  return {
    window: here,
    me,
    accounts: all,
    fileProblem: await read($, fileProblem),
    readings: await read($, readings),
    elsewhere: me ? fromElsewhere(seen, me.id) : [],
    unsent: await read($, unsent),
    bringing: await read($, bringing),
    panel: await read($, panel),
    words: WORDS[await read($, language)],
    now: await read($, now),
  }
}

export async function enter($: EngineInterface, here: Window): Promise<void> {
  await refresh($)
  await show($, null)
  await update($, window, () => here)
}

/** Shows what the file with the accounts holds. As long as it cannot be read, the accounts that were read before stay. */
async function takeUp($: EngineInterface, file: AccountsFile): Promise<void> {
  await update($, accounts, known => (file.isBroken ? known : file.accounts))
  await update($, fileProblem, () => (file.isBroken ? 'broken' : file.unusable.length || null))
}

/** Takes up what the other conversations on this Mac, or the person, have written since. */
export async function refresh($: EngineInterface): Promise<void> {
  const file = await loadAccounts($)
  const latest = await loadReadings($)
  const seen = await stillThere($, await loadConversations($))
  const spoken = await languageOf($)
  const time = await $.clock.now()
  await takeUp($, file)
  await update($, readings, () => latest)
  await update($, conversations, () => seen)
  await update($, language, () => spoken)
  await update($, now, () => time)
}

/**
 * Changes the list of accounts, on screen and in the file that every window reads. A file that cannot be read is never
 * written over: then nothing changes, it is said above the prompt, and this is false.
 */
export async function changeAccounts($: EngineInterface, next: (all: Account[]) => Account[]): Promise<boolean> {
  const file = await loadAccounts($)
  const changed = file.isBroken ? file : { ...file, accounts: next(file.accounts) }

  if (!file.isBroken) {
    await saveAccounts($, changed.accounts, file.unusable)
  }

  await takeUp($, changed)

  return !file.isBroken
}

/** Speaks this language from now on, in every conversation. */
export async function turnLanguage($: EngineInterface, to: Language): Promise<void> {
  await $.store.set('language', to)
  await update($, language, () => to)
}

export async function changePanel($: EngineInterface, next: (shown: Panel | null) => Panel | null): Promise<void> {
  await update($, panel, next)
}

export async function show($: EngineInterface, next: Panel | null): Promise<void> {
  await update($, panel, () => next)
}

/** Whether the panel is about a move: then nothing else takes its place. */
export const isMove = (panel: Panel | null) => panel !== null && 'to' in panel

/** Opens another panel, unless there is one about a move by now. */
export async function turnTo($: EngineInterface, next: (shown: Panel | null) => Panel | null): Promise<void> {
  await changePanel($, shown => (isMove(shown) ? shown : next(shown)))
}

export async function countTasks($: EngineInterface): Promise<number> {
  return read($, background)
}

export async function noteTasks($: EngineInterface, count: number): Promise<void> {
  await update($, background, () => count)
}

/** Whether this conversation comes from another account and has not had a reply here yet. */
export async function isNewHere($: EngineInterface): Promise<boolean> {
  return read($, newHere)
}

export async function noteNewHere($: EngineInterface, isNew: boolean): Promise<void> {
  await update($, newHere, () => isNew)
}

async function noteLast($: EngineInterface, ids: readonly string[]): Promise<void> {
  await update($, hadLast, before => [...before.filter(id => !ids.includes(id)), ...ids].slice(-MOST_KNOWN))
}

/**
 * Remembers where the conversation ended when this window loaded it, which may be at an earlier message. Later, when
 * the plugin is loaded again, that can no longer be told.
 */
export async function noteLoaded($: EngineInterface): Promise<void> {
  if ((await read($, hadLast)).length === 0) {
    await noteLast($, await lastWritten($))
  }
}

/** Remembers the message this window has last by now. */
export async function noteReplied($: EngineInterface): Promise<void> {
  await noteLast($, await lastListed($))
}

/** Whether this conversation has gone on in another window, as far as that can be told. */
export async function isBehind($: EngineInterface): Promise<boolean> {
  return isStale($, await read($, hadLast))
}

export async function noteBringing($: EngineInterface, now: Bringing | null): Promise<void> {
  // Looked at every second, and drawn again only when it has moved on.
  await update($, bringing, before => (before && now && before.step === now.step && before.total === now.total ? before : now))
}

export async function noteUnsent($: EngineInterface, message: Unsent | null): Promise<void> {
  await update($, unsent, () => message)
}

/** Lets the next message through although this window is behind. */
export async function allowNext($: EngineInterface): Promise<void> {
  await update($, mayBeStale, () => true)
}

/** Whether this message was let through. That holds for one. */
export async function takeAllowance($: EngineInterface): Promise<boolean> {
  const isAllowed = await read($, mayBeStale)

  if (isAllowed) {
    await update($, mayBeStale, () => false)
  }

  return isAllowed
}
