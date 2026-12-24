import { expect, mock, test } from 'claude-code/testing'

import { SLUG, world } from './fixtures/panel-world'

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
// The calls that reach the panel: the app's own panes (the pane watcher's local looks) aside.
const panelCalls = <C extends { server?: string }>(w: { calls: C[] }) => w.calls.filter(c => c.server !== 'ccd_view')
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

test('with the panel not live, the reply waits with "Click anywhere in SpeakIt Panel to hear it" and plays once the panel arms', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now() - 200_000) // last seen long ago
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.replies()).toHaveLength(1) // still written: arming the panel plays it
  expect(w.notes).toEqual([{ text: 'Click anywhere in SpeakIt Panel to hear it', key: 'reply-waiting' }])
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
  expect(w.notes).toEqual([{ text: 'Click anywhere in SpeakIt Panel to hear it', key: 'reply-waiting' }])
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
  const before = panelCalls(w).length // the pane watcher's local looks at the app's panes aside
  await clock.advance(60_000)
  await clock.settle()
  expect(panelCalls(w).length).toBe(before)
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
  const midway = panelCalls(w).length
  expect(midway).toBeGreaterThan(10) // read about every 5 s
  await clock.advance(6 * 60_000)
  await clock.settle()
  const after = panelCalls(w).length
  await clock.advance(10 * 60_000)
  await clock.settle()
  expect(panelCalls(w).length).toBe(after)
  expect(after - midway).toBeLessThanOrEqual(63) // and, giving up, one read and one delete
})

test('nothing is read from the panel while idle', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  // As the session starts: is the panel still there (Task 6), and is it listening. It is, so its
  // page is not published again (that would reload it and undo its click). Nothing more until a reply.
  expect(panelCalls(w).map(c => c.tool)).toEqual(['get_artifact', 'db_get'])
  await $.turn.complete(reply('Short.'))
  await clock.settle()
  w.pickUp()
  await clock.advance(6_000) // the pickup check finds it spoken
  w.presence(clock.now(), { state: 'listening', reply: 'gone' }) // the panel finished it
  await clock.advance(10_000) // the estimate runs out; one look says it is over
  await clock.settle()
  expect(await isPlaying(ui)).toBe(false)
  const idle = panelCalls(w).length
  await clock.advance(5 * 60_000)
  await clock.settle()
  expect(panelCalls(w).length).toBe(idle)
  await ui.unmount()
})

test('the artifacts server failing says so on the band and the next reply picks the voice again', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const connects = w.state.connects
  w.state.failing = true
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.said).toEqual([expect.stringContaining('SpeakIt Panel')])
  w.state.failing = false
  await $.turn.complete(reply('Second reply.'))
  await clock.settle()
  expect(w.state.connects).toBeGreaterThan(connects)
  expect(w.replies()).toEqual([expect.objectContaining({ lines: ['Second reply.'] })])
  expect(w.said).toHaveLength(1)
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
  // No re-speak: the panel changes speed itself. One reply written, ever.
  const writes = w.calls.flatMap(c => (c.tool === 'db_write' ? ((c.args as { ops?: { op: string; path: string }[] }).ops ?? []) : []))
  expect(writes.filter(op => op.op === 'set' && op.path.startsWith('replies/'))).toHaveLength(1)
  await ui.unmount()
})

test('the mic turned on before the panel picked the reply up pauses it once it has', async ($, on) => {
  let say = (_: string) => {}
  on('process.spawn', async function* (_, e, next) {
    if (e.argv[1] !== 'mic') return yield* next(e)
    yield { stream: 'stdout' as const, text: 'ready off\n' }
    const line = await new Promise<string>(r => (say = r))
    yield { stream: 'stdout' as const, text: `${line}\n` }
    return { value: { code: 0, signal: null } }
  })
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  say('on com.apple.dictation')
  await clock.settle()
  w.pickUp()
  await clock.advance(7_000)
  await clock.settle()
  expect(w.commands().map(c => c.op)).toEqual(['pause'])
  expect(await isPlaying(ui)).toBe(false)
  await ui.unmount()
})

