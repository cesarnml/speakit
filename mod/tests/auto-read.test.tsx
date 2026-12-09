import { expect, mock, test } from 'claude-code/testing'

import { SAYIT_CLI } from '../hooks/sayit'

// Each test plays the engine and SayIt beneath the mod. The fake SayIt behaves like the 0.4 CLI:
// `speak` answers a `queued` job that then plays and interrupts what was playing (queued jobs
// stay queued); `jobs` lists recent jobs; `stop` clears the active job and starts the next queued
// one. `store.*` is the versioned store all sessions share.

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1]
type Job = { id: string; state: string }
type Ran = { argv: readonly string[]; stdin?: string }

const out = (exitCode: number, stdout = '', stderr = '') => ({
  value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
})

/** A promise the test opens by hand, to hold a step of the mod in flight. */
function gate() {
  let open = () => {}
  const promise = new Promise<void>(resolve => (open = resolve))
  return { promise, open }
}

type FakeOptions = {
  hasCli?: boolean
  speak?: 'ok' | 'refuse' | 'garbage' | 'throw'
  jobs?: 'ok' | 'garbage'
}

function fake(on: TestOn, options: FakeOptions = {}) {
  const ran: Ran[] = []
  const jobs: Job[] = []
  const store = new Map<string, unknown>()
  const versions = new Map<string, number>()
  const bump = (key: string) => versions.set(key, (versions.get(key) ?? 0) + 1)
  const toasts: string[] = []
  const speakGates: Promise<void>[] = []
  const jobsGates: Promise<void>[] = []
  let storeGate: Promise<void> | undefined
  let deleteGate: Promise<void> | undefined
  let n = 0
  const mode = { speak: options.speak ?? 'ok', jobs: options.jobs ?? 'ok', hasCli: options.hasCli !== false }

  on('process.run', async (_, e) => {
    ran.push({ argv: e.argv, stdin: e.init?.stdin })
    const [cmd, sub] = e.argv
    if (cmd !== SAYIT_CLI) return out(127, '', 'not found')
    if (sub === 'speak') {
      if (mode.speak === 'throw') throw new Error('ENOENT')
      const held = speakGates.shift()
      if (mode.speak === 'refuse') return out(1, '', 'Nothing to read.')
      if (mode.speak === 'garbage') return out(0, 'not json')
      // SayIt accepts and starts the job at once; the CLI's answer may come back later.
      const job = { id: `job-${++n}`, state: 'queued' }
      for (const j of jobs) if (j.state === 'playing' || j.state === 'paused') j.state = 'canceled'
      jobs.unshift({ ...job, state: 'playing' })
      if (held) await held
      return out(0, JSON.stringify(job))
    }
    if (sub === 'jobs') {
      // SayIt answers with the list as it is now; a held answer arrives later, stale.
      const answer = mode.jobs === 'garbage' ? out(0, '<html>') : out(0, JSON.stringify(jobs))
      const held = jobsGates.shift()
      if (held) await held
      return answer
    }
    if (sub === 'stop') {
      const active = jobs.find(j => j.state === 'playing' || j.state === 'paused')
      if (active) active.state = 'canceled'
      const queued = jobs.filter(j => j.state === 'queued').at(-1) // the oldest waits longest
      if (queued) queued.state = 'playing'
      return out(0)
    }
    return out(64, '', 'unknown')
  })
  on('fs.exists', (_, e) => ({ value: e.path === SAYIT_CLI && mode.hasCli }))
  on('store.get', async (_, e) => {
    if (storeGate) await storeGate
    const value = store.get(e.key)
    return e.isVersioned ? { value, version: versions.get(e.key) ?? 0 } : { value }
  })
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    bump(e.key)
    return { value: undefined }
  })
  on('store.delete', async (_, e) => {
    if (deleteGate) await deleteGate
    const version = versions.get(e.key) ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isDeleted: false, version } }
    store.delete(e.key)
    bump(e.key)
    return { value: e.ifVersion !== undefined ? { isDeleted: true, version: version + 1 } : undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ({ text: e.text }))

  return {
    ran,
    jobs,
    store,
    toasts,
    mode,
    speaks: () => ran.filter(r => r.argv[1] === 'speak'),
    stops: () => ran.filter(r => r.argv[1] === 'stop'),
    /** Holds the next `speak` until the returned gate opens. */
    holdSpeak: () => {
      const g = gate()
      speakGates.push(g.promise)
      return g
    },
    /** Holds the next `jobs` answer (read now, delivered when the gate opens). */
    holdJobs: () => {
      const g = gate()
      jobsGates.push(g.promise)
      return g
    },
    /** Sets a shared value as another session would. */
    put: (key: string, value: unknown) => {
      store.set(key, value)
      bump(key)
    },
    /** Holds every store delete until the returned gate opens. */
    holdDelete: () => {
      const g = gate()
      deleteGate = g.promise
      return {
        open: () => {
          deleteGate = undefined
          g.open()
        },
      }
    },
    /** Holds every store read until the returned gate opens. */
    holdStore: () => {
      const g = gate()
      storeGate = g.promise
      return {
        open: () => {
          storeGate = undefined
          g.open()
        },
      }
    },
  }
}

