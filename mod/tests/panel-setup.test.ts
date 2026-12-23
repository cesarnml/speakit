import { expect, mock, test } from 'claude-code/testing'

import { PANEL_PAGE_VERSION } from '../hooks/panel'
import { PAGE, SLUG, world } from './fixtures/panel-world'

// Setting up SpeakIt Panel: the ask when there's no voice but the Mac's, Set up, finding a panel
// made earlier (or on another Mac), forgetting a deleted one, and updating an old page.

const ASK = 'SayIt isn’t installed. Hear replies in a Claude voice in a SpeakIt Panel?'
const reply = (answer: string) => ({ answer, durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' as const })
const start = () => ({ cwd: '/', surface: 'desktop' as const, isInteractive: true })
const OWNER_ONLY = {
  tts: {},
  db: {
    rules: [
      { path: 'replies', read: 'owner', write: 'owner' },
      { path: 'commands', read: 'owner', write: 'owner' },
      { path: 'panel', read: 'owner', write: 'owner' },
      { path: 'reading', read: 'owner', write: 'owner' },
    ],
  },
}

test('no SayIt and no panel: the first reply asks once with Set up, Get SayIt, Not now', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { panel: false })
  w.artifacts.clear()
  await $.session.start(start())
  await $.turn.complete(reply('First.'))
  await clock.settle()
  expect(w.asks).toEqual([{ question: ASK, options: ['Set up', 'Get SayIt', 'Not now', 'Don’t ask again'] }])
  await $.turn.complete(reply('Second.'))
  await clock.settle()
  expect(w.asks).toHaveLength(1)
  expect(w.store.get('panel')).toBeUndefined() // nothing made without a yes
})

test('Set up publishes the page as SpeakIt Panel, declares tts and owner-only db, and stores it', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { panel: false })
  w.artifacts.clear()
  w.answer.text = 'Set up'
  await $.session.start(start())
  await $.turn.complete(reply('First.'))
  await clock.settle()
  const made = w.artifacts.get('made-1')
  expect(made).toMatchObject({ title: 'SpeakIt Panel', content: PAGE, capabilities: OWNER_ONLY })
  const publish = w.calls.find(c => c.tool === 'publish_version')
  expect(publish?.args).toMatchObject({ title: 'SpeakIt Panel', icon: 'speaker' })
  expect(w.store.get('panel')).toEqual({ slug: 'made-1', pageVersion: PANEL_PAGE_VERSION, url: 'https://claude.ai/artifact/made-1' })
  expect(w.said).toEqual(['Panel ready: press Start listening'])
  expect(w.calls.filter(c => c.server === 'ccd_view')).toEqual([{ server: 'ccd_view', tool: 'show_pane', args: { pane: 'artifact' } }])
  // The next reply goes to the panel.
  w.db.set('panel/presence', { version: 1, data: { armedAt: clock.now(), seenAt: clock.now(), state: 'listening' } })
  await $.turn.complete(reply('Second.'))
  await clock.settle()
  expect(w.replies()).toEqual([expect.objectContaining({ lines: ['Second.'] })])
})

test('a deleted panel is forgotten and the ask returns', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.artifacts.get(SLUG)!.deleted = true
  await $.session.start(start())
  await clock.settle()
  expect(w.store.get('panel')).toBeUndefined()
  await $.turn.complete(reply('First.'))
  await clock.settle()
  expect(w.asks.map(a => a.question)).toEqual([ASK])
  expect(w.said).toEqual([])
})

test('with two SpeakIt Panels the newest one owned is adopted', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { panel: false })
  w.artifacts.clear()
  w.artifacts.set('older', { title: 'SpeakIt Panel', version: 3, mine: true, updatedAt: '2026-12-01T00:00:00Z' })
  w.artifacts.set('newer', { title: 'SpeakIt Panel', version: 1, mine: true, updatedAt: '2026-12-10T00:00:00Z' })
  w.artifacts.set('theirs', { title: 'SpeakIt Panel', version: 1, mine: false, updatedAt: '2026-12-15T00:00:00Z' })
  w.artifacts.set('other', { title: 'SpeakIt Panel notes', version: 1, mine: true, updatedAt: '2026-12-16T00:00:00Z' })
  await $.session.start(start())
  await $.turn.complete(reply('First.'))
  await clock.settle()
  expect(w.asks).toEqual([]) // found, so nothing to ask
  expect(w.store.get('panel')).toMatchObject({ slug: 'newer', url: 'https://claude.ai/artifact/newer' })
  expect(w.calls.filter(c => c.tool === 'publish_version')).toEqual([expect.objectContaining({ args: expect.objectContaining({ slug: 'newer' }) })]) // brought up to date
})