test('a busy voice reported by the panel says so once on the band', async ($, on) => {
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
  expect(w.said).toEqual(['Claude’s voice is busy: try again soon'])
})

test('with the panel the band shows the bar and time, and the skip buttons move by paragraph', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await isPlaying(ui)).toBe(true)
  expect(await ui.find({ key: 'bar' })).toBeDefined()
  expect(await ui.find({ key: 'clock' })).toBeDefined()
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

test('a click on the bar goes to the paragraph at that point', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  const post = (seek: number) => (ui as unknown as { post: (d: unknown, o: { in: string }) => Promise<unknown> }).post({ seek }, { in: 'scrub' })
  await post(0.9) // in the second paragraph
  await clock.settle()
  await post(0.05) // in the first
  await clock.settle()
  expect(w.commands().map(c => [c.op, c.value])).toEqual([
    ['goto', 1],
    ['goto', 0],
  ])
  await ui.unmount()
})

test('in a later session, the panel is published here as the session starts, so ▤ shows it at once', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on) // a panel made in an earlier session, its page current: nothing published here yet
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  const published = () => w.calls.filter(c => c.tool === 'publish_version')
  expect(published()).toHaveLength(1) // at session start, the same page
  expect(published()[0]?.args).toMatchObject({ slug: SLUG, base_version: 'v1' })
  expect(w.calls.filter(c => c.tool === 'declare_capabilities')).toHaveLength(1) // its voice and storage kept
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  expect(w.view.open).toBe(true)
  expect(w.said).not.toContain('Open SpeakIt Panel from Artifacts')
  expect(w.calls.filter(c => c.tool === 'show_pane')).toHaveLength(1) // shown on the first try
  expect(published()).toHaveLength(1)
  await ui.press({ key: 'open-panel' }) // closes
  await clock.settle()
  await ui.press({ key: 'open-panel' }) // opens again, with no second publish
  await clock.settle()
  expect(w.view.open).toBe(true)
  expect(published()).toHaveLength(1)
  await ui.unmount()
})

test('the band opens the panel, and sets one up when there is none', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on, { panel: false })
  w.artifacts.clear()
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'open-panel' }))).toContain('Set up SpeakIt Panel')
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  expect(w.store.get('panel')).toMatchObject({ slug: 'made-1' })
  const shows = () => w.calls.filter(c => c.tool === 'show_pane')
  expect(shows()).toEqual([{ server: 'ccd_view', tool: 'show_pane', args: { pane: 'artifact' } }]) // made, then shown
  expect(JSON.stringify(await ui.find({ key: 'open-panel' }))).toContain('Close SpeakIt Panel')
  await ui.press({ key: 'open-panel' }) // open: a click closes it
  await clock.settle()
  expect(w.view.open).toBe(false)
  await ui.press({ key: 'open-panel' }) // and opens it again
  await clock.settle()
  expect(shows()).toHaveLength(2)
  expect(w.calls.filter(c => c.tool === 'publish_version')).toHaveLength(1) // not made twice
  expect(JSON.stringify(await ui.find({ key: 'open-panel-icon' }))).not.toContain('href') // never a link to the browser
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

test('a panel whose voice stopped mid-reply (you left its session) shows paused on the band within 10 s, and ▶ resumes it', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  const long = Array.from({ length: 6 }, (_, i) => `Paragraph ${i + 1} goes on for a while, so the estimate runs well past a minute. It keeps the band counting on its own clock.`).join('\n\n')
  await $.turn.complete(reply(long))
  await clock.settle()
  const id = w.replies()[0]?.id
  w.pickUp()
  w.presence(clock.now(), { state: 'reading', reply: id })
  await clock.advance(6_000) // the pickup check: the panel took it
  expect(await isPlaying(ui)).toBe(true)

  w.presence(clock.now(), { state: 'paused', reply: id, paragraph: 1, paragraphs: 6 }) // the app stopped its voice
  await clock.advance(11_000) // long before the estimate runs out
  expect(await isPlaying(ui)).toBe(false)

  await ui.press({ key: 'play-pause' })
  await clock.settle()
  expect(w.commands().map(c => c.op)).toEqual(['resume'])
  await ui.unmount()
})