const reply = (text: string, extra: Record<string, unknown> = {}) => ({
  answer: text,
  durationMs: 1000,
  isAborted: false,
  turnId: 't1',
  reason: 'answer' as const,
  ...extra,
})

const prompt = (kind: string, extra: Record<string, unknown> = {}) =>
  ({ text: 'next', origin: { kind }, wait: false, ...extra }) as never

const start = (surface: 'terminal' | 'desktop' = 'desktop') => ({ cwd: '/', surface, isInteractive: true })

const HINT = (surface: 'terminal' | 'desktop') =>
  ({
    plugin: 'make-it-known',
    surface,
    component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
  }) as never

// ── Reading a reply ─────────────────────────────────────────────────────────────────────────

test('a finished reply goes to SayIt through stdin and is recorded as the one being read', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('-- Hello, **world**.'))
  await clock.settle()

  expect(s.speaks().map(r => r.argv)).toEqual([[SAYIT_CLI, 'speak', '--detach', '--json', '--allow-long-text']])
  expect(s.speaks()[0]?.stdin).toBe('-- Hello, **world**.')
  expect(s.store.get('readingJobs')).toEqual(['job-1'])
})

test('subagent answers, interruptions, refusals, errors and empty answers stay silent', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('from a subagent', { agentId: 'a1' }))
  await $.turn.complete(reply('cut off', { reason: 'aborted', isAborted: true }))
  await $.turn.complete(reply('broke', { reason: 'error' }))
  await $.turn.complete(reply('   \n'))
  await clock.settle()
  expect(s.speaks().length).toBe(0)

  // Control: the same session does speak a real answer.
  await $.turn.complete(reply('a real answer'))
  await clock.settle()
  expect(s.speaks().length).toBe(1)
})

test('with auto-read off, replies stay silent', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.store.set('autoRead', false)
  await $.session.start(start())
  await $.turn.complete(reply('quiet please'))
  await clock.settle()

  expect(s.speaks().length).toBe(0)
})

test('SayIt refusing a reply, or answering garbage, is silent: no toast, no job recorded', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'refuse' })
  await $.session.start(start())
  await $.turn.complete(reply('only a code block'))
  await clock.settle()
  s.mode.speak = 'garbage'
  await $.turn.complete(reply('again'))
  await clock.settle()

  expect(s.speaks().length).toBe(2)
  expect(s.toasts).toEqual([])
  expect(s.store.has('readingJobs')).toBe(false)
})

// ── Stopping on a new prompt ────────────────────────────────────────────────────────────────

test('a person’s prompt stops the reply being read', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('a long reply'))
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect(s.stops().length).toBe(1)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  expect(s.store.has('readingJobs')).toBe(false)
})

for (const kind of ['bridge', 'sdk'] as const) {
  test(`a prompt from the ${kind} origin also stops the reading`, async ($, on) => {
    const clock = mock.clock(on)
    const s = fake(on)
    await $.session.start(start())
    await $.turn.complete(reply('a long reply'))
    await clock.settle()
    await $.prompt.submit(prompt(kind))
    await clock.settle()

    expect(s.stops().length).toBe(1)
  })
}

test('notifications and meta prompts do not stop the reading', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('a long reply'))
  await clock.settle()
  await $.prompt.submit(prompt('task-notification'))
  await $.prompt.submit(prompt('peer'))
  await $.prompt.submit(prompt('composer', { isMeta: true }))
  await clock.settle()

  expect(s.stops().length).toBe(0)
  expect(s.jobs[0]?.state).toBe('playing')
})

