import { expect, mock, test } from 'claude-code/testing'

import { world } from './fixtures/panel-world'

// With SayIt not installed and a SpeakIt Panel set up, replies go to the panel's database through
// the claude-artifacts server, played here by tests/fixtures/panel-world.ts.

const PAUSE = '\u23F8\uFE0E'

const reply = (answer: string) => ({ answer, durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' as const })
const start = () => ({ cwd: '/', surface: 'desktop' as const, isInteractive: true })
const band = () =>
  ({
    plugin: 'speakit',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, maxColumns: 100 },
  }) as never
const prompt = () => ({ text: 'next', origin: { kind: 'composer' }, wait: false }) as never
const isPlaying = async (ui: { find: (q: { key: string }) => Promise<unknown> }) => JSON.stringify(await ui.find({ key: 'play-pause' })).includes(PAUSE)
const STORY = 'The build passed. Every test is green.\n\nNext, the docs. They need one more pass before the release goes out.'

test('with no SayIt and a live panel, a finished reply is written as lines and the player plays', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.replies()).toEqual([
    expect.objectContaining({ lines: ['The build passed. Every test is green.', 'Next, the docs. They need one more pass before the release goes out.'] }),
  ])
  expect(await isPlaying(ui)).toBe(true)
  expect(w.notes).toEqual([])
  await ui.unmount()
})

test('with the panel not live, the reply waits with "Open SpeakIt Panel to hear it" and plays once the panel arms', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now() - 200_000) // last seen long ago
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.replies()).toHaveLength(1) // still written: arming the panel plays it
  expect(w.notes).toEqual([{ text: 'Open SpeakIt Panel to hear it', key: 'reply-waiting' }])
  expect(JSON.stringify(await ui.find({ key: 'reply-waiting' }))).toContain('Reply waiting')
  expect(await isPlaying(ui)).toBe(false)

  w.presence(clock.now(), { state: 'reading' })
  w.pickUp()
  await clock.advance(5_000)
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  expect(w.cancels).toEqual(['reply-waiting'])
  expect(await isPlaying(ui)).toBe(true)
  await ui.unmount()
})

test('a reply the panel never picks up is held as waiting after the check', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now()) // looks live: the panel was closed moments ago
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await isPlaying(ui)).toBe(true)
  await clock.advance(6_000)
  await clock.settle()
  expect(w.replies()).toHaveLength(1)
  expect(w.notes).toEqual([{ text: 'Open SpeakIt Panel to hear it', key: 'reply-waiting' }])
  expect(await isPlaying(ui)).toBe(false)
  // Opened again, the panel plays it by itself; the band follows.
  w.pickUp()
  await clock.advance(5_000)
  await clock.settle()
  expect(await isPlaying(ui)).toBe(true)
  await ui.unmount()
})

test('a new prompt while waiting deletes the waiting reply and stops watching', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start()) // no presence at all: never armed
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.replies()).toHaveLength(1)
  await $.prompt.submit(prompt())
  await clock.settle()
  expect(w.replies()).toEqual([])
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  const before = w.calls.length
  await clock.advance(60_000)
  await clock.settle()
  expect(w.calls.length).toBe(before)
  await ui.unmount()
})

test('the watch gives up after 10 minutes without reading again', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await clock.advance(5 * 60_000)
  await clock.settle()
  const midway = w.calls.length
  expect(midway).toBeGreaterThan(10) // read about every 5 s
  await clock.advance(6 * 60_000)
  await clock.settle()
  const after = w.calls.length
  await clock.advance(10 * 60_000)
  await clock.settle()
  expect(w.calls.length).toBe(after)
  expect(after - midway).toBeLessThanOrEqual(61)
})

test('nothing is read from the panel while idle', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  // One look as the session starts: is the panel still there (Task 6). Nothing more until a reply.
  expect(w.calls.map(c => c.tool)).toEqual(['get_artifact'])
  await $.turn.complete(reply('Short.'))
  await clock.settle()
  w.pickUp()
  await clock.advance(6_000) // the pickup check finds it spoken
  w.presence(clock.now(), { state: 'listening', reply: 'gone' }) // the panel finished it
  await clock.advance(10_000) // the estimate runs out; one look says it is over
  await clock.settle()
  expect(await isPlaying(ui)).toBe(false)
  const idle = w.calls.length
  await clock.advance(5 * 60_000)
  await clock.settle()
  expect(w.calls.length).toBe(idle)
  await ui.unmount()
})

