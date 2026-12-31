import type { EngineInterface } from 'claude-code'

import type { Account, Stops } from '../types'
import { titleOf } from './accounts'
import { compact } from './compact'
import { hasBegun, loadConversations, runningBeside, stillThere } from './conversations'
import { giveEntries } from './entry'
import { wordsOf } from './language'
import { bringHere, openAlone, openWindows } from './mac'
import { changePanel, countTasks, isBehind, show, turnTo, view } from './state'
import { isUsedUp } from './usage'

/** From this length on, compacting first is worth offering. Shortly after one, a request still holds about 105,000. */
const LONG = 200_000
/** The helper waits a minute for Claude to quit. When this window is still here by then, the person is told. */
const LONGEST_GOODBYE = 70_000

/** From a press until Claude quits, or turns out not to. A second press in between would open a second window. */
let isMoving = false

/** What would stop if Claude quit now. */
export async function stopsNow($: EngineInterface): Promise<Stops> {
  const all = await loadConversations($)
  const running = runningBeside(all, await $.session.id(), await $.clock.now(), await openWindows($))

  return {
    running: running.map(({ id }) => id),
    background: await countTasks($),
    isInWorktree: (await $.session.cwd()).includes('/.claude/worktrees/'),
  }
}

/** Keeps that up to date while it stands below the row. */
export async function renewStops($: EngineInterface): Promise<void> {
  const { panel } = await view($)

  if (panel && 'stops' in panel) {
    const stops = await stopsNow($)
    await changePanel($, shown => (shown?.kind === panel.kind && 'stops' in shown ? { ...shown, stops } : shown))
  }
}

/** Shows every account, to choose one. */
export async function openAccounts($: EngineInterface): Promise<void> {
  const { me, readings } = await view($)
  const { tokens = 0 } = (await $.session.usage()).context
  const isLong = tokens >= LONG
  // Compacting takes some of this account's allowance.
  const canCompact = isLong && !(me && isUsedUp(readings[me.id], await $.clock.now()))
  const stops = await stopsNow($)
  await turnTo($, () => ({ kind: 'accounts', stops, tokens: isLong ? tokens : null, canCompact, compactFirst: false }))
}

export async function toggleCompactFirst($: EngineInterface): Promise<void> {
  await changePanel($, shown => (shown?.kind === 'accounts' ? { ...shown, compactFirst: !shown.compactFirst } : shown))
}

/** Whether nothing stops but what the person has read. If more does, that is shown instead, and takes another press. */
export async function isAgreed($: EngineInterface, agreed: Stops): Promise<boolean> {
  const stops = await stopsNow($)
  const isMore = stops.running.some(id => !agreed.running.includes(id)) || stops.background > agreed.background

  if (!isMore) {
    return true
  }

  const { panel } = await view($)

  if (panel && 'stops' in panel && panel.kind !== 'compacting') {
    await changePanel($, shown => (shown && 'stops' in shown ? { ...shown, stops } : shown))
  } else {
    await show($, null)
    await openAccounts($)
  }

  $.ui.toast((await wordsOf($)).hasMore)

  return false
}

/** Has Claude quit and open an account's window, unless more would stop than was agreed to. */
export async function moveTo($: EngineInterface, to: string, agreed: Stops, isCompactFirst = false): Promise<void> {
  if (isMoving) {
    return
  }

  isMoving = true
  let isLeaving = false

  try {
    isLeaving = await leave($, to, agreed, isCompactFirst)
  } catch (error) {
    $.ui.log(`a move failed: ${error}`, { to: 'debug' })
    await show($, { kind: 'stuck', to, stops: agreed })
  } finally {
    isMoving = isLeaving
  }
}

/** Changes to the account the person chose in the table, the way the table says. */
export async function switchTo($: EngineInterface, to: string): Promise<void> {
  const { panel } = await view($)

  if (panel?.kind === 'accounts') {
    await moveTo($, to, panel.stops, panel.compactFirst)
  }
}

/** Compacts this conversation before a move. False when the move does not go on by itself after that. */
async function compactBefore($: EngineInterface, to: string, agreed: Stops): Promise<boolean> {
  // A compaction here would leave out what is new elsewhere.
  if (await isBehind($)) {
    await show($, { kind: 'stale', stops: agreed })

    return false
  }

  await show($, { kind: 'compacting', to, stops: agreed })
  const problem = await compact($)

  if (problem !== null) {
    await show($, null)
    $.ui.toast((await wordsOf($)).didNotCompact(problem))

    return false
  }

  // That took minutes, in which another conversation may have begun to reply.
  return isAgreed($, agreed)
}

/** The conversation the other window shows: this one, or before anything is said here, the one used last in this account. */
async function toShow($: EngineInterface, me: Account | null): Promise<string | null> {
  const here = await $.session.id()

  if (await hasBegun($)) {
    return here
  }

  const mine = (await loadConversations($)).filter(({ id, account }) => id !== here && account === me?.id)
  const [latest] = (await stillThere($, mine)).sort((a, b) => b.at - a.at)

  return latest?.id ?? null
}

/** Has Claude quit and open that account's window. False when it stays here after all. */
async function leave($: EngineInterface, to: string, agreed: Stops, isCompactFirst: boolean): Promise<boolean> {
  const { window, me, accounts } = await view($)
  const account = accounts.find(({ id }) => id === to)

  if (!window || !account || !(await isAgreed($, agreed)) || (isCompactFirst && !(await compactBefore($, to, agreed)))) {
    return false
  }

  const words = await wordsOf($)
  await show($, { kind: 'leaving', to, stops: agreed })
  const isNew = account.folder !== '' && !(await $.fs.exists(account.folder))

  // An account that opens for the first time gets a Dock entry, and so does this one, for the way back.
  if (me && isNew && !(await giveEntries($, [account, me], window.app))) {
    $.ui.toast(words.entriesFailed)
  }

  const last = await toShow($, me)
  const isLeaving = await openAlone($, {
    app: window.app,
    folder: account.folder,
    title: titleOf(account, words),
    // It has yet to be signed in to, and until then its window can show no conversation.
    session: isNew ? null : last,
    moved: to === me?.id ? '' : JSON.stringify({ to: account.folder, last: last ?? '' }),
    words,
  })

  if (isLeaving) {
    $.clock.after(LONGEST_GOODBYE, () => void sayStuck($))
  } else {
    await sayStuck($)
  }

  return isLeaving
}

async function sayStuck($: EngineInterface): Promise<void> {
  isMoving = false
  await changePanel($, shown => (shown?.kind === 'leaving' ? { ...shown, kind: 'stuck' } : shown))
}

/** Opens this window again, which then shows what has been added to this conversation elsewhere. */
export async function reopenHere($: EngineInterface): Promise<void> {
  const { me, panel } = await view($)

  if (me && panel?.kind === 'stale') {
    await moveTo($, me.id, panel.stops)
  }
}

/** Shows a conversation that was last used in another account in this window. */
export async function bringOver($: EngineInterface, id: string): Promise<void> {
  const { window } = await view($)

  if (!window) {
    return
  }

  const outcome = await bringHere($, window, id)

  if (outcome === 'sent') {
    await show($, null)
  } else {
    $.ui.toast((await wordsOf($)).didNotComeHere[outcome])
  }
}