test('a prompt leaves speech that someone else started in SayIt alone', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('our reply'))
  await clock.settle()
  s.jobs[0]!.state = 'completed'
  s.jobs.unshift({ id: 'theirs', state: 'playing' }) // read from a web page with SayIt itself
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect(s.stops().length).toBe(0)
  expect(s.jobs[0]).toEqual({ id: 'theirs', state: 'playing' })
})

test('a job in a state this mod has never seen still counts as speaking', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  s.jobs[0]!.state = 'buffering'
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect(s.stops().length).toBe(1)
})

test('when `jobs` answers garbage, nothing is stopped blindly', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { jobs: 'garbage' })
  await $.session.start(start())
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect(s.stops().length).toBe(0)
})

// ── Races ───────────────────────────────────────────────────────────────────────────────────

test('a prompt that lands before SayIt hears of the reply means no speech at all', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const held = s.holdStore() // the reply is still checking the switch
  await $.turn.complete(reply('too late'))
  await $.prompt.submit(prompt('composer'))
  held.open()
  await clock.settle()

  expect(s.speaks().length).toBe(0)
})

test('a prompt that lands while SayIt is starting the reply stops it as soon as it starts', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const held = s.holdSpeak()
  await $.turn.complete(reply('starting'))
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  held.open()
  await clock.settle()

  expect(s.speaks().length).toBe(1)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  expect(s.store.has('readingJobs')).toBe(false)
})

test('turning auto-read off while SayIt is starting the reply stops it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  const held = s.holdSpeak()
  await $.turn.complete(reply('starting'))
  await clock.settle()
  await ui.press({ key: 'auto-read' })
  held.open()
  await clock.settle()

  expect(s.store.get('autoRead')).toBe(false)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  await ui.unmount()
})

test('two replies back to back, answered out of order: a prompt still stops the one speaking', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const first = s.holdSpeak()
  const second = s.holdSpeak()
  await $.turn.complete(reply('first'))
  await clock.settle()
  await $.turn.complete(reply('second'))
  await clock.settle()
  second.open() // the CLI answers the second reply's speak first…
  await clock.settle()
  first.open() // …and the first one's last, though its job was already interrupted
  await clock.settle()
  expect(s.jobs).toEqual([
    { id: 'job-2', state: 'playing' },
    { id: 'job-1', state: 'canceled' },
  ])
  expect(s.store.get('readingJobs')).toEqual(['job-1', 'job-2'])

  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  expect(s.jobs.filter(j => j.state === 'playing')).toEqual([])
})

test('a prompt in another session while SayIt is starting this reply stops it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const held = s.holdSpeak()
  await $.turn.complete(reply('starting'))
  await clock.settle()
  s.put('promptSeq', 1) // the other session's prompt
  held.open()
  await clock.settle()

  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  expect(s.store.has('readingJobs')).toBe(false)
})

test('a job recorded by another session mid-stop is not forgotten', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.jobs.push({ id: 'old', state: 'completed' })
  s.put('readingJobs', ['old'])
  await $.session.start(start())
  const held = s.holdDelete()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  s.jobs.unshift({ id: 'new', state: 'playing' })
  s.put('readingJobs', ['new', 'old']) // another session's reply starts now
  held.open()
  await clock.settle()

  expect(s.store.get('readingJobs')).toEqual(['new', 'old'])
  await $.prompt.submit(prompt('composer')) // so the next prompt still finds and stops it
  await clock.settle()
  expect(s.jobs[0]).toEqual({ id: 'new', state: 'canceled' })
})

test('a prompt leaves speech alone when our job was already cleared in SayIt itself', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('our reply'))
  await clock.settle()
  s.jobs[0]!.state = 'canceled' // the person cleared it from SayIt's menu…
  s.jobs.unshift({ id: 'theirs', state: 'playing' }) // …and then read something else
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect(s.stops().length).toBe(0)
  expect(s.jobs[0]).toEqual({ id: 'theirs', state: 'playing' })
})

// ── The hint-line switch ────────────────────────────────────────────────────────────────────