test('the artifacts server failing shows a toast and the next reply picks the voice again', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const connects = w.state.connects
  w.state.failing = true
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.toasts).toEqual([expect.stringContaining('SpeakIt Panel')])
  w.state.failing = false
  await $.turn.complete(reply('Second reply.'))
  await clock.settle()
  expect(w.state.connects).toBeGreaterThan(connects)
  expect(w.replies()).toEqual([expect.objectContaining({ lines: ['Second reply.'] })])
  expect(w.toasts).toHaveLength(1)
})

test('stop, pause and speed reach the panel as commands', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await ui.press({ key: 'play-pause' })
  await clock.settle()
  expect(w.commands()).toEqual([expect.objectContaining({ op: 'pause' })])
  await ui.press({ key: 'play-pause' })
  await clock.settle()
  await ui.press({ key: 'speed' })
  await clock.advance(600)
  await clock.settle()
  await ui.press({ key: 'stop' })
  await clock.settle()
  expect(w.commands().map(c => [c.op, c.value])).toEqual([
    ['pause', undefined],
    ['resume', undefined],
    ['rate', 1.25],
    ['stop', undefined],
  ])
  expect(w.replies()).toHaveLength(1) // no re-speak: the panel changes speed itself
  await ui.unmount()
})

test('a busy voice reported by the panel shows one toast', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  const id = (w.replies()[0] as { id: string }).id
  w.pickUp()
  w.presence(clock.now(), { state: 'listening', reply: id, error: 'rate_limited' })
  await clock.advance(30_000)
  await clock.settle()
  expect(w.toasts).toEqual(["Claude's voice is busy; try again shortly"])
})

test('with the panel the band has no bar or time, and the skip buttons move by paragraph', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await isPlaying(ui)).toBe(true)
  expect(await ui.find({ key: 'bar' })).toBeUndefined()
  expect(await ui.find({ key: 'clock' })).toBeUndefined()
  expect(JSON.stringify(await ui.find({ key: 'back' }))).toContain('Previous paragraph')
  expect(JSON.stringify(await ui.find({ key: 'ahead' }))).toContain('Next paragraph')
  await ui.press({ key: 'ahead' })
  await clock.settle()
  await ui.press({ key: 'back' })
  await clock.settle()
  expect(w.commands().map(c => [c.op, c.value])).toEqual([
    ['skip', 1],
    ['skip', -1],
  ])
  await ui.unmount()
})

test('pause and speed show at once on the band, and stay while the command is on its way', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  const id = w.replies()[0]?.id
  w.pickUp()
  w.presence(clock.now(), { state: 'reading', reply: id })
  await clock.advance(6_000) // the pickup check: the panel took it
  let release = () => {}
  w.slow.commands = new Promise<void>(r => (release = r))
  void ui.press({ key: 'play-pause' })
  for (let i = 0; i < 3; i++) {
    await clock.advance(1_000) // the band looks at the reading every second meanwhile
    expect(await isPlaying(ui)).toBe(false)
  }
  release()
  w.presence(clock.now(), { state: 'paused', reply: id })
  await clock.settle()
  expect(await isPlaying(ui)).toBe(false)

  w.slow.commands = undefined
  await ui.press({ key: 'play-pause' })
  w.presence(clock.now(), { state: 'reading', reply: id })
  await clock.settle()
  w.slow.commands = new Promise<void>(r => (release = r))
  await ui.press({ key: 'speed' })
  for (let i = 0; i < 3; i++) {
    await clock.advance(1_000) // the speed settles, then its command is on its way
    expect(JSON.stringify(await ui.find({ key: 'speed' }))).toContain('1.25')
  }
  release()
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'speed' }))).toContain('1.25')
  expect(w.commands().map(c => [c.op, c.value])).toEqual([
    ['pause', undefined],
    ['resume', undefined],
    ['rate', 1.25],
  ])
  await ui.unmount()
})
