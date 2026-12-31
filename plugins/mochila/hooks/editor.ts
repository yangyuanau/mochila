import type { EngineInterface } from 'claude-code'

import type { Account, Language, Stops } from '../types'
import { accountFor } from './accounts'
import { giveEntries, newAccount, removeEntry, renewEntry, takenFolders } from './entry'
import { homeOf } from './mac'
import { isAgreed, moveTo, openAccounts, stopsNow } from './move'
import { changeAccounts, changePanel, refresh, show, turnLanguage, turnTo, view } from './state'
import { forgetReading } from './usage'

/** What is being typed about an account, or about the one to add, which has no id yet: "". Kept when that is done. */
let draft: { id: string; name?: string; letter?: string } | null = null

export function type(id: string, typed: { name?: string; letter?: string }): void {
  draft = { ...(draft?.id === id ? draft : { id }), ...typed }
}

/** What has been typed there and not been kept yet. */
export function typed(id: string, what: 'name' | 'letter'): string | undefined {
  return draft?.id === id ? draft[what] : undefined
}

/** Changes what is said about an account, on its Dock entry too when it has one. */
export async function describe($: EngineInterface, id: string, change: Partial<Account>): Promise<void> {
  await changeAccounts($, all => all.map(account => (account.id === id ? { ...account, ...change } : account)))
  const { window } = await view($)

  if (window) {
    await renewEntry($, id, window.app)
  }
}

/** Keeps what has been typed about an account. */
export async function keepDraft($: EngineInterface): Promise<void> {
  if (draft?.id) {
    const { id, name, letter = '' } = draft
    const first = [...letter.trim()][0]?.toUpperCase()
    draft = null
    await describe($, id, { ...(name === undefined ? {} : { name: name.trim() }), ...(first ? { letter: first } : {}) })
  }
}

/** Opens the table of all accounts, or closes it when it is open. */
export async function toggleAccounts($: EngineInterface): Promise<void> {
  await keepDraft($)

  if ((await view($)).panel?.kind === 'accounts') {
    await turnTo($, () => null)
  } else {
    await openAccounts($)
  }
}

/** Opens what belongs to no account, or closes it when it is open. */
export async function toggleMore($: EngineInterface): Promise<void> {
  await keepDraft($)
  await turnTo($, shown => (shown?.kind === 'more' ? null : { kind: 'more' }))
}

export async function openEditor($: EngineInterface, id: string): Promise<void> {
  await keepDraft($)
  await turnTo($, () => ({ kind: 'edit', id, entry: null }))
}

/** Leaves the editor of an account for the table of all of them. */
export async function backToAccounts($: EngineInterface): Promise<void> {
  await keepDraft($)
  await openAccounts($)
}

export async function closePanel($: EngineInterface): Promise<void> {
  await keepDraft($)
  await turnTo($, () => null)
}

/** Asks for the name of another account. */
export async function startAdding($: EngineInterface): Promise<void> {
  await keepDraft($)
  draft = null
  const stops = await stopsNow($)
  await turnTo($, () => ({ kind: 'add', stops }))
}

/** A new account has no figures yet, not even those of an earlier one that had its letter. */
async function startWithoutFigures($: EngineInterface, id: string): Promise<void> {
  await forgetReading($, id)
  await refresh($)
}

/** Adds the account that was described and opens its window. The panel goes at once, so a second press adds nothing. */
export async function finishAdding($: EngineInterface): Promise<void> {
  const { panel } = await view($)

  if (panel?.kind !== 'add' || !(await isAgreed($, panel.stops))) {
    return
  }

  let agreed = null as Stops | null
  await changePanel($, shown => {
    agreed = shown?.kind === 'add' ? shown.stops : null

    return agreed ? null : shown
  })

  if (!agreed) {
    return
  }

  const name = (draft?.id === '' && draft.name?.trim()) || ''
  const home = await homeOf($)
  const taken = await takenFolders($)
  let added = ''
  draft = null
  const isAdded = await changeAccounts($, all => {
    const account = newAccount(all, name, home, taken)
    added = account.id

    return [...all, account]
  })

  if (isAdded) {
    await startWithoutFigures($, added)
    await moveTo($, added, agreed)
  }
}

/** Makes the account's Dock entry, and says below its editor what came of it. */
export async function makeEntry($: EngineInterface, id: string): Promise<void> {
  await keepDraft($)
  const { window, accounts } = await view($)
  const account = accounts.find(one => one.id === id)
  const isMade = window !== null && account !== undefined && (await giveEntries($, [account], window.app))
  await changePanel($, shown =>
    shown?.kind === 'edit' && shown.id === id ? { ...shown, entry: isMade ? 'made' : 'failed' } : shown,
  )
}

/** Speaks this language from now on, in the questions of the Dock entries too. */
export async function changeLanguage($: EngineInterface, to: Language): Promise<void> {
  await turnLanguage($, to)
  const { window, accounts } = await view($)

  for (const { id } of window ? accounts : []) {
    await renewEntry($, id, window!.app)
  }
}

export async function askToForget($: EngineInterface, id: string): Promise<void> {
  await keepDraft($)
  await turnTo($, () => ({ kind: 'forget', id }))
}

/** Takes an account off the list. Its data and its sign-in stay as they are. */
export async function forget($: EngineInterface, account: Account): Promise<void> {
  if (await changeAccounts($, all => all.filter(({ id }) => id !== account.id))) {
    await removeEntry($, account)
    await forgetReading($, account.id)
  }

  // Without an account of its own, this window has no table.
  if ((await view($)).me) {
    await openAccounts($)
  } else {
    await show($, null)
  }
}

/** Adds the account whose window is open in this data folder, and opens its editor. */
export async function addWindow($: EngineInterface, folder: string): Promise<void> {
  let known: Account | undefined
  let added = null as Account | null
  await changeAccounts($, all => {
    // Another conversation in this window may have added it within the last minute.
    known = all.find(account => account.folder === folder)
    added = known ?? accountFor(folder, all)

    return known ? all : [...all, added]
  })

  if (!added) {
    return
  }

  const { id } = added

  if (!known) {
    await startWithoutFigures($, id)
  }

  await openEditor($, id)
}
