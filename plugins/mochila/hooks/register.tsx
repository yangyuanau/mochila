import type { ClassicHookInputs, EngineInterface, Register } from 'claude-code'

import { drawBand } from './band'
import { bringAlong, followBringing } from './bring'
import { watchCompactions } from './compact'
import { loadConversations, noteConversation } from './conversations'
import { renewOldEntries } from './entry'
import { wordsOf } from './language'
import { markArrived, thisWindow } from './mac'
import { renewStops, stopsNow } from './move'
import {
  enter,
  isBehind,
  isNewHere,
  noteLoaded,
  noteNewHere,
  noteReplied,
  noteTasks,
  refresh,
  show,
  takeAllowance,
  turnTo,
  view,
} from './state'
import { findUnsent, keepUnsent, noteSent } from './unsent'
import { saveReading, toReading } from './usage'

const MINUTE = 60_000
const HAS_WARNED = 'hasWarned'
/** Failures that have nothing to do with where a conversation comes from. */
const PASSING = ['rate_limit', 'overloaded', 'server_error']

/** Whether this conversation is replying, or waiting for the person's answer. */
let isRunning = false

/** Writes down which account this conversation is used in, and whether it is running. */
async function note($: EngineInterface): Promise<void> {
  const { window, me } = await view($)

  if (!window || !me) {
    return
  }

  const at = await $.clock.now()
  await noteConversation($, {
    id: await $.session.id(),
    path: (await $.session.info()).transcriptPath,
    cwd: await $.session.cwd(),
    account: me.id,
    at,
    busyAt: isRunning ? at : null,
    window: window.pid,
  })
}

/**
 * Notices when this conversation was last used in another account. The first time, says what that means, but not in one
 * that is only passing by.
 */
async function greet($: EngineInterface, isPassing: boolean): Promise<void> {
  const { me } = await view($)
  const id = await $.session.id()
  const before = (await loadConversations($)).find(conversation => conversation.id === id)

  if (!me || !before || before.account === me.id) {
    return
  }

  await noteNewHere($, true)

  if (!isPassing && (await $.store.get(HAS_WARNED)) !== true) {
    await $.store.set(HAS_WARNED, true)
    await show($, { kind: 'arrived' })
  }
}

/** Whether a reply failed because this account may not go on with the conversation, as far as that can be told. */
function isRefusal({ error, error_details = '', last_assistant_message = '' }: ClassicHookInputs['StopFailure']): boolean {
  const details = `${error_details} ${last_assistant_message}`.trim()

  return details ? /\b403\b/.test(details) : !PASSING.includes(error)
}

async function everyMinute($: EngineInterface): Promise<void> {
  await refresh($)
  await renewStops($)

  if (isRunning) {
    await note($)
  }
}

/** Nothing waits for this to be done, or is held up when it fails. */
function inBackground($: EngineInterface, work: Promise<void>): void {
  work.catch(error => $.ui.log(`${error}`, { to: 'debug' }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // In the terminal panel of the app, Claude Code runs beneath its window too, but may be signed in to another account.
    const window = e.surface === 'terminal' ? null : await thisWindow($)

    if (window) {
      // First of all, since the helper goes on as soon as it knows that this conversation is here.
      const isPassing = await followBringing($)
      await markArrived($, await $.session.id())
      await enter($, window)
      await noteLoaded($)
      await findUnsent($)
      await greet($, isPassing)

      if (!isPassing) {
        await note($)
      }

      $.clock.every(MINUTE, () => void everyMinute($))
      inBackground($, bringAlong($, window))
      inBackground($, renewOldEntries($, window.app))
    }

    return started
  })

  on('session.measure', async ($, e, next) => {
    const { me } = await view($)
    const reading = toReading(e.rateLimits, await $.clock.now())

    if (me && reading) {
      await saveReading($, me.id, reading)
      await refresh($)
    }

    return next(e)
  })

  on('session.state', async ($, e, next) => {
    isRunning = e.status !== 'idle'
    await note($)

    if (!isRunning) {
      await noteReplied($)
    }

    return next(e)
  })

  on('classic.Stop', async ($, e, next) => {
    await noteTasks($, e.background_tasks?.length ?? 0)
    await noteNewHere($, false)

    return next(e)
  })

  on('classic.StopFailure', async ($, e, next) => {
    if ((await isNewHere($)) && isRefusal(e)) {
      await turnTo($, () => ({ kind: 'refused' }))
    }

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // While a reply runs, the file is ahead of what this window lists, and in an unknown window nobody is held up.
    const isUnchecked = e.turnId !== undefined || (await view($)).me === null
    const isTyped = e.origin.kind === 'composer'

    if (isUnchecked || (await takeAllowance($)) || !(await isBehind($))) {
      if (isTyped) {
        await noteSent($, e.text)
      }

      return next(e)
    }

    await show($, { kind: 'stale', stops: await stopsNow($) })

    if (isTyped) {
      await keepUnsent($, e.text)
    }

    return { drop: (await wordsOf($)).notSent }
  })

  watchCompactions(on)
  drawBand(on)
}