for (const surface of ['terminal', 'desktop'] as const) {
  test(`the switch shows auto-read, flips it, and keeps the app’s own hint (${surface})`, async ($, on) => {
    const s = fake(on)
    await $.session.start(start(surface))
    const ui = await $.ui.mount(HINT(surface))

    const glyph = surface === 'terminal' ? '〰 ' : '' // the desktop draws the wave as an Svg
    const chip = async () => (await ui.find({ key: 'auto-read' }))?.props
    expect(await chip()).toMatchObject({ label: `${glyph}auto`, dimColor: false })
    await ui.press({ key: 'auto-read' })
    expect(s.store.get('autoRead')).toBe(false)
    expect(await chip()).toMatchObject({ label: `${glyph}off`, dimColor: true })
    await ui.press({ key: 'auto-read' })
    expect(s.store.get('autoRead')).toBe(true)
    expect(await chip()).toMatchObject({ label: `${glyph}auto`, dimColor: false })
    // The app's own hint still draws, after the chip.
    const row = (await ui.find({ type: 'Box' }))?.children as { type: string }[]
    expect(row.map(c => c.type)).toEqual(
      surface === 'terminal' ? ['Button', 'Text', 'engine'] : ['Svg', 'Text', 'Button', 'Text', 'engine'],
    )
    await ui.unmount()
  })
}

test('turning auto-read off stops a reply another session is reading', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.jobs.push({ id: 'other-session-job', state: 'playing' })
  s.put('readingJobs', ['other-session-job'])
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await ui.press({ key: 'auto-read' })
  await clock.settle()

  expect(s.jobs[0]).toEqual({ id: 'other-session-job', state: 'canceled' })
  await ui.unmount()
})

test('the switch flipped in another session shows here by the next prompt, without a draw writing', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('auto')

  s.put('autoRead', false) // another session's click
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('off')
  await ui.unmount()
})

// ── Without SayIt ───────────────────────────────────────────────────────────────────────────

test('without SayIt installed: the chip says so, replies start no process, a click explains', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect((await ui.find({ key: 'auto-read' }))?.props).toMatchObject({ label: 'no SayIt', dimColor: true })

  await $.turn.complete(reply('hello'))
  await clock.settle()
  expect(s.ran.length).toBe(0)

  await ui.press({ key: 'auto-read' })
  expect(s.toasts).toEqual([expect.stringContaining('github.com/callebtc/sayit')])
  expect(s.store.has('autoRead')).toBe(false) // the click did not flip the switch
  await ui.unmount()
})

test('SayIt removed mid-session: one toast, the chip updates, and later replies start nothing', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'throw' })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  s.mode.hasCli = false
  await $.turn.complete(reply('one'))
  await clock.settle()
  await $.turn.complete(reply('two'))
  await clock.settle()

  expect(s.speaks().length).toBe(1)
  expect(s.toasts).toEqual([expect.stringContaining('SayIt')])
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('no SayIt')
  await ui.unmount()
})

test('SayIt slow or failing to start (but installed): silent, and the next reply tries again', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'throw' })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('one'))
  await clock.settle()
  s.mode.speak = 'ok'
  await $.turn.complete(reply('two'))
  await clock.settle()

  expect(s.toasts).toEqual([])
  expect(s.speaks().length).toBe(2)
  expect(s.jobs[0]?.state).toBe('playing')
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('auto')
  await ui.unmount()
})

test('installing SayIt later: a click on the chip finds it', async ($, on) => {
  const s = fake(on, { hasCli: false })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  s.mode.hasCli = true
  await ui.press({ key: 'auto-read' })

  expect(s.toasts).toEqual([])
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('auto')
  await ui.unmount()
})


// ── The wave while a reply plays ────────────────────────────────────────────────────────────

type Mounted = { find: (q: { type?: string; key?: string }) => Promise<{ props: Record<string, unknown> } | undefined> }
const wave = async (ui: Mounted) => {
  const svg = (await ui.find({ type: 'Svg' }))?.props
  return { alt: svg?.alt, isMoving: String(svg?.source).includes('@keyframes') }
}
const jobChecks = (s: ReturnType<typeof fake>) => s.ran.filter(r => r.argv[1] === 'jobs').length

test('the wave moves while the reply plays and stills when it ends, checking SayIt every ~2 s', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect(await wave(ui)).toEqual({ alt: 'Auto-read on', isMoving: false })

  await $.turn.complete(reply('a reply'))
  await clock.settle()
  expect(await wave(ui)).toEqual({ alt: 'Reading the reply aloud', isMoving: true })

  // Ten seconds of speech cost five `jobs` checks, not one per frame: the surface animates.
  const before = jobChecks(s)
  await clock.advance(10_000)
  expect(jobChecks(s) - before).toBe(5)

  s.jobs[0]!.state = 'completed'
  await clock.advance(2_000)
  expect(await wave(ui)).toEqual({ alt: 'Auto-read on', isMoving: false })
  const after = s.ran.length
  await clock.advance(60_000)
  expect(s.ran.length).toBe(after) // nothing runs once the reply is over
  await ui.unmount()
})