// ── Around the hand-off: a reply stopped or overtaken as it goes to the panel ──────────────────

test('■ in the first seconds takes the reply back and stops the voice', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await ui.press({ key: 'stop' }) // before the panel has started speaking it
  await clock.settle()
  expect(w.replies()).toEqual([]) // a panel opened later won't read it
  expect(w.commands().map(c => c.op)).toEqual(['stop']) // and one starting it now stops
  await ui.unmount()
})

test('a prompt just after the panel took a waiting reply stops its voice', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start()) // not listening: the reply waits
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(w.notes).toHaveLength(1)
  w.pickUp() // opened: the panel speaks it, before the watch's next look
  await $.prompt.submit(prompt())
  await clock.settle()
  expect(w.commands().map(c => c.op)).toEqual(['stop'])
})

test('a prompt while the reply is being written leaves nothing waiting', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start()) // not listening
  const ui = await $.ui.mount(band())
  let release = () => {}
  w.slow.replies = new Promise<void>(r => (release = r))
  void $.turn.complete(reply(STORY))
  await clock.advance(200)
  await $.prompt.submit(prompt())
  release()
  await clock.settle()
  expect(w.replies()).toEqual([])
  expect(w.notes).toEqual([])
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  await ui.unmount()
})

test('a prompt during the pickup check leaves nothing waiting', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  w.presence(clock.now() - 200_000) // closed a moment ago: it never takes the reply
  let release = () => {}
  w.slow.presence = new Promise<void>(r => (release = r))
  await clock.advance(6_000) // the check finds it there and asks the panel whether its voice is busy
  await $.prompt.submit(prompt())
  release()
  await clock.settle()
  await clock.advance(5_000) // the watch's next look finds it taken back
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  expect(w.notes.length).toBe(w.cancels.filter(k => k === 'reply-waiting').length)
  expect(w.replies()).toEqual([])
  await ui.unmount()
})

test('when the watch gives up, the band stops saying a reply waits, and ▶ sends it again', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeDefined()
  await clock.advance(11 * 60_000)
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  expect(w.cancels).toContain('reply-waiting')
  expect(w.replies()).toEqual([]) // the panel would throw an answer this old away anyway
  w.presence(clock.now())
  await ui.press({ key: 'play-pause' })
  await clock.settle()
  expect(w.replies()).toHaveLength(1)
  await ui.unmount()
})

test('the panel is handed the reply as written to show, beside the respelled lines it speaks', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  await $.turn.complete(reply('Yesterday I read the **docs**.\n\nThen I fixed `toLines`.'))
  await clock.settle()
  const [r] = w.replies()
  expect((r?.lines as string[] | undefined)?.[0]).toContain('red') // the voice gets the sound
  expect(r).toMatchObject({ shown: ['Yesterday I read the docs.', 'Then I fixed toLines.'] }) // the eye gets the word
})

test('▶ on a waiting reply opens the panel beside the session and says what to press', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now() - 200_000)
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await ui.press({ key: 'play-pause' })
  await clock.settle()
  // Shown on the first try: the panel was published into this session as it started.
  expect(w.calls.filter(c => c.tool === 'show_pane')).toHaveLength(1)
  expect(w.view.open).toBe(true)
  expect(w.said.at(-1)).toBe('Click anywhere in the panel to hear it')
  expect(w.replies()).toHaveLength(1) // not sent twice
  await ui.unmount()
})

test('the band’s panel button is a toggle: teal while the pane is open, and a click closes it', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  const icon = async () => JSON.stringify(await ui.find({ key: 'open-panel-icon' }))
  expect(await icon()).not.toContain('#13A08F')
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  expect(w.view.open).toBe(true)
  expect(await icon()).toContain('#13A08F') // open: teal
  expect(JSON.stringify(await ui.find({ key: 'open-panel' }))).toContain('Close SpeakIt Panel')
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  expect(w.view.open).toBe(false)
  expect(await icon()).not.toContain('#13A08F')
  await ui.unmount()
})

