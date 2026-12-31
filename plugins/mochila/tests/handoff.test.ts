import { expect, test } from 'claude-code/testing'

import { buildNote, noteFor } from '../hooks/handoff'
import { WORDS } from '../hooks/words'
import { fakeEngine } from './fakes'

const { zh, en } = WORDS

const line = (row: object) => JSON.stringify(row)
const said = (content: unknown, more = {}) => line({ type: 'user', cwd: '/work', origin: { kind: 'human' }, message: { role: 'user', content }, ...more })
const answered = (text: string, more = {}) => line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] }, ...more })
const used = (name: string, input: object, more = {}) =>
  line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name, input }] }, ...more })

const TRANSCRIPT = [
  said('把登录模块拆成独立的服务'),
  used('Edit', { file_path: '/work/src/auth/service.ts', old_string: 'a', new_string: 'b' }),
  line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'The file has been updated' }] } }),
  said([{ type: 'text', text: '<system-reminder>\nnot for people\n</system-reminder>' }, { type: 'text', text: '先别动数据库' }]),
  answered('还在看'),
  answered('接口已经抽出来了，下一步是迁移调用方。'),
  answered('子代理说的话', { isSidechain: true }),
  line({ type: 'custom-title', customTitle: '登录' }),
].join('\n')

test('the note carries the task, the latest words, the files and the last answer', async () => {
  const note = buildNote(TRANSCRIPT, '/me/.claude/projects/x/s.jsonl', zh)
  expect(note).toMatch(/最初的任务\n+把登录模块拆成独立的服务/)
  expect(note).toMatch(/先别动数据库/)
  expect(note).toMatch(/src\/auth\/service\.ts/)
  expect(note).toMatch(/接口已经抽出来了/)
  expect(note).toMatch(/\/me\/\.claude\/projects\/x\/s\.jsonl/)
  expect(note).toMatch(/在 \/work 里工作/)
  expect(note.includes('<system-reminder>')).toBe(false)
  expect(note).not.toMatch(/not for people|子代理说的话|还在看|has been updated|没能放进来/)
  expect(note.length <= 12_000).toBe(true)
})

test('an unreadable line does not stop the note', async () => {
  expect(buildNote(`{ oops\n5\nnull\n${TRANSCRIPT}`, '/p', zh)).toMatch(/最初的任务/)
})

test('what Claude Code writes in the name of the person is left out', async () => {
  const note = buildNote(
    [
      said('Caveat: a note', { isMeta: true }),
      said('<command-message>plan</command-message>\n<command-name>/plan</command-name>\n<command-args>做一个日历</command-args>'),
      said('<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args></command-args>'),
      said('<local-command-stdout>Compacted</local-command-stdout>'),
      said('<bash-input>ls</bash-input>'),
      said('a program is done', { origin: { kind: 'task-notification' } }),
      said('[Request interrupted by user]'),
      said('This session is being continued', { isCompactSummary: true }),
      said('加上农历'),
      answered('农历加好了。'),
      answered('API Error: 403', { isApiErrorMessage: true }),
    ].join('\n'),
    '/p',
    zh,
  )
  expect(note).toMatch(/最初的任务\n+\/plan 做一个日历\n/)
  expect(note).toMatch(/加上农历/)
  expect(note).toMatch(/农历加好了。/)
  // A summary is the quickest way into a long file.
  expect(note).toMatch(/isCompactSummary/)
  expect(note).not.toMatch(/Caveat|\/compact|Compacted|bash-input|a program is done|interrupted|being continued|API Error/)
  expect(buildNote(TRANSCRIPT, '/p', zh)).not.toMatch(/isCompactSummary/)
})

test('of a long conversation the note keeps the ends, and stays short enough to paste', async () => {
  const long = (start: string, end: string) => `${start}${'很长👍'.repeat(5_000)}${end}`
  const path = `/me/${'x'.repeat(1_000)}.jsonl`
  const transcript = [
    said(long('任务开头', '任务结尾')),
    said('a summary', { isCompactSummary: true }),
    ...Array.from({ length: 9 }, (_, i) => said(long(`第 ${i + 1} 条${'。'.repeat(i)}`, `${'。'.repeat(i)}完 ${i + 1}`))),
    ...Array.from({ length: 200 }, (_, i) => used('Write', { file_path: `/work/${'deep/'.repeat(20)}file-${i}.ts`, content: '' })),
    used('NotebookEdit', { notebook_path: '/work/last.ipynb', new_source: '' }),
    used('Write', { file_path: `/work/${'deep/'.repeat(20)}file-0.ts`, content: '' }),
    answered(long('回复开头', '回复结尾')),
  ].join('\n')
  const note = buildNote(transcript, path, zh)
  expect(note.length <= 12_000).toBe(true)
  expect(buildNote(transcript, path, en).length <= 12_000).toBe(true)
  expect(note).toMatch(/任务开头[^]*任务结尾[^]*第 4 条[^]*完 4[^]*第 9 条[^]*完 9[^]*回复开头[^]*回复结尾/)
  expect(note).not.toMatch(/第 3 条/)
  expect(note.includes(path)).toBe(true)
  // The files touched last, each once, and how many more there are.
  expect(note).toMatch(/file-199\.ts\n[^]*last\.ipynb\n[^]*file-0\.ts\n/)
  expect(note.match(/file-0\.ts/g)?.length).toBe(1)
  expect(note).toMatch(/还有 \d+ 个/)
  expect(note).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
})

test('a first message is not told twice, and without any there is no note', async () => {
  expect(buildNote([said('只有一句'), answered('好')].join('\n'), '/p', zh).match(/只有一句/g)?.length).toBe(1)
  expect(buildNote([answered('好'), said('meta', { isMeta: true })].join('\n'), '/p', zh)).toBe('')
})

test('a file that is too long to be read at once is read in pieces', async () => {
  const bulk = line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'z'.repeat(3_000_000) }] } })
  const { $ } = fakeEngine({ files: { '/c/s.jsonl': [said('开头的任务'), bulk, bulk, said('中间的话'), bulk, bulk, answered('最后的回复')].join('\n') } })
  const note = await noteFor($, '/c/s.jsonl')
  expect(note).toMatch(/开头的任务[^]*中间的话[^]*最后的回复/)
  expect(await noteFor($, '/c/none.jsonl')).toBe('')
})
