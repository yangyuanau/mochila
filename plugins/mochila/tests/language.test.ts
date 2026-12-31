import { expect, test } from 'claude-code/testing'

import { languageIn, wordsOf } from '../hooks/language'
import { WORDS } from '../hooks/words'
import { fakeEngine } from './fakes'

const CHINESE = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/
const listed = (...languages: string[]) => `(\n${languages.map(language => `    "${language}"`).join(',\n')}\n)\n`

/** Every text with its name. Those that depend on something are given a stand-in for it. */
function textsIn(words: object): [string, string][] {
  return Object.entries(words).flatMap(([name, value]): [string, string][] => {
    const text = typeof value === 'function' ? value('2', '2', '2') : value

    return typeof text === 'object' ? textsIn(text).map(([inner, found]) => [`${name}.${inner}`, found]) : [[name, text]]
  })
}

test('speaks the first language of this Mac that it knows', async () => {
  expect(languageIn(listed('en-AU', 'zh-Hans-AU'))).toBe('en')
  expect(languageIn(listed('zh-Hant-TW', 'en-TW'))).toBe('zh')
  expect(languageIn(listed('fr-FR', 'zh-Hans-FR', 'en-FR'))).toBe('zh')
  expect(languageIn(listed('fr-FR', 'zhuang-CN'))).toBe('en')
  // Plain names come without quotes.
  expect(languageIn('(\n    en,\n    "zh-Hans"\n)\n')).toBe('en')
  expect(languageIn('')).toBe('en')
})

test('what the person chose counts more than the Mac', async () => {
  const { $, stored } = fakeEngine()
  expect(await wordsOf($)).toBe(WORDS.zh)
  stored.language = 'en'
  expect(await wordsOf($)).toBe(WORDS.en)
  stored.language = 'nothing we know'
  expect(await wordsOf($)).toBe(WORDS.zh)
})

test('the Mac is asked no more than once', async () => {
  const { $, asked } = fakeEngine()
  await wordsOf($)
  await wordsOf($)
  expect(asked.length).toBeLessThan(2)
})

test('nothing is left in the other language', async () => {
  // A time of day is only digits in Chinese.
  const names = ['language', 'clock']
  expect(textsIn(WORDS.en).filter(([name, text]) => !names.includes(name) && CHINESE.test(text))).toEqual([])
  expect(textsIn(WORDS.zh).filter(([name, text]) => !names.includes(name) && !CHINESE.test(text))).toEqual([])
})

test('the dialogs of both languages have the same places to fill in', async () => {
  const placesIn = (dialogs: object) => textsIn(dialogs).map(([name, text]) => [name, ...(text.match(/\{\w+\}/g) ?? []).sort()])
  expect(placesIn(WORDS.en.dialogs)).toEqual(placesIn(WORDS.zh.dialogs))
})