test('the wave holds still while SayIt is paused and moves again on resume', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  s.jobs[0]!.state = 'paused'
  await clock.advance(2_000)
  expect((await wave(ui)).isMoving).toBe(false)

  s.jobs[0]!.state = 'playing'
  await clock.advance(2_000)
  expect((await wave(ui)).isMoving).toBe(true)
  await ui.unmount()
})

test('a prompt stills the wave at once and ends the checks', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect((await wave(ui)).isMoving).toBe(false)
  const after = s.ran.length
  await clock.advance(10_000)
  expect(s.ran.length).toBe(after)
  await ui.unmount()
})

test('another session stopping our reply stills the wave by the next check', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  s.jobs[0]!.state = 'canceled' // stopped from elsewhere
  await clock.advance(2_000)

  expect((await wave(ui)).isMoving).toBe(false)
  await ui.unmount()
})

test('a newer reply takes over the wave with one follower, not two', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('first'))
  await clock.advance(700)
  await $.turn.complete(reply('second')) // interrupts the first in SayIt
  await clock.settle()
  expect((await wave(ui)).isMoving).toBe(true)

  const before = jobChecks(s)
  await clock.advance(10_000)
  expect(jobChecks(s) - before).toBe(5)
  expect((await wave(ui)).isMoving).toBe(true) // the first job's end did not still the second's wave
  await ui.unmount()
})

test('turning auto-read off mid-reply stops the speech and stills the wave together', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  await ui.press({ key: 'auto-read' })
  await clock.settle()

  expect(s.jobs[0]?.state).toBe('canceled')
  expect(await wave(ui)).toEqual({ alt: 'Auto-read off', isMoving: false })
  await ui.unmount()
})

test('the terminal gets the glyph and no Svg', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start('terminal'))
  const ui = await $.ui.mount(HINT('terminal'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()

  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 auto')
  await ui.unmount()
})

test('a prompt that lands while a check is out still stills the wave for good', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  const held = s.holdJobs()
  await clock.advance(2_000) // the check reads "playing" and waits
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  held.open() // the stale "playing" arrives after the stop
  await clock.settle()

  expect((await wave(ui)).isMoving).toBe(false)
  await clock.advance(10_000)
  expect((await wave(ui)).isMoving).toBe(false)
  await ui.unmount()
})

test('one failed check keeps the wave; three in a row give up', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()

  s.mode.jobs = 'garbage'
  await clock.advance(2_000)
  expect((await wave(ui)).isMoving).toBe(true) // a hiccup
  s.mode.jobs = 'ok'
  await clock.advance(2_000)
  expect((await wave(ui)).isMoving).toBe(true)

  s.mode.jobs = 'garbage'
  await clock.advance(4_000)
  expect((await wave(ui)).isMoving).toBe(true) // two misses
  await clock.advance(2_000)
  expect((await wave(ui)).isMoving).toBe(false) // the third
  const after = s.ran.length
  await clock.advance(10_000)
  expect(s.ran.length).toBe(after)
  await ui.unmount()
})

test('the idle wave is bright when auto-read is on and faint when off', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  const source = async () => String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(await source()).toContain('opacity="1"')
  await ui.press({ key: 'auto-read' })
  await clock.settle()
  expect(await source()).toContain('opacity="0.45"')
  await ui.unmount()
})

test('a reply stopped while SayIt was starting it never waves', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  const held = s.holdSpeak()
  await $.turn.complete(reply('starting'))
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  held.open()
  await clock.settle()

  expect((await wave(ui)).isMoving).toBe(false)
  const before = jobChecks(s)
  await clock.advance(10_000)
  expect(jobChecks(s)).toBe(before)
  await ui.unmount()
})

test('a reply SayIt refuses never waves', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'refuse' })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()

  expect((await wave(ui)).isMoving).toBe(false)
  await clock.advance(10_000)
  expect(jobChecks(s)).toBe(0)
  await ui.unmount()
})

test('a session start (as on reload) stills a wave left moving', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  expect((await wave(ui)).isMoving).toBe(true)
  await $.session.start(start())
  await clock.settle()
  expect((await wave(ui)).isMoving).toBe(false)
  await ui.unmount()
})
