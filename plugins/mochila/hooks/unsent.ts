import type { EngineInterface } from 'claude-code'

import { wordsOf } from './language'
import { noteUnsent, view } from './state'

const KEY = 'unsent'
const KEPT_FOR = 24 * 3_600_000

/**
 * Puts a message that was held back into the prompt box again. Until it is sent it is written down as well: when the
 * person opens Claude again to see what is new, the prompt box goes with the window.
 */
export async function keepUnsent($: EngineInterface, text: string): Promise<void> {
  const { isFilled } = await $.prompt.fill({ text })
  await noteUnsent($, { text, isInBox: isFilled })
  await $.store.set(KEY, { session: await $.session.id(), text, at: await $.clock.now() })
}

/** Finds the message of this conversation that was held back before Claude was opened again. After a day it is deleted. */
export async function findUnsent($: EngineInterface): Promise<void> {
  const { session, text, at } = ((await $.store.get(KEY)) ?? {}) as Record<string, unknown>
  const isOld = typeof at === 'number' && (await $.clock.now()) - at > KEPT_FOR

  if (isOld) {
    await $.store.delete(KEY)
  } else if (typeof text === 'string' && session === (await $.session.id()) && !(await view($)).unsent) {
    await noteUnsent($, { text, isInBox: false })
  }
}

/** Puts it into the prompt box, after what is there by now. */
export async function putBack($: EngineInterface): Promise<void> {
  const { unsent } = await view($)

  if (!unsent) {
    return
  }

  const { isFilled } = await $.prompt.fill({ text: unsent.text, mode: 'append' })
  await noteUnsent($, { ...unsent, isInBox: isFilled })

  if (!isFilled) {
    $.ui.toast((await wordsOf($)).notPutBack)
  }
}

export async function dropUnsent($: EngineInterface): Promise<void> {
  await noteUnsent($, null)
  await $.store.delete(KEY)
}

/** Whatever is sent from the box that holds it takes its place, and it may have been typed once more. */
export async function noteSent($: EngineInterface, text: string): Promise<void> {
  const { unsent } = await view($)

  if (unsent && (unsent.isInBox || unsent.text === text)) {
    await dropUnsent($)
  }
}
