import type { EngineInterface, On } from 'claude-code'

import { wordsOf } from './language'

/** How each compaction of this conversation ended: null for done, else why not. */
const endings: (string | null)[] = []

function reasonIn(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/^.*Error during compaction: /, '')
}

export function watchCompactions(on: On): void {
  on('session.compact', async (_, e, next) => {
    // Not a subagent's own, nor one that is only prepared in advance.
    if (e.agentId !== undefined || e.trigger === 'precompute') {
      return next(e)
    }

    try {
      const result = await next(e)
      endings.push(result.skip ?? null)

      return result
    } catch (error) {
      endings.push(reasonIn(error))
      throw error
    }
  })
}

/**
 * Compacts this conversation the way a typed /compact does, since an app such as Claude Desktop refuses
 * `$.session.compact`. Null once it is done, else why not.
 */
export async function compact($: EngineInterface): Promise<string | null> {
  endings.length = 0

  try {
    const { text } = await $.command.run({ command: 'compact' })
    const ending = endings.at(-1)

    return ending === undefined ? (text ?? (await wordsOf($)).didNotStart) : ending
  } catch (error) {
    return reasonIn(error)
  }
}
