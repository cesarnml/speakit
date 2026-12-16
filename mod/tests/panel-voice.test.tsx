import { expect, mock, test } from 'claude-code/testing'

import { SAYIT_CLI } from '../hooks/sayit'

// With SayIt not installed and a SpeakIt Panel set up, replies go to the panel's database through
// the claude-artifacts server. This fake plays that server: an in-memory database, and a panel
// whose presence the test sets and which "starts speaking" a reply (deletes it) when told to.

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1]
type Doc = { version: number; data: Record<string, unknown> }

const HELPER = '/helper/speakit-helper'
const SLUG = 'panel-slug'
const PAUSE = '⏸︎'

const out = (exitCode: number, stdout = '') => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})
const text = (...blocks: string[]) => ({ value: { content: blocks.map(t => ({ type: 'text', text: t })), isError: false } as never })
const tagged = (lines: unknown[]) => `<untrusted-document-abc>\n${lines.map(l => JSON.stringify(l)).join('\n')}\n</untrusted-document-abc>`

function world(on: TestOn, options: { panel?: boolean } = {}) {
  const db = new Map<string, Doc>()
  const calls: { tool: string; args: Record<string, unknown> }[] = []
  const toasts: string[] = []
  const notes: { text: string; key?: string }[] = []
  const cancels: string[] = []
  const store = new Map<string, unknown>()
  if (options.panel !== false) store.set('panel', { slug: SLUG, pageVersion: 1, url: 'https://claude.ai/artifact/PANEL' })
  const state = { failing: false, connects: 0 }

  on('fs.exists', (_, e) => ({ value: e.path.endsWith(HELPER) }))
  on('process.run', (_, e) => {
    if (e.argv[0]?.endsWith(HELPER) && e.argv[1] === 'busy') return out(0, JSON.stringify({ mic: false, output: false }))
    if (e.argv[0] === SAYIT_CLI) return out(127)
    return out(127) // no Mac voice is used while the panel is the voice
  })
  on('store.get', (_, e) => (e.isVersioned ? { value: store.get(e.key), version: 0 } : { value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => {
    store.delete(e.key)
    return { value: e.ifVersion !== undefined ? { isDeleted: true, version: 1 } : undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    notes.push({ text: e.text, key: e.key })
    return { value: { isSent: true, channel: 'test' } } as never
  })
  on('ui.cancelNotify', (_, e) => {
    cancels.push(e.key)
    return { value: { isSent: true } }
  })
  on('mcp.connect', () => {
    state.connects++
    return { value: { isConnected: true, server: 'claude-artifacts' } as never }
  })
  on('mcp.call', (_, e) => {
    calls.push({ tool: e.tool, args: e.args })
    if (state.failing) throw new Error('claude-artifacts is not connected')
    const a = e.args as { slug?: string; path?: string; collection?: string; ops?: { op: string; path: string; data?: Record<string, unknown>; ifVersion?: number }[] }
    if (a.slug !== SLUG) return { value: { content: [{ type: 'text', text: 'not found' }], isError: true } as never }
    if (e.tool === 'db_get') {
      const d = db.get(a.path ?? '')
      return d ? text(JSON.stringify({ exists: true, version: d.version }), tagged([d.data])) : text('{"exists":false}')
    }
    if (e.tool === 'db_list') {
      const docs = [...db].filter(([p]) => p.startsWith(`${a.collection}/`)).map(([p, d]) => ({ id: p.split('/')[1], version: d.version, data: d.data }))
      return docs.length ? text(JSON.stringify({ count: docs.length, nextCursor: '' }), tagged(docs)) : text('{"docs":[],"nextCursor":""}')
    }
    if (e.tool === 'db_write') {
      for (const op of a.ops ?? []) {
        const d = db.get(op.path)
        if (op.op === 'set') {
          if (d && op.ifVersion === undefined) return { value: { content: [{ type: 'text', text: '{"error":{"code":"version_mismatch"}}' }], isError: true } as never }
          db.set(op.path, { version: (d?.version ?? 0) + 1, data: op.data ?? {} })
        } else if (op.op === 'delete') db.delete(op.path)
      }
      return text('{"results":[{}]}')
    }
    return { value: { content: [{ type: 'text', text: `no ${e.tool}` }], isError: true } as never }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ({ text: e.text }))

  const docs = (collection: string) => [...db].filter(([p]) => p.startsWith(`${collection}/`)).map(([, d]) => d.data)
  return {
    db,
    calls,
    toasts,
    notes,
    cancels,
    state,
    replies: () => docs('replies'),
    commands: () => docs('commands'),
    /** The panel says where it is, as of `at` (ms on the test clock). */
    presence: (at: number, p: Record<string, unknown> = {}) =>
      db.set('panel/presence', { version: (db.get('panel/presence')?.version ?? 0) + 1, data: { armedAt: at, seenAt: at, state: 'listening', ...p } }),
    /** The panel starts speaking whatever reply waits: it deletes the document. */
    pickUp: () => {
      for (const p of [...db.keys()]) if (p.startsWith('replies/')) db.delete(p)
    },
  }
}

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
  expect(w.calls).toEqual([])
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