test('a newer page version republishes over the stored panel', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { pageVersion: 0 })
  w.artifacts.get(SLUG)!.version = 7
  await $.session.start(start())
  await clock.settle()
  const publish = w.calls.filter(c => c.tool === 'publish_version')
  expect(publish.map(c => c.args)).toEqual([{ content: PAGE, slug: SLUG, base_version: 'v7' }])
  expect(w.store.get('panel')).toMatchObject({ slug: SLUG, pageVersion: PANEL_PAGE_VERSION })
  // Up to date: the next session publishes the same page again, only so its Artifacts pane lists it.
  await $.session.start(start())
  await clock.settle()
  expect(w.calls.filter(c => c.tool === 'publish_version').map(c => c.args)).toEqual([
    { content: PAGE, slug: SLUG, base_version: 'v7' },
    { content: PAGE, slug: SLUG, base_version: 'v9' }, // v8 was declaring its voice and storage
  ])
})

test('/speakit panel opens the panel beside the session, creating it when there is none', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { panel: false })
  w.artifacts.clear()
  await $.session.start(start())
  const made = await $.command.run({ command: 'speakit', args: 'panel' } as never)
  await clock.settle()
  expect(made.text).toContain('Artifacts pane beside your session')
  expect(made.text).toContain('Start listening')
  expect(made.text).not.toContain('https://') // a link would open it in the browser
  expect(w.store.get('panel')).toMatchObject({ slug: 'made-1' })
  const again = await $.command.run({ command: 'speakit', args: 'panel' } as never)
  expect(w.calls.filter(c => c.server === 'ccd_view')).toHaveLength(2)
  expect(w.calls.filter(c => c.tool === 'publish_version')).toHaveLength(1)
})

const speakit = async ($: { command: { run: (c: never) => Promise<{ text?: string }> } }, args = '') =>
  (await $.command.run({ command: 'speakit', args } as never)).text

test('/speakit shows the panel, then hides it, going by the app when the pane was closed by hand', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hi' }] }) as never)
  await $.session.start(start())
  await clock.settle()
  expect(await speakit($)).toBe('SpeakIt Panel shown.')
  expect(w.view.open).toBe(true)
  expect(await speakit($)).toBe('SpeakIt Panel hidden.')
  expect(w.view.open).toBe(false)
  await speakit($)
  w.view.open = false // closed by hand, not seen yet
  expect(await speakit($)).toBe('SpeakIt Panel shown.')
  expect(w.view.open).toBe(true)
})

test('/speakit show and hide go one way only, whatever is open', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hi' }] }) as never)
  await $.session.start(start())
  await clock.settle()
  expect(await speakit($, 'hide')).toBe('SpeakIt Panel is already hidden.')
  await speakit($, 'show')
  await speakit($, 'show')
  expect(w.view.open).toBe(true)
  await speakit($, 'hide')
  expect(w.view.open).toBe(false)
})

test('/speakit with no panel yet sets one up', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { panel: false })
  w.artifacts.clear()
  await $.session.start(start())
  await clock.settle()
  w.view.open = true // another artifact is open there
  expect(await speakit($, 'hide')).toBe('SpeakIt Panel is already hidden.')
  expect(await speakit($)).toContain('Artifacts pane beside your session')
  expect(w.calls.filter(c => c.tool === 'close_pane')).toEqual([])
  expect(w.store.get('panel')).toMatchObject({ slug: 'made-1' })
})

test('/speakit before the first message keeps the panel for when it is sent; again lets it go', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  on('session.messages', () => ({ value: [] }) as never)
  await $.session.start(start())
  await clock.settle()
  expect(await speakit($)).toContain('opens when you send your first message')
  expect(await speakit($)).toBe('SpeakIt Panel hidden.')
  expect(w.calls.filter(c => c.tool === 'show_pane')).toEqual([])
})

type Typeahead = { prompt: { autocomplete: (e: { text: string; cursor: number; token: string; start: number }) => Promise<{ suggestions: { text: string }[] }> } }

test('/speakit offers its options as they are typed, before what others offer', async ($, on) => {
  mock.clock(on)
  world(on)
  on('prompt.autocomplete', () => ({ suggestions: [{ text: 'other' }] }))
  const typed = async (text: string) =>
    (await ($ as unknown as Typeahead).prompt.autocomplete({ text, cursor: text.length, token: text.split(' ').at(-1)!, start: text.lastIndexOf(' ') + 1 })).suggestions.map(s => s.text)
  expect(await typed('/speakit qu')).toEqual(['quiet', 'other'])
  expect(await typed('hello qu')).toEqual(['other'])
})
