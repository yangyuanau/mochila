import type { EngineInterface } from 'claude-code'

import type { Language } from '../types'
import { output } from './mac'
import { WORDS } from './words'
import type { Words } from './words'

/** Of the person's languages, as macOS lists them, the first that there are words for. */
export function languageIn(listed: string): Language {
  return /\b(?:zh|en)(?![a-z])/i.exec(listed)?.[0].toLowerCase() === 'zh' ? 'zh' : 'en'
}

/** What macOS answered. Asked once, since it hardly ever changes. */
let ofMac: Promise<string | null> | null = null

/** The language the person chose here, else that of the Mac. */
export async function languageOf($: EngineInterface): Promise<Language> {
  const chosen = await $.store.get('language')

  if (chosen === 'zh' || chosen === 'en') {
    return chosen
  }

  ofMac ??= output($, ['/usr/bin/defaults', 'read', '-g', 'AppleLanguages'])

  return languageIn((await ofMac) ?? '')
}

export async function wordsOf($: EngineInterface): Promise<Words> {
  return WORDS[await languageOf($)]
}