test('a pane closed outside SpeakIt is noticed at the next reply', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  w.view.open = false // closed with the pane's own ×
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'open-panel-icon' }))).not.toContain('#13A08F')
  await ui.unmount()
})

test('with the panel as the voice, the band names Claude', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'voice-name' }))).toContain('Claude')
  await ui.unmount()
})

test('a lasting message shows again from under a newer one-off once that is dismissed', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now() - 200_000)
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply(STORY)) // waits for the panel: its message lasts
  await clock.settle()
  const note = async () => JSON.stringify((await ui.find({ key: 'band-note' })) ?? null)
  expect(await note()).toContain('Click anywhere in the panel')
  await ui.press({ key: 'report' }) // a one-off on top
  await clock.settle()
  expect(await note()).not.toContain('Click anywhere in the panel')
  await ui.press({ key: 'band-note-dismiss' })
  await clock.settle()
  expect(await note()).toContain('Click anywhere in the panel')
  await ui.unmount()
})

test('▤ pressed before the first send waits, and the panel opens as the prompt goes out', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  on('session.messages', () => ({ value: [] }) as never) // the empty New session screen
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  expect(w.calls.filter(c => c.tool === 'show_pane')).toHaveLength(0) // the app would answer ok and show nothing
  expect(w.said).toContain('SpeakIt Panel opens when you send your first message')
  expect(JSON.stringify(await ui.find({ key: 'open-panel' }))).toContain('Open SpeakIt Panel') // not teal
  await $.prompt.submit(prompt())
  await clock.settle()
  expect(w.view.open).toBe(false) // a moment for the app to swap in the session's view
  await clock.advance(600)
  await clock.settle()
  expect(w.view.open).toBe(true)
  expect(JSON.stringify(await ui.find({ key: 'open-panel' }))).toContain('Close SpeakIt Panel')
  await ui.unmount()
})

test('▤ pressed twice before the first send lets the open go', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  on('session.messages', () => ({ value: [] }) as never)
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  await ui.press({ key: 'open-panel' })
  await ui.press({ key: 'open-panel' })
  await $.prompt.submit(prompt())
  await clock.advance(3_000)
  await clock.settle()
  expect(w.calls.filter(c => c.tool === 'show_pane')).toHaveLength(0)
  expect(w.view.open).toBe(false)
  await ui.unmount()
})

test('a startup publish the app refuses is tried again, so ▤ opens at once later', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.state.publishFails = 1
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await clock.settle()
  expect(w.calls.filter(c => c.tool === 'declare_capabilities')).toHaveLength(0) // refused once
  await clock.advance(3_000)
  await clock.settle()
  expect(w.calls.filter(c => c.tool === 'declare_capabilities')).toHaveLength(1) // the retry got through
  await ui.press({ key: 'open-panel' })
  await clock.settle()
  expect(w.view.open).toBe(true)
  expect(w.calls.filter(c => c.tool === 'show_pane')).toHaveLength(1) // shown on the first try
  await ui.unmount()
})

test('a reply that lands before the session start finishes (a reload) still goes to the panel', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  w.presence(clock.now())
  await $.turn.complete(reply(STORY)) // the mod just reloaded: no session start has looked for a voice yet
  await clock.settle()
  expect(w.replies()).toHaveLength(1)
})

test('the waiting note is a button that shows the panel beside the session', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start())
  const ui = await $.ui.mount(band())
  await $.turn.complete(reply('Short.'))
  await clock.settle()
  expect(w.view.open).toBe(false)
  await ui.press({ key: 'band-note' })
  await clock.settle()
  expect(w.view.open).toBe(true)
  await ui.unmount()
})

test('/speakit quiet while the reply is being written leaves nothing waiting', async ($, on) => {
  const clock = mock.clock(on)
  const w = world(on)
  await $.session.start(start()) // not listening
  let release = () => {}
  w.slow.replies = new Promise<void>(r => (release = r))
  void $.turn.complete(reply(STORY))
  await clock.advance(200)
  await $.command.run({ command: 'speakit', args: 'quiet' } as never)
  release()
  await clock.settle()
  expect(w.replies()).toEqual([])
  expect(w.notes).toEqual([])
})
