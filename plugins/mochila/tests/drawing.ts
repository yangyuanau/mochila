import type { RenderElement } from 'claude-code'

/** An element as the test kit hands it out: plain data. */
export type Drawn = {
  type: string
  props?: Record<string, unknown>
  hover?: Record<string, unknown>
  children?: (Drawn | string)[]
}

const isHidden = ({ props }: Drawn) => props?.display === 'none'

/** Every element of a drawing, from the outside in. With `isSeen`, only what shows without a pointer on it. */
export function* elementsIn(node: RenderElement | Drawn | string, isSeen = false): Generator<Drawn> {
  if (typeof node === 'string' || (isSeen && isHidden(node as Drawn))) {
    return
  }

  yield node as Drawn

  for (const child of (node as Drawn).children ?? []) {
    yield* elementsIn(child, isSeen)
  }
}

const saidIn = (node: Drawn | string): string => (typeof node === 'string' ? node : (node.children ?? []).map(saidIn).join(''))

/** What the person reads there without pointing at anything, one entry for each Text and each Button. */
export function textsIn(node: RenderElement | Drawn): string[] {
  const { type, props, children = [] } = node as Drawn

  if (isHidden(node as Drawn)) {
    return []
  }

  if (type === 'Text') {
    return [saidIn(node as Drawn)]
  }

  if (type === 'Button' && !children.some(child => typeof child !== 'string')) {
    return [saidIn(node as Drawn) || String(props?.label)]
  }

  return children.flatMap(child => (typeof child === 'string' ? child : textsIn(child)))
}

/** The element with this key. A test that asks for one that is not there fails. */
export function keyed(node: RenderElement | Drawn, key: string): Drawn {
  const found = [...elementsIn(node)].find(({ props }) => props?.key === key)

  if (!found) {
    throw new Error(`nothing is drawn with the key ${key}`)
  }

  return found
}
