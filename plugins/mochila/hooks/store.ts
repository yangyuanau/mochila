import type { EngineInterface, JsonValue } from 'claude-code'

const TRIES = 5

/**
 * Changes a stored value that every open conversation writes to. When another one wrote first, `next` is asked again
 * with what it wrote, so neither change is lost.
 */
export async function change($: EngineInterface, key: string, next: (held: unknown) => JsonValue): Promise<void> {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const { value, version } = await $.store.get(key, { isVersioned: true })
    const { isSet } = await $.store.set(key, next(value), { ifVersion: version })

    if (isSet) {
      return
    }
  }
}
