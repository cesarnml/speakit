import { expect, mock, test } from 'claude-code/testing'

import { SAYIT_CLI } from '../hooks/sayit'
import { keyHintSvg } from '../hooks/register'

// Each test plays the engine and SayIt beneath the mod. The fake SayIt behaves like the 0.4 CLI:
// `speak` answers a `queued` job that then plays and interrupts what was playing (queued jobs
// stay queued); `jobs` lists recent jobs; `stop` clears the active job and starts the next queued
// one; `status` reports the active job's audio (0.1 s per character, one chunk per sentence pair);
// `pause`, `resume` and `seek` act on it. `store.*` is the versioned store all sessions share.

/** The mod's built helper: the ⌃⌥P key, and the Mac voice when SayIt is not installed. */
const HELPER = '/helper/speakit-helper'
/** The command a run gave SayIt or the Mac voice. */
const sub = (r: { argv: readonly string[] }) => (r.argv[1] === 'voice' ? r.argv[2] : r.argv[1])

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1]
type Job = { id: string; state: string }
type Ran = { argv: readonly string[]; stdin?: string }

/** Rounded to tenths, to compare times. */
const r1 = (n: number | undefined) => (n === undefined ? n : Math.round(n * 10) / 10)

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
  const said: string[] = []
  const speakGates: Promise<void>[] = []
  const speakBeforeGates: Promise<void>[] = []
  const commandGates = new Map<string, Promise<void>[]>()
  const jobsGates: Promise<void>[] = []
  let storeGate: Promise<void> | undefined
  let deleteGate: Promise<void> | undefined
  let n = 0
  // Each job's audio: what it says, at what speed, and where playback is. Tests move `elapsed`.
  const audio = new Map<string, { title: string; text: string; rate: number; elapsed: number; generated?: number }>()
  const active = () => jobs.find(j => j.state === 'playing' || j.state === 'paused')
  const mode = { speak: options.speak ?? 'ok', jobs: options.jobs ?? 'ok', hasCli: options.hasCli !== false, hasKeys: true, files: new Set<string>(), macFails: false, losesPauses: 0, sayitDown: false, slowStart: false, watches: 0, answer: 'Not now', mic: false }

  on('process.run', async (_, e) => {
    // `ran` is what SpeakIt sent, less the band's 10-second look at whether SayIt runs.
    const isWatch = e.argv[1] === 'service' && e.argv[2] === 'status'
    if (isWatch) mode.watches++
    else ran.push({ argv: e.argv, stdin: e.init?.stdin })
    // SayIt's CLI, or the helper's Mac voice answering the same commands (`helper voice <sub>`).
    if (e.argv[0]?.endsWith(HELPER) === true && e.argv[1] === 'busy') {
      return mode.hasKeys ? out(0, JSON.stringify({ mic: mode.mic, output: false, micApps: mode.mic ? ['com.apple.dictation'] : [], outputApps: [] })) : out(127, '', 'not found')
    }
    // macOS's open: SayIt's app (it starts, and answers from then on) or a web page.
    if (e.argv[0] === '/usr/bin/open') {
      if (e.argv.includes('sh.sayit.mac')) mode.sayitDown = !mode.hasCli || mode.slowStart // slow: not up yet
      return out(mode.hasCli || !e.argv.includes('sh.sayit.mac') ? 0 : 1)
    }
    const isMac = e.argv[0]?.endsWith(HELPER) === true && e.argv[1] === 'voice'
    if (e.argv[0] !== SAYIT_CLI && !(isMac && mode.hasKeys)) return out(127, '', 'not found')
    const args = isMac ? e.argv.slice(2) : e.argv.slice(1)
    const [sub] = args
    if (isMac && sub === 'speak' && mode.macFails) return out(69, '', 'The Mac voice did not start.')
    if (!isMac && mode.sayitDown) return out(69, '', 'Say It background service is unavailable.')
    const before = commandGates.get(sub ?? '')?.shift()
    if (before) await before
    if (sub === 'speak') {
      if (mode.speak === 'throw') throw new Error('ENOENT')
      const late = speakBeforeGates.shift()
      if (late) await late // SayIt has not taken the job yet
      const held = speakGates.shift()
      if (mode.speak === 'refuse') {
        if (held) await held
        return out(1, '', 'Nothing to read.')
      }
      if (mode.speak === 'garbage') return out(0, 'not json')
      // SayIt accepts and starts the job at once; the CLI's answer may come back later.
      const stdin = e.init?.stdin ?? ''
      const job = { id: `job-${++n}`, state: 'queued', title: (stdin.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? stdin).trim() }
      const r = e.argv.indexOf('--rate')
      audio.set(job.id, { title: job.title, text: stdin, rate: r > 0 ? Number(e.argv[r + 1]) : 1, elapsed: 0 })
      for (const j of jobs) if (j.state === 'playing' || j.state === 'paused') j.state = 'canceled'
      jobs.unshift({ id: job.id, state: 'playing' })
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
    if (sub === 'service' && args[1] === 'status') return out(0, 'Say It background service is running.')
    if (sub === 'status') {
      const job = active()
      const a = job && audio.get(job.id)
      if (!job || !a) return out(0, JSON.stringify({ playback: { state: 'idle', elapsed: 0, spokenChunks: [] } }))
      const body = a.text
      const duration = body.length / 10
      const chunks = []
      const starts = [0, ...[...body.matchAll(/[.!?]\s+/g)].map(m => (m.index ?? 0) + m[0].length)]
      for (let i = 0; i < starts.length; i += 2) {
        const textStart = starts[i]!
        const textEnd = starts[i + 2] ?? body.length
        chunks.push({ textStart, textEnd, audioStart: textStart / 10, audioEnd: textEnd / 10 })
      }
      return out(0, JSON.stringify({
        playback: {
          state: job.state,
          currentTitle: a.title,
          elapsed: a.elapsed,
          estimatedDuration: duration,
          generatedDuration: a.generated ?? duration,
          rate: a.rate,
          spokenText: a.text,
          spokenChunks: chunks,
        },
      }))
    }
    if (sub === 'pause' || sub === 'resume' || sub === 'seek') {
      const job = active()
      if (!job) return out(1, '', 'Nothing is playing.')
      if (sub === 'pause' && mode.losesPauses-- > 0) return out(0) // still preparing: yes, then it plays on
      if (sub === 'pause') job.state = 'paused'
      if (sub === 'resume') job.state = 'playing'
      if (sub === 'seek') audio.get(job.id)!.elapsed = Number(args[1])
      return out(0)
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
  on('fs.exists', (_, e) => ({ value: (e.path === SAYIT_CLI && mode.hasCli) || (e.path.endsWith(HELPER) && mode.hasKeys) || mode.files.has(e.path) }))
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
  // What SpeakIt says on the band, in place of said: each message as it is set.
  on('state.set', { plugin: 'speakit', key: 'bandNotes' }, (_, e, next) => {
    // Each message once, as it first appears.
    const now = ((e as { value?: { text: string }[] }).value ?? []).map(n => n.text)
    const before = new Set(((e as { previous?: { text: string }[] }).previous ?? []).map(n => n.text))
    for (const text of now) if (!before.has(text)) said.push(text)
    return next(e)
  })
  on('ui.toast', () => {
    throw new Error('SpeakIt says things on the band, not in said')
  })
  // Native notifications: those raised, by key, and the keys taken back.
  const notes: { text: string; key?: string }[] = []
  const cancels: string[] = []
  on('ui.notify', (_, e) => {
    notes.push({ text: e.text, key: e.key })
    return { value: { isSent: true, channel: 'test' } } as never
  })
  on('ui.cancelNotify', (_, e) => {
    cancels.push(e.key)
    return { value: { isSent: true } }
  })
  // The SayIt offer: each question asked, answered with `mode.answer`.
  const asks: string[] = []
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const q = (e as unknown as { questions: { question: string }[] }).questions[0]?.question ?? ""
    asks.push(q)
    return { result: { questions: (e as never as { questions: unknown[] }).questions, answers: { [q]: mode.answer } } } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))

  return {
    ran,
    jobs,
    audio,
    store,
    said,
    notes,
    cancels,
    asks,
    mode,
    speaks: () => ran.filter(r => sub(r) === 'speak'),
    stops: () => ran.filter(r => sub(r) === 'stop'),
    /** Holds the next `speak` until the returned gate opens. */
    holdSpeak: () => {
      const g = gate()
      speakGates.push(g.promise)
      return g
    },
    /** Holds the next `speak` before SayIt takes it: a later `speak` may be taken first. */
    holdSpeakBeforeStart: () => {
      const g = gate()
      speakBeforeGates.push(g.promise)
      return g
    },
    /** Holds the next `sub` command (pause, resume, seek…) before SayIt acts on it. */
    holdCommand: (sub: string) => {
      const g = gate()
      commandGates.set(sub, [...(commandGates.get(sub) ?? []), g.promise])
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

// Where the chip draws: the band above the prompt, top left, on every surface.
const band = (surface: 'terminal' | 'desktop', hasSurvey = false) =>
  ({
    plugin: 'speakit',
    surface,
    component: 'AbovePrompt',
    props: { hasSurvey, isCollapsed: false, isWorking: false, maxRows: 10, maxColumns: 100 },
  }) as never
const HINT = (surface: 'terminal' | 'desktop') => band(surface)
const HINT_LINE_DESKTOP = {
  plugin: 'speakit',
  surface: 'desktop',
  component: 'PromptHint',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as never

// ── Reading a reply ─────────────────────────────────────────────────────────────────────────

test('a finished reply goes to SayIt through stdin and is recorded as the one being read', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('-- Hello, **world**.'))
  await clock.settle()

  expect(s.speaks().map(r => r.argv)).toEqual([[SAYIT_CLI, 'speak', '--detach', '--json', '--allow-long-text']])
  expect(s.speaks()[0]?.stdin).toBe('-- Hello, world.') // cleaned for speech; the dashes still go by stdin
  expect(s.store.get('readingJobs')).toEqual(['job-1'])
})

test('subagent answers, interruptions, refusals, errors, empty answers and the no-words placeholder stay silent', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('from a subagent', { agentId: 'a1' }))
  await $.turn.complete(reply('cut off', { reason: 'aborted', isAborted: true }))
  await $.turn.complete(reply('broke', { reason: 'error' }))
  await $.turn.complete(reply('   \n'))
  await $.turn.complete(reply('\nNo response requested.  ')) // a turn woken by a background task, ended with no words
  await clock.settle()
  expect(s.speaks().length).toBe(0)

  // Control: the same session does speak a real answer, however short.
  await $.turn.complete(reply('a real answer'))
  await $.turn.complete(reply('No.'))
  await clock.settle()
  expect(s.speaks().length).toBe(2)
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

test('SayIt refusing a reply, or answering garbage, is silent: no message, no job recorded', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'refuse' })
  await $.session.start(start())
  await $.turn.complete(reply('only a code block'))
  await clock.settle()
  s.mode.speak = 'garbage'
  await $.turn.complete(reply('again'))
  await clock.settle()

  expect(s.speaks().length).toBe(2)
  expect(s.said).toEqual([])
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

// ── Stopping as the session ends ──────────────────────────────────────────────────────────

const end = (reason: 'prompt_input_exit' | 'other') => ({ reason, sessionId: 'session-1', resume: { id: 'session-1' } }) as never

test('quitting Claude Code stops the reply this session is reading', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('a long reply'))
  await clock.settle()
  await $.session.end(end('prompt_input_exit'))
  await clock.settle()

  expect(s.stops().length).toBe(1)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
})

test('a session that read nothing leaves SayIt alone as it ends', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.session.end(end('other'))
  await clock.settle()

  expect(s.stops().length).toBe(0)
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
  const replied1 = $.turn.complete(reply('too late'))
  await $.prompt.submit(prompt('composer'))
  held.open()
  await clock.settle()

  expect(s.speaks().length).toBe(0)
  await replied1
})

test('a prompt that lands while SayIt is starting the reply stops it as soon as it starts', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const held = s.holdSpeak()
  const replied1 = $.turn.complete(reply('starting'))
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  held.open()
  await clock.settle()

  expect(s.speaks().length).toBe(1)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  // The job was recorded before the check, so a prompt from then on finds it; it was stopped.
  await replied1
})

test('turning auto-read off while SayIt is starting the reply stops it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  const held = s.holdSpeak()
  const replied1 = $.turn.complete(reply('starting'))
  await clock.settle()
  await ui.press({ key: 'auto-read' })
  held.open()
  await clock.settle()

  expect(s.store.get('autoRead')).toBe(false)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  await ui.unmount()
  await replied1
})

test('two replies back to back: SayIt takes them in order, the newer speaks, and a prompt stops it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const first = s.holdSpeak()
  const second = s.holdSpeak()
  const replied1 = $.turn.complete(reply('first'))
  await clock.settle()
  const replied2 = $.turn.complete(reply('second'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(1) // the second waits until SayIt has answered the first
  second.open()
  await clock.settle()
  first.open()
  await clock.settle()
  expect(s.jobs).toEqual([
    { id: 'job-2', state: 'playing' },
    { id: 'job-1', state: 'canceled' },
  ])
  expect([...(s.store.get('readingJobs') as string[])].sort()).toEqual(['job-1', 'job-2'])

  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  expect(s.jobs.filter(j => j.state === 'playing')).toEqual([])
  await replied1
  await replied2
})

test('a prompt in another session while SayIt is starting this reply stops it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const held = s.holdSpeak()
  const replied1 = $.turn.complete(reply('starting'))
  await clock.settle()
  s.put('promptSeq', 1) // the other session's prompt
  held.open()
  await clock.settle()

  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'canceled' })
  // The job was recorded before the check, so a prompt from then on finds it; it was stopped.
  await replied1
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

    const chip = async () => (await ui.find({ key: 'auto-read' }))?.props
    expect(await chip()).toMatchObject({ label: '〰 SpeakIt', dimColor: false })
    await ui.press({ key: 'auto-read' })
    expect(s.store.get('autoRead')).toBe(false)
    expect(await chip()).toMatchObject({ label: '〰 SpeakIt (off)', dimColor: true })
    await ui.press({ key: 'auto-read' })
    expect(s.store.get('autoRead')).toBe(true)
    expect(await chip()).toMatchObject({ label: '〰 SpeakIt', dimColor: false })
    // The band row: the mark (desktop), the name, and the player; no spacers, one even gap.
    const row = (await ui.find({ type: 'Box' }))?.children as { type: string; key?: string }[]
    expect(row.map(c => (c as { props?: { key?: string } }).props?.key)).toEqual(surface === 'desktop' ? ['room-slot', 'auto-read-icon', 'player', 'sayit-icon', 'voice-name', 'report-icon', 'play-pause-tip'] : ['auto-read', 'player', 'voice-name', 'report'])
    await ui.unmount()
  })
}

test('turning auto-read off leaves a reply another session is reading alone', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.jobs.push({ id: 'other-session-job', state: 'playing' })
  s.put('readingJobs', ['other-session-job'])
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await ui.press({ key: 'auto-read' })
  await clock.settle()

  expect(s.jobs[0]).toEqual({ id: 'other-session-job', state: 'playing' }) // ■ and ⏸ are for that
  await ui.unmount()
})

test('the switch flipped in another session shows here by the next prompt, without a draw writing', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 SpeakIt')

  s.put('autoRead', false) // another session's click
  await $.prompt.submit(prompt('composer'))
  await clock.settle()

  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 SpeakIt (off)')
  await ui.unmount()
})

// ── Without SayIt ───────────────────────────────────────────────────────────────────────────

test('without SayIt or the helper: the chip says so, replies start no process, a click explains', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  s.mode.hasKeys = false // no helper built, so no Mac voice either
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect((await ui.find({ key: 'auto-read' }))?.props).toMatchObject({ label: '〰 Get SayIt', dimColor: true })

  await $.turn.complete(reply('hello'))
  await clock.settle()
  expect(s.ran.length).toBe(0)

  await ui.press({ key: 'auto-read' })
  expect(s.said).toEqual([expect.stringContaining('sayit.sh')])
  expect(s.store.has('autoRead')).toBe(false) // the click did not flip the switch
  await ui.unmount()
})

test('SayIt removed mid-session: one message, the chip updates, and later replies start nothing', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'throw' })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  s.mode.hasCli = false
  s.mode.hasKeys = false
  await $.turn.complete(reply('one'))
  await clock.settle()
  await $.turn.complete(reply('two'))
  await clock.settle()

  expect(s.speaks().length).toBe(1)
  expect(s.said).toEqual([expect.stringContaining('SayIt')])
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 Get SayIt')
  await ui.unmount()
})

test('SayIt slow or failing to start (but installed): silent, and the next reply tries again', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { speak: 'throw' })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('terminal'))
  await $.turn.complete(reply('one'))
  await clock.settle()
  s.mode.speak = 'ok'
  await $.turn.complete(reply('two'))
  await clock.settle()

  expect(s.said).toEqual([])
  expect(s.speaks().length).toBe(2)
  expect(s.jobs[0]?.state).toBe('playing')
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 SpeakIt')
  await ui.unmount()
})

test('installing SayIt later: a click on the chip finds it', async ($, on) => {
  const s = fake(on, { hasCli: false })
  s.mode.hasKeys = false
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  s.mode.hasCli = true
  await ui.press({ key: 'auto-read' })

  expect(s.said).toEqual([])
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 SpeakIt')
  await ui.unmount()
})


test('without SayIt, replies are read with the Mac’s own voice through the helper, and the player works', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 SpeakIt') // a voice is there
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks().at(-1)?.argv).toEqual([expect.stringMatching(/\/helper\/speakit-helper$/), 'voice', 'speak', '--detach', '--json', '--allow-long-text'])
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })

  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.ran.at(-1)?.argv.slice(1)).toEqual(['voice', 'pause'])
  expect(s.ran.some(r => r.argv[0] === SAYIT_CLI)).toBe(false)
  // Offered once a session: the Mac voice is a fallback, SayIt the better voice.
  expect(s.asks).toEqual([expect.stringContaining('Get SayIt?')])
  expect(s.said).toEqual([])
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(s.asks).toHaveLength(1)
  await ui.unmount()
})

test('while the mic is in use, a reply waits for ▶: the band and a notification say so, until it plays', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.mic = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks()).toHaveLength(0)
  expect(s.said).toEqual([])
  expect(s.notes).toEqual([{ text: expect.stringContaining('⌃⌥P'), key: 'reply-waiting' }])
  expect(JSON.stringify(await ui.find({ key: 'reply-waiting' }))).toContain('Reply waiting')
  expect(await ui.find({ key: 'play-pause-tip' })).toBeUndefined() // the notice shows the key already
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  expect(await ui.find({ key: 'play-pause-tip' })).toBeDefined()
  expect(s.cancels).toEqual(['reply-waiting'])
  s.mode.mic = false
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(2)
  await ui.unmount()
})

test('a new prompt clears the waiting notice; a reply held again lights it again', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.mic = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeDefined()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  expect(s.cancels).toEqual(['reply-waiting'])
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeDefined()
  expect(s.notes).toHaveLength(2)
  expect(s.speaks()).toHaveLength(0)
  await ui.unmount()
})

test('a click on “Reply waiting” plays the held reply, and the notice goes', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.mic = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks()).toHaveLength(0)
  await press(ui, 'reply-waiting-play')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  expect(await ui.find({ key: 'reply-waiting' })).toBeUndefined()
  expect(s.cancels).toEqual(['reply-waiting'])
  await ui.unmount()
})

test('the terminal’s “Reply waiting” is a button too', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.mic = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('terminal'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await press(ui, 'reply-waiting')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  await ui.unmount()
})

test('short of room, the bar narrows first, goes below half its width, and comes back', async ($, on) => {
  const { ui } = await playing($, on)
  const barPx = async () => {
    const svgs = await ui.findAll({ type: 'Svg' })
    return svgs.find(n => (n.props as { alt?: string }).alt === 'Progress')?.props.width as number | undefined
  }
  expect(await barPx()).toBe(128)
  await acts(ui).resize({ columns: 12, rows: 1, in: 'scrub' })
  expect(await barPx()).toBe(92)
  await acts(ui).resize({ columns: 7, rows: 1, in: 'scrub' })
  expect(await barPx()).toBeUndefined()
  await acts(ui).pointer({ type: 'down', x: 3, y: 0, button: 'left', in: 'scrub' }) // nothing to aim at
  await acts(ui).resize({ columns: 16, rows: 1, in: 'scrub' })
  expect(await barPx()).toBe(128)
  // A stale word (taken out of order) hides the bar; the slot, redrawn, sets it right.
  await acts(ui).post({ columns: 5 }, { in: 'scrub' })
  expect(await barPx()).toBe(128)
  const bar = await ui.find({ key: 'bar' })
  expect(bar?.props).toMatchObject({ minWidth: 0, overflow: 'hidden' })
  expect((bar?.props as { flexShrink: number }).flexShrink).toBeGreaterThan(1)
  await ui.unmount()
})

test('a bar whose slot narrows each time it is drawn settles hidden, and widens again in a new layout', async ($, on) => {
  const { ui } = await playing($, on)
  const isDrawn = async () => (await ui.findAll({ type: 'Svg' })).some(n => (n.props as { alt?: string }).alt === 'Progress')
  const flips: boolean[] = []
  for (let i = 0; i < 6; i += 1) {
    await acts(ui).resize({ columns: 7, rows: 1, in: 'scrub' })
    await acts(ui).resize({ columns: 16, rows: 1, in: 'scrub' })
    flips.push(await isDrawn())
  }
  expect(flips).toEqual([true, true, false, false, false, false])
  await acts(ui).post({ room: 120 }, { in: 'room' }) // the window grew
  await acts(ui).resize({ columns: 16, rows: 1, in: 'scrub' })
  expect(await isDrawn()).toBe(true)
  await ui.unmount()
})

test('the strip that measures the band lies clear of the controls, so it takes no hover from them', async ($, on) => {
  const { ui } = await playing($, on)
  const strip = (await ui.find({ key: 'room-slot' }))?.props as { position: string; top: number; width: string }
  expect(strip).toMatchObject({ position: 'absolute', width: '100%' })
  expect(strip.top).toBeGreaterThan(1)
  await ui.unmount()
})

test('one session in two windows of different widths settles on the narrower layout', async ($, on) => {
  const { ui } = await playing($, on)
  const hasReport = async () => (await ui.find({ key: 'report-icon' })) != null
  const seen: boolean[] = []
  for (let i = 0; i < 6; i += 1) {
    await acts(ui).post({ room: 120 }, { in: 'room' })
    seen.push(await hasReport())
    await acts(ui).post({ room: 40 }, { in: 'room' })
  }
  expect(seen).toEqual([true, true, true, false, false, false].slice(0, 6))
  await acts(ui).post({ room: 130 }, { in: 'room' }) // a real resize still widens it
  expect(await hasReport()).toBe(true)
  await ui.unmount()
})

test('the band’s messages sit right of the flag', async ($, on) => {
  const { ui } = await playing($, on)
  const row = (await ui.find({ type: 'Box' }))?.children as { props?: { key?: string } }[]
  const keys = row.map(c => c.props?.key)
  expect(keys.indexOf('play-pause-tip')).toBeGreaterThan(keys.findIndex(k => k?.startsWith('report')))
  await ui.unmount()
})

test('choosing Get SayIt opens its site; the offer waits a day, and Don’t ask again ends it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  s.mode.answer = 'Get SayIt'
  await $.session.start(start())
  await $.turn.complete(reply('one'))
  await clock.settle()
  expect(s.ran.filter(r => r.argv[0] === '/usr/bin/open').map(r => r.argv)).toEqual([['/usr/bin/open', 'https://sayit.sh']])
  expect(typeof s.store.get('askedSayIt')).toBe('number')

  s.put('askedSayIt', Date.now() - 60_000) // asked a minute ago, in another session
  await $.session.start(start())
  await $.turn.complete(reply('two'))
  await clock.settle()
  expect(s.asks).toHaveLength(1)

  s.put('askedSayIt', Date.now() - 25 * 3600_000) // a day has passed
  s.mode.answer = 'Don’t ask again'
  await $.session.start(start())
  await $.turn.complete(reply('three'))
  await clock.settle()
  expect(s.asks).toHaveLength(2)
  expect(s.store.get('askedSayIt')).toBe('never')
})

test('a Mac voice that cannot start says so once, instead of staying silent', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  s.put('askedSayIt', 'never')
  s.mode.macFails = true
  await $.session.start(start())
  await $.turn.complete(reply('one'))
  await clock.settle()
  await $.turn.complete(reply('two'))
  await clock.settle()
  expect(s.said).toEqual(['Mac voice failed: see voice.log'])
})

test('with SayIt installed but not running, the Mac voice reads instead, and says why once', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.sayitDown = true
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks().at(-1)?.argv[0]).toMatch(/\/helper\/speakit-helper$/)
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(s.speaks().at(-1)?.argv[0]).toMatch(/\/helper\/speakit-helper$/)
  expect(s.said).toEqual([]) // the band's SayIt head and voice name say it, no message
})

test('with SayIt not running and no Mac voice to fall back on, it says so once', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.sayitDown = true
  s.mode.hasKeys = false
  await $.session.start(start())
  await $.turn.complete(reply('one'))
  await clock.settle()
  await $.turn.complete(reply('two'))
  await clock.settle()
  expect(s.said).toEqual([]) // the grey SayIt head says it, no message
})

test('with SayIt installed, the Mac voice is never used', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.ran.every(r => r.argv[0] === SAYIT_CLI || r.argv[1] === 'busy')).toBe(true) // the helper only checks the mic
  expect(s.said).toEqual([])
})

// ── The wave while a reply plays ────────────────────────────────────────────────────────────

type Mounted = { find: (q: { type?: string; key?: string }) => Promise<{ props: Record<string, unknown> } | undefined> }
/** The chip's label, and whether the player shows a reply playing (not paused). */
const wave = async (ui: Mounted) => ({
  label: (await ui.find({ key: 'auto-read' }))?.props.label,
  isMoving: (await ui.find({ key: 'play-pause' }))?.props.label === '\u23F8\uFE0E',
})
const jobChecks = (s: ReturnType<typeof fake>) => s.ran.filter(r => r.argv[1] === 'jobs').length

test('the wave moves while the reply plays and stills when it ends, checking SayIt every ~2 s', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('terminal'))
  expect(await wave(ui)).toEqual({ label: '〰 SpeakIt', isMoving: false })

  await $.turn.complete(reply('a reply'))
  await clock.settle()
  expect(await wave(ui)).toEqual({ label: '〰 SpeakIt', isMoving: true })

  // Ten seconds of speech cost five `jobs` checks, not one per frame: the surface animates.
  const before = jobChecks(s)
  await clock.advance(10_000)
  expect(jobChecks(s) - before).toBe(5)

  s.jobs[0]!.state = 'completed'
  await clock.advance(2_000)
  expect(await wave(ui)).toEqual({ label: '〰 SpeakIt', isMoving: false })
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

test('turning auto-read off mid-reply only affects the next reply: this one plays on', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('terminal'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  await ui.press({ key: 'auto-read' })
  await clock.settle()

  expect(s.jobs[0]?.state).toBe('playing')
  expect(await wave(ui)).toEqual({ label: '〰 SpeakIt (off)', isMoving: true })
  await $.turn.complete(reply('the next reply'))
  await clock.settle()
  expect(s.jobs).toHaveLength(1) // the next one waits for ▶
  await ui.unmount()
})

test('the terminal gets the same text chip', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start('terminal'))
  const ui = await $.ui.mount(HINT('terminal'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()

  expect((await ui.find({ key: 'auto-read' }))?.props.label).toBe('〰 SpeakIt')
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

test('the chip is dim when auto-read is off', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  expect((await ui.find({ key: 'auto-read' }))?.props.dimColor).toBe(false)
  await ui.press({ key: 'auto-read' })
  await clock.settle()
  expect((await ui.find({ key: 'auto-read' }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

test('a reply stopped while SayIt was starting it never waves', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  const held = s.holdSpeak()
  const replied1 = $.turn.complete(reply('starting'))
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
  await replied1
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

test('a session start (as on reload) stills a wave whose job SayIt no longer has', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('a reply'))
  await clock.settle()
  expect((await wave(ui)).isMoving).toBe(true)
  for (const j of s.jobs) j.state = 'completed' // it ended while the mod reloaded
  await $.session.start(start())
  await clock.settle()
  expect((await wave(ui)).isMoving).toBe(false)
  await ui.unmount()
})

// ── The player ────────────────────────────────────────────────────────────────────────────

const BACK = 'Back 10 seconds'
const AHEAD = 'Ahead 10 seconds'
const PAUSE = '\u23F8\uFE0E'
const PLAY = '\u25B6\uFE0E'

// Sentences start at characters 0, 20, 40 and 55: at 0, 2, 4 and 5.5 s in the fake's audio.
const STORY = 'The first sentence. The second is here. Third one now. And the end.'

type Node = { type: string; props?: Record<string, unknown>; children?: (Node & string)[] }
const props = async (ui: Mounted, key: string) => (await ui.find({ key }))?.props
const press = (ui: { press: (q: { key: string }) => Promise<unknown> }, key: string) => ui.press({ key })
const seeks = (s: ReturnType<typeof fake>) => s.ran.filter(r => sub(r) === 'seek').map(r => Number(r.argv.at(-1)))
const speaksWith = (s: ReturnType<typeof fake>) =>
  s.speaks().map(r => ({ rate: r.argv.includes('--rate') ? Number(r.argv[r.argv.indexOf('--rate') + 1]) : undefined, text: r.stdin }))
// The time reads "elapsed / total": the clock is handed both at each anchor and counts on itself
// between (tests/clock.test.tsx); these give what it was handed.
const times = async (ui: Mounted) => {
  const c = (await props(ui, 'clock')) as { props?: { elapsed: number; duration: number } } | undefined
  if (!c?.props) return undefined
  const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
  return [undefined, fmt(c.props.elapsed), fmt(Math.ceil(c.props.duration))] as const
}
const timeText = async (ui: Mounted) => (await times(ui))?.[1]
const totalText = async (ui: Mounted) => (await times(ui))?.[2]
// The bar's played share, in tenths, as the old ten-segment bar counted it.
// The bar is handed the clock's anchor and counts on from it as the clock does.
const lit = async (ui: Mounted) => {
  const bar = (await props(ui, 'scrub')) as { props?: { elapsed: number; duration: number } } | undefined
  return bar?.props && bar.props.duration > 0 ? Math.round((bar.props.elapsed / bar.props.duration) * 10) : 0
}
// A click on the bar at `tenths` of its width.
type ClientActs = {
  post: (data: unknown, scope?: { in: string }) => Promise<void>
  resize: (size: { columns: number; rows: number; in?: string }) => Promise<void>
  pointer: (e: { type: 'down'; x: number; y: number; button: 'left'; in?: string }) => Promise<void>
}
const acts = (ui: unknown) => ui as ClientActs
const scrub = (ui: unknown, tenths: number) => acts(ui).post({ seek: tenths / 10 }, { in: 'scrub' })

async function playing($: Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[0], on: TestOn, text = STORY, surface: 'desktop' | 'terminal' = 'desktop') {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start(surface))
  const ui = await $.ui.mount(HINT(surface))
  await $.turn.complete(reply(text))
  await clock.settle()
  return { clock, s, ui }
}

test('the player shows while the reply plays, with its controls, speed, bar and time, and goes after', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  expect(await props(ui, 'back')).toMatchObject({ label: BACK })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect(await props(ui, 'ahead')).toMatchObject({ label: AHEAD })
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  expect(await props(ui, 'scrub')).toMatchObject({ module: 'hooks/scrub.tsx' })
  expect(await timeText(ui)).toBe('0:00')
  expect(await totalText(ui)).toBe('0:07') // 6.8 s
  expect(await lit(ui)).toBe(0)

  // Between checks the band is left alone (the clock counts on by itself); a check that finds
  // SayIt elsewhere than the clock counted anchors it there.
  const clockAt = async () => ((await props(ui, 'clock')) as { props: { seq: number; isPlaying: boolean } }).props
  expect((await clockAt()).isPlaying).toBe(true)
  const anchored = (await clockAt()).seq
  await clock.advance(1_000)
  expect((await clockAt()).seq).toBe(anchored)
  s.audio.get('job-1')!.elapsed = 3.4
  await clock.advance(1_000)
  expect(await timeText(ui)).toBe('0:03')
  expect(await lit(ui)).toBe(5) // 3.4 of 6.8 s

  s.jobs[0]!.state = 'completed'
  await clock.advance(2_000)
  expect((await ui.find({ key: 'stop' }))?.props.dimColor).toBe(true) // the player is back to idle
  await ui.unmount()
})

test('pause and resume go to SayIt, and the button and wave follow', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.ran.at(-1)?.argv[1]).toBe('pause')
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  expect((await wave(ui)).isMoving).toBe(false)
  const at = await timeText(ui)
  await clock.advance(3_000)
  expect(await timeText(ui)).toBe(at) // the clock holds while paused
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })

  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.ran.at(-1)?.argv[1]).toBe('resume')
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect((await wave(ui)).isMoving).toBe(true)
  await ui.unmount()
})

// Long enough for 10 s skips: four stories, 27.2 s in the fake's audio.
const LONG = [STORY, STORY, STORY, STORY].join(' ')

test('10↻ skips ten seconds ahead and ↺10 ten back, never past either end', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  s.audio.get('job-1')!.generated = 27.2
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'ahead')
  await clock.settle()
  expect(r1(seeks(s).at(-1))).toBe(13)
  expect(await timeText(ui)).toBe('0:13') // shown at once
  await press(ui, 'back')
  await clock.settle()
  expect(r1(seeks(s).at(-1))).toBe(3)
  await press(ui, 'back')
  await clock.settle()
  expect(seeks(s).at(-1)).toBe(0) // not before the start
  await ui.unmount()
})

test('10↻ stops short of audio SayIt has not made yet', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  s.audio.get('job-1')!.generated = 8
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'ahead')
  await clock.settle()
  expect(r1(seeks(s).at(-1))).toBe(7.8)
  await ui.unmount()
})

test('a click on the bar seeks to that share of the reply; at its left end, to the start', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await scrub(ui, 5)
  await clock.settle()
  expect(r1(seeks(s).at(-1))).toBe(3.4)
  expect(await lit(ui)).toBe(5) // shown at once, before the next check
  await scrub(ui, 0)
  await clock.settle()
  expect(seeks(s).at(-1)).toBe(0)
  expect(await timeText(ui)).toBe('0:00')
  await ui.unmount()
})

test('the bar turns a click into a seek message at that share of its width', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await acts(ui).resize({ columns: 16, rows: 1, in: 'scrub' })
  await acts(ui).pointer({ type: 'down', x: 4, y: 0, button: 'left', in: 'scrub' }) // the middle of cell 4: 4.5 of 16
  await clock.settle()
  // The drawn bar (128 px) is centred in the 16 cells (about 144 px): 8/9 of a cell short each end.
  expect(r1(seeks(s).at(-1))).toBe(1.7) // (4.5 − 0.89) / (16 − 1.78) of 6.8 s
  await ui.unmount()
})

test('clicks count along the drawn bar, not its slot: its start is 0, and near its end is near the end', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await acts(ui).resize({ columns: 16, rows: 1, in: 'scrub' })
  await acts(ui).pointer({ type: 'down', x: 0, y: 0, button: 'left', in: 'scrub' }) // left of the drawn bar
  await clock.settle()
  expect(r1(seeks(s).at(-1))).toBe(0) // counted along the slot: 0.2
  await acts(ui).pointer({ type: 'down', x: 14, y: 0, button: 'left', in: 'scrub' })
  await clock.settle()
  expect(seeks(s).at(-1)).toBeGreaterThan(6.3) // along the slot: 6.2
  await ui.unmount()
})

test('a speed click shows at once, then re-speaks the rest from the word being spoken at that speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3 // in the second sentence
  await clock.advance(2_000)
  await press(ui, 'speed')
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  expect(s.speaks().length).toBe(1) // not yet: more clicks may come
  await clock.advance(600)

  // 3 s, and the 0.6 s the speed settled over, counted on: “here”, not back to “The”.
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(STORY.indexOf('here')) })
  expect(s.store.get('rate')).toBe(1.5)
  expect(s.jobs.find(j => j.id === 'job-1')?.state).toBe('canceled')
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  // The bar keeps the reply's own time: the new job starts at “here”, about 3.5 s in.
  expect(await timeText(ui)).toBe('0:03')
  await clock.advance(2_000)
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  await ui.unmount()
})

test('quick speed clicks re-speak once, at the last speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'speed')
  await clock.advance(200)
  await press(ui, 'speed')
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  await clock.advance(600)
  expect(speaksWith(s).slice(1)).toEqual([{ rate: 2, text: STORY.slice(STORY.indexOf('first')) }]) // 0.8 s in
  await ui.unmount()
})

test('the chosen speed carries to the next reply', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'speed')
  await clock.advance(600)
  await $.turn.complete(reply('Another reply.'))
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: 'Another reply.' })
  await ui.unmount()
})

test('restart after a speed change speaks the whole reply again at that speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 5 // third sentence
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(STORY.indexOf('And')) }) // 5.6 s in
  await scrub(ui, 0)
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  expect(await timeText(ui)).toBe('0:00')
  await ui.unmount()
})

test('a prompt while a speed is settling cancels it: nothing is re-spoken', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'speed')
  await $.prompt.submit(prompt('composer'))
  await clock.advance(1_000)
  expect(s.speaks().length).toBe(1)
  expect((await ui.find({ key: 'stop' }))?.props.dimColor).toBe(true) // the player is back to idle
  await ui.unmount()
})

test('the terminal gets the same player', async ($, on) => {
  const { ui } = await playing($, on, STORY, 'terminal')
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect(await props(ui, 'scrub')).toBeDefined()
  expect(await props(ui, 'back')).toMatchObject({ label: BACK })
  await ui.unmount()
})

// ── The player: what the first review round found ─────────────────────────────────────────

test('the old job’s follower cannot end the player while a re-speak starts', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // SayIt has the new job (the old one is canceled) but has not answered
  await clock.advance(2_000) // the old follower's check sees its job canceled
  held.open()
  await clock.settle()

  expect(s.jobs[0]).toEqual({ id: 'job-2', state: 'playing' })
  expect(s.stops().length).toBe(0)
  expect(await ui.find({ key: 'player' })).toBeDefined()
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  await ui.unmount()
})

test('two re-speaks in flight: the newer one speaks and nothing is stopped', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // the first re-speak waits on SayIt
  await press(ui, 'speed')
  await clock.advance(600) // the second goes through
  held.open()
  await clock.settle()

  expect(speaksWith(s).slice(1).map(x => x.rate)).toEqual([1.5, 2])
  expect(s.stops().length).toBe(0)
  expect(s.jobs[0]).toEqual({ id: 'job-3', state: 'playing' })
  await clock.advance(2_000)
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  await ui.unmount()
})

test('a re-speak SayIt refuses keeps the reply playing and shows its real speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.mode.speak = 'refuse'
  await press(ui, 'speed')
  await clock.advance(600)
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  s.audio.get('job-1')!.elapsed = 4
  await clock.advance(2_000)
  expect(await timeText(ui)).toBe('0:04') // still following job-1
  await ui.unmount()
})

test('a speed change while paused stays paused; ▶ plays on from this word at that speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3 // in “second”
  await clock.advance(2_000)
  await press(ui, 'play-pause')
  await clock.settle()
  const spoken = s.speaks().length
  await press(ui, 'speed')
  await clock.advance(600)
  expect(s.speaks().length).toBe(spoken) // nothing sent to SayIt while paused
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'paused' })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  await clock.advance(2_000)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  await press(ui, 'play-pause')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(STORY.indexOf('second')) })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('two speed changes in a row keep the reply’s own time', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3 // sentence 2, from 2 s
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  s.audio.get('job-2')!.elapsed = 1 // about 4.5 s into the reply, well short of what the clock counted
  await clock.advance(2_000)
  expect(await timeText(ui)).toBe('0:04') // anchored to SayIt's word, in the reply's own time
  await press(ui, 'speed')
  await clock.advance(600)
  expect(speaksWith(s).at(-1)).toEqual({ rate: 2, text: STORY.slice(STORY.indexOf('now.')) }) // + 0.6 s at 1.5×
  expect(await timeText(ui)).toBe('0:05')
  await ui.unmount()
})

test('a bar click before a re-spoken part speaks from that sentence, not from the start', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 5 // sentence 3, from 4 s
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  await scrub(ui, 3) // 2.04 s: sentence 2
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(20) })
  await ui.unmount()
})

test('↺10 at the start of a re-spoken part reaches into the reply before it', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3 // sentence 2, from 2 s
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  await press(ui, 'back')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  await ui.unmount()
})

test('a report on another job is not taken as ours', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await clock.advance(1_000)
  s.audio.get('job-1')!.title = 'Something else.'
  s.audio.get('job-1')!.elapsed = 6
  await clock.advance(1_000)
  expect(await timeText(ui)).toBe('0:00') // the other job's 0:06 is not taken
  await ui.unmount()
})

// ── The player: gaps the mutation round found ─────────────────────────────────────────────

test('the clock runs at the speed SayIt plays at', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.put('rate', 2)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  expect(((await props(ui, 'clock')) as { props: { rate: number } }).props.rate).toBe(2) // it counts 2 s a second
  await ui.unmount()
})

test('a pause SayIt refuses leaves the button as it was', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.jobs[0]!.state = 'queued' // nothing active: SayIt answers "Nothing is playing."
  await press(ui, 'play-pause')
  await clock.settle()
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('after a re-speak, the bar and its clicks count in the reply’s own time', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600) // the new job starts at “here”, about 3.55 s into the 6.8 s reply
  expect(await lit(ui)).toBe(5)
  await scrub(ui, 6) // 4.08 s into the reply: about 0.5 s into the new job
  await clock.settle()
  expect(Math.abs(seeks(s).at(-1)! - (4.08 - (35 / STORY.length) * 6.8))).toBeLessThan(0.15) // less the new job's start
  await ui.unmount()
})

test('the clock stops at the end of the reply', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 6.5
  await clock.advance(2_000)
  await clock.advance(1_000)
  expect(await timeText(ui)).toBe('0:06')
  expect(await lit(ui)).toBe(10)
  await ui.unmount()
})

test('a prompt during the speed settle saves no speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'speed')
  await $.prompt.submit(prompt('composer'))
  await clock.advance(1_000)
  expect(s.store.has('rate')).toBe(false)
  await ui.unmount()
})

test('a prompt while a re-speak starts stops the re-spoken job', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600)
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  held.open()
  await clock.settle()
  expect(s.jobs.find(j => j.id === 'job-2')?.state).toBe('canceled')
  expect((await ui.find({ key: 'stop' }))?.props.dimColor).toBe(true) // the player is back to idle
  await ui.unmount()
})

test('two speed changes, then restart: the whole reply at the last speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  await press(ui, 'speed')
  await clock.advance(600)
  await scrub(ui, 0)
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 2, text: STORY })
  await ui.unmount()
})

test('a seek stops short of audio SayIt has not made yet', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.generated = 3
  await clock.advance(2_000)
  await scrub(ui, 9)
  await clock.settle()
  expect(seeks(s).at(-1)).toBe(2.75)
  await ui.unmount()
})

test('the chip sits in the band above the prompt and leaves the hint line to the app; a survey takes the band', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const line = await $.ui.mount(HINT_LINE_DESKTOP)
  await clock.settle()
  expect(await line.find({ key: 'auto-read' })).toBeUndefined()
  const survey = await $.ui.mount(band('desktop', true))
  expect(await survey.find({ key: 'auto-read' })).toBeUndefined()
  const top = await $.ui.mount(band('desktop'))
  expect(await top.find({ key: 'auto-read' })).toBeDefined()
  await line.unmount()
  await survey.unmount()
  await top.unmount()
})

// ── The mark and the accent ─────────────────────────────────────────────────────────────────

test('on desktop the bubble mark leads a teal "SpeakIt", which keeps its place while a reply plays and the wave moves', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  const mark = async () => (await ui.find({ type: 'Svg' })) as unknown as { props: { source: string; alt: string } }
  const words = async () => /Speak<\/tspan><tspan[^>]*>It/.test((await mark()).props.source) ? 'SpeakIt' : undefined
  expect((await mark()).props.source).not.toContain('animation')
  expect((await mark()).props.source).toContain('font-weight="800" fill="#13A08F">It')
  expect(await words()).toBe('SpeakIt')

  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect((await mark()).props.source).toContain('animation')
  expect((await mark()).props.source).toContain('prefers-reduced-motion')
  expect((await mark()).props.alt).toBe('SpeakIt, reading aloud')
  expect(await words()).toBe('SpeakIt') // its place holds

  await press(ui, 'play-pause') // paused: the player stays, the wave stills
  expect((await mark()).props.source).not.toContain('animation')
  expect((await mark()).props.alt).toBe('SpeakIt')
  await press(ui, 'play-pause')
  expect((await mark()).props.source).toContain('animation')

  for (const j of s.jobs) j.state = 'completed'
  await clock.advance(2_000)
  await clock.settle()
  expect((await mark()).props.source).not.toContain('animation')
  expect(await words()).toBe('SpeakIt')
  await ui.unmount()
})

test('the terminal has no Svg: the 〰 glyph leads the teal words', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('terminal'))
  await clock.settle()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  const words = (await ui.find({ key: 'auto-read' })) as unknown as { children: { props: Record<string, unknown>; children: string[] }[] }
  expect(words.children[0]!.children.join('')).toBe('〰 SpeakIt')
  expect(words.children[0]!.props.color).toBe('#13A08F')
  await ui.unmount()
})

test('the turn’s hook waits for SayIt to take the reply, so a reload at turn end cannot lose it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const held = s.holdSpeak()
  let isDone = false
  const replied = $.turn.complete(reply('Read me before the reload.')).then(() => (isDone = true))
  await clock.settle()
  expect(isDone).toBe(false)
  held.open()
  await replied
  expect(s.speaks().length).toBe(1)
})

test('▶ replays the newest reply, not the first', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await ui.press({ key: 'auto-read' }) // off
  await $.turn.complete(reply('Alpha one.'))
  await $.turn.complete(reply('Beta two.'))
  await clock.settle()
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Beta two.')
  await ui.unmount()
})

test('a prompt while SayIt starts a replay stops it, auto-read off', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await ui.press({ key: 'auto-read' }) // off
  await $.turn.complete(reply('Once more.'))
  await clock.settle()
  const held = s.holdSpeak()
  const pressed = press(ui, 'play-pause')
  await clock.settle()
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  held.open()
  await pressed
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('canceled')
  expect((await ui.find({ key: 'stop' }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

test('two quick ▶ presses leave one replay speaking', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await ui.press({ key: 'auto-read' }) // off
  await $.turn.complete(reply('Twice pressed.'))
  await clock.settle()
  const held = s.holdSpeak()
  const first = press(ui, 'play-pause')
  await clock.settle()
  const second = press(ui, 'play-pause') // still idle: the first has not started
  held.open()
  await Promise.all([first, second])
  await clock.settle()
  expect(s.jobs.filter(j => j.state === 'playing' || j.state === 'queued').length).toBe(1)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('off, the chip’s words lose the teal', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  await ui.press({ key: 'auto-read' })
  const words = (await ui.find({ key: 'auto-read' })) as unknown as { children: ({ props: Record<string, unknown> } | string)[] }
  const child = words.children[0]!
  expect(typeof child === 'string' ? undefined : child.props?.color).toBeUndefined() // a Text with no style has no props
  await ui.unmount()
})

test('a survey holds the band even while a reply plays, and the reply plays on', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  const survey = await $.ui.mount(band('desktop', true))
  await clock.settle()
  expect(await survey.find({ key: 'play-pause' })).toBeUndefined()
  expect(await survey.find({ type: 'Svg' })).toBeUndefined()
  expect(s.stops().length).toBe(0)
  await survey.unmount()
  await ui.unmount()
})

test('idle, the player stays dim; its ▶ reads the last reply again, even with auto-read off', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  // Nothing read yet: every control dim, and ▶ does nothing.
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY, dimColor: true })
  expect(await props(ui, 'back')).toMatchObject({ dimColor: true })
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().length).toBe(0)

  await ui.press({ key: 'auto-read' }) // off
  await $.turn.complete(reply('**Here it is.** And more after.'))
  await clock.settle()
  expect(s.speaks().length).toBe(0)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY, dimColor: false })

  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().length).toBe(1)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect(await props(ui, 'back')).not.toMatchObject({ dimColor: true })
  await ui.unmount()
})

// After an app restart the band has no reply in hand: it reads the last one from the transcript.
const said = (role: 'user' | 'assistant', text: string, toolUses: unknown[] = []) => ({ role, text, toolUses }) as never

test('opened after a restart, ▶ reads the last answer from the transcript, and nothing plays by itself', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const asked: unknown[] = []
  on('session.messages', (_, e) => {
    asked.push(e)
    return {
      value: [
        said('user', 'first'),
        said('assistant', 'Old answer.'),
        said('user', 'second'),
        said('assistant', 'Let me look.', [{ id: 't', name: 'Read' }]),
        said('user', ''),
        said('assistant', 'Here it is.'),
        said('assistant', 'And the rest.'),
      ],
    }
  })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(asked).toHaveLength(1)
  expect(asked[0]).not.toHaveProperty('agentId') // the main conversation only
  expect(s.speaks()).toHaveLength(0) // ready, not playing
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY, dimColor: false })

  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Here it is.\n\nAnd the rest.')
  await ui.unmount()
})

test('on open, a session that ended mid-turn offers the last finished answer, not words before a tool call', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  on('session.messages', () => ({
    value: [
      said('user', 'first'),
      said('assistant', 'The finished answer.'),
      said('user', 'second'),
      said('assistant', 'Let me look.', [{ id: 't', name: 'Read' }]),
    ],
  }))
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('The finished answer.')
  await ui.unmount()
})

test('on open, turns that ended with only the no-words placeholder are passed over: ▶ reads the reply before them', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  on('session.messages', () => ({
    value: [
      said('user', 'first'),
      said('assistant', 'The real reply.'),
      said('user', '<task-notification>review done</task-notification>'),
      said('assistant', 'No response requested.'),
      said('user', '<task-notification>tests done</task-notification>'),
      said('assistant', 'No response requested.'),
    ],
  }))
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('The real reply.')
  await ui.unmount()
})

test('on open, a transcript with no answer, or one that cannot be read, leaves ▶ dim', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  let fail = false
  on('session.messages', () => {
    if (fail) throw new Error('gone')
    return { value: [said('user', 'hello')] }
  })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY, dimColor: true })
  fail = true
  await $.session.start(start())
  await clock.settle()
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY, dimColor: true })
  await ui.unmount()
})

test('a reload keeps the reply the band had: the transcript is not read again', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  let reads = 0
  on('session.messages', () => {
    reads += 1
    return { value: [said('assistant', 'From the transcript.')] }
  })
  s.put('autoRead', false)
  await $.session.start(start())
  await $.turn.complete(reply('Fresh answer.'))
  const before = reads
  await $.session.start(start()) // a reload
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(reads).toBe(before)
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Fresh answer.')
  await ui.unmount()
})

test('a reload mid-reply follows the same job again, so the player stays', async ($, on) => {
  const { clock, ui } = await playing($, on)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await $.session.start(start()) // what a reload of the mod raises
  await clock.settle()
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect(await ui.find({ key: 'speed' })).toBeDefined()
  await ui.unmount()
})

// ── Stable slots, stop, the drawn bar ───────────────────────────────────────────────────────

test('every slot is drawn idle and playing, so nothing moves; idle ones are disabled', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  const keys = ['auto-read', 'back', 'play-pause', 'stop', 'ahead', 'scrub', 'speed']
  for (const key of keys) expect(await ui.find({ key })).toBeDefined()
  for (const key of ['back', 'stop', 'ahead']) expect((await props(ui, key))?.dimColor).toBe(true)
  expect((await props(ui, 'speed'))?.dimColor).not.toBe(true) // speed is always yours to set
  await $.turn.complete(reply(STORY))
  await clock.settle()
  for (const key of keys) expect(await ui.find({ key })).toBeDefined()
  for (const key of ['back', 'stop', 'ahead', 'speed']) expect((await props(ui, key))?.dimColor).not.toBe(true)
  await ui.unmount()
})

test('■ stops the reading at once and the player goes idle, keeping the reply’s length', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'stop')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('canceled')
  expect((await props(ui, 'stop'))?.dimColor).toBe(true)
  expect(await totalText(ui)).toBe('0:07')
  expect(await timeText(ui)).toBe('0:00')
  await ui.unmount()
})

test('on, the bubble is teal with a white wave beside a two-tone SpeakIt; off, all grey and flat, same size', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  type SvgNode = { props: { source: string; width: number; height: number } }
  const mark = async () => ((await ui.find({ type: 'Svg' })) as unknown as SvgNode).props
  const onMark = await mark()
  expect(onMark.source).toContain('fill="#13A08F"')
  expect(onMark.source).toContain('stroke="#fff"')
  expect(onMark.source).toContain('font-weight="300" class="s">Speak') // light, in the text colour
  expect(onMark.source).toContain('font-weight="800" fill="#13A08F">It') // heavy, teal
  await ui.press({ key: 'auto-read' })
  const offMark = await mark()
  expect((await ui.find({ key: 'auto-read' }))?.props.dimColor).toBe(true)
  expect(offMark.source).toContain('M17 28h30') // the wave gone flat
  expect(offMark.source).not.toContain('#13A08F')
  expect([offMark.width, offMark.height]).toEqual([onMark.width, onMark.height]) // nothing moves
  await ui.unmount()
})

test('the speed sits in a slim outlined pill at 1×, filled at any other speed, one size throughout', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  type SvgNode = { props: { source: string; alt: string; width: number; height: number } }
  const pill = async () =>
    (await (ui as unknown as { findAll: (q: object) => Promise<SvgNode[]> }).findAll({ type: 'Svg' })).find(n => n.props.alt.startsWith('Speed'))!.props
  const one = await pill()
  expect(one.alt).toBe('Speed 1×')
  expect(one.source).toContain('fill="none" stroke=')
  await press(ui, 'speed')
  const faster = await pill()
  expect(faster.alt).toBe('Speed 1.5×')
  expect(faster.source).toContain('mask="url(#cut)"') // filled, the figure cut out
  expect([faster.width, faster.height]).toEqual([one.width, one.height])
  await ui.unmount()
})

test('the drawn bar glides over the time left and is re-anchored only on drift, pause or seek', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  type SvgNode = { props: { source: string; alt: string } }
  const source = async () =>
    ((await (ui as unknown as { findAll: (q: object) => Promise<SvgNode[]> }).findAll({ type: 'Svg' })).find(n => n.props.alt === 'Progress'))!
  const seqOf = async () => /data-seq="(\d+)"/.exec((await source()).props.source)?.[1]
  expect((await source()).props.source).toMatch(/animation:g 6\.[0-9]+s linear/) // the ~6.8 s left
  const first = await seqOf()
  s.audio.get('job-1')!.elapsed = 2 // what the local clock predicts: no new anchor
  await clock.advance(2_000)
  expect(await seqOf()).toBe(first)
  s.audio.get('job-1')!.elapsed = 5 // SayIt jumped: re-anchored
  await clock.advance(2_000)
  expect(await seqOf()).not.toBe(first)
  await press(ui, 'play-pause') // paused: still, no animation
  expect((await source()).props.source).not.toContain('animation')
  await ui.unmount()
})

test('idle, a speed click sets the speed the next reply starts at', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  await press(ui, 'speed')
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  expect(s.speaks()).toHaveLength(0) // nothing to re-speak
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  await ui.unmount()
})


// ── The anchor: what the time really shows ────────────────────────────────────────────────
// The time and the bar count on by themselves from an anchor, on the surface's frame clock, so
// these read what the clock Client draws and move both clocks: SayIt's and the surface's.

type Live = Mounted & { advance: (ms: number) => Promise<void> }
/** What the clock Client draws now: "m:ss / m:ss". */
const shown = async (ui: Mounted) => (await (ui as unknown as { find: (q: object) => Promise<{ text: string } | undefined> }).find({ type: 'Text', in: 'clock' }))?.text
/** The clock's anchor, as the band hands it. */
const anchorOf = async (ui: Mounted) => ((await props(ui, 'clock')) as { props: { elapsed: number; rate: number; isPlaying: boolean; seq: number } }).props
/** `seconds` go by, a second at a time: SayIt plays on at `rate` (unless `job` is undefined), the surface's clock ticks. */
async function play(clock: { advance: (ms: number) => Promise<void> }, s: ReturnType<typeof fake>, ui: Mounted, job: string | undefined, seconds: number, rate = 1) {
  for (let i = 0; i < seconds; i++) {
    if (job) s.audio.get(job)!.elapsed += rate
    await clock.advance(1_000)
    await (ui as Live).advance(1_000)
  }
}

test('steady playback writes nothing to the band between checks, and the time still moves', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  const before = JSON.stringify(await ui.drawn())
  await play(clock, s, ui, 'job-1', 6)
  expect(JSON.stringify(await ui.drawn())).toBe(before) // the same tree: no player or bar write
  expect(await shown(ui)).toBe('0:06 / 0:28')
  await ui.unmount()
})

test('after a speed change the time goes on from the new part, at the new speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  await play(clock, s, ui, 'job-1', 4) // 4 s in, steadily: the clock counted 4 ticks
  const seq = (await anchorOf(ui)).seq
  await press(ui, 'speed')
  await clock.advance(600) // re-spoken from the word at ~4.6 s: “now.”, 4 s in
  const a = await anchorOf(ui)
  expect(a.seq).not.toBe(seq) // anchored anew
  expect(a.rate).toBe(1.5)
  expect(await shown(ui)).toBe('0:04 / 0:28') // not 4 s plus the old 4 ticks at 1.5×
  await play(clock, s, ui, 'job-2', 2, 1.5)
  expect(await shown(ui)).toBe('0:07 / 0:28')
  await ui.unmount()
})

test('a re-speak SayIt refuses keeps the time counting on the job that goes on', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  await play(clock, s, ui, 'job-1', 4)
  s.mode.speak = 'refuse'
  const seq = (await anchorOf(ui)).seq
  await press(ui, 'speed')
  await clock.advance(600)
  s.audio.get('job-1')!.elapsed += 0.6
  expect((await anchorOf(ui)).seq).not.toBe(seq)
  expect(await shown(ui)).toBe('0:04 / 0:28') // where it was, not back at 0:00
  await play(clock, s, ui, 'job-1', 4)
  expect(await shown(ui)).toBe('0:08 / 0:28')
  await ui.unmount()
})

test('pause, seek and resume each anchor the clock anew, held or running from the right place', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  s.audio.get('job-1')!.generated = 27.2
  await play(clock, s, ui, 'job-1', 4)
  let seq = (await anchorOf(ui)).seq
  await press(ui, 'play-pause')
  await clock.settle()
  let a = await anchorOf(ui)
  expect([a.seq !== seq, a.isPlaying, Math.floor(a.elapsed)]).toEqual([true, false, 4])
  await play(clock, s, ui, undefined, 30) // a long pause: the time holds
  expect(await shown(ui)).toBe('0:04 / 0:28')

  seq = a.seq
  await press(ui, 'ahead')
  await clock.settle()
  a = await anchorOf(ui)
  expect([a.seq !== seq, a.isPlaying, Math.floor(a.elapsed)]).toEqual([true, false, 14]) // from 4 s, not 34
  expect(r1(seeks(s).at(-1))).toBe(14)

  seq = a.seq
  await press(ui, 'play-pause')
  await clock.settle()
  a = await anchorOf(ui)
  expect([a.seq !== seq, a.isPlaying, Math.floor(a.elapsed)]).toEqual([true, true, 14])
  await play(clock, s, ui, 'job-1', 2)
  expect(await shown(ui)).toBe('0:16 / 0:28')
  await ui.unmount()
})

test('a pause that SayIt reports on a job not ours to read still holds the time', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  await play(clock, s, ui, 'job-1', 2)
  s.audio.get('job-1')!.title = 'Something else.' // its report no longer reads as ours
  s.jobs[0]!.state = 'paused' // paused elsewhere
  await play(clock, s, ui, undefined, 2)
  const a = await anchorOf(ui)
  expect(a.isPlaying).toBe(false)
  const at = await shown(ui)
  await play(clock, s, ui, undefined, 5)
  expect(await shown(ui)).toBe(at)
  await ui.unmount()
})

test('the terminal bar moves on by itself during steady playback', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG, 'terminal')
  await acts(ui).resize({ columns: 16, rows: 1, in: 'scrub' })
  const played = async () => {
    const cells = await (ui as unknown as { findAll: (q: object) => Promise<{ props: { width: number; backgroundColor?: string } }[]> }).findAll({ type: 'Box', in: 'scrub' })
    return cells.find(c => c.props.backgroundColor === '#13A08F')?.props.width ?? 0
  }
  expect(await played()).toBe(0)
  const before = JSON.stringify(await ui.drawn())
  await play(clock, s, ui, 'job-1', 14) // about half of 27.2 s
  expect(JSON.stringify(await ui.drawn())).toBe(before) // no band write
  expect(await played()).toBe(8) // 14 / 27.2 of 16 cells
  await ui.unmount()
})

// ── A speed or seek chosen while paused ───────────────────────────────────────────────────

/** Plays STORY to 3 s, pauses, and lets nothing else happen. */
async function pausedAt3($: Parameters<typeof playing>[0], on: TestOn, text = STORY) {
  const ctx = await playing($, on, text)
  ctx.s.audio.get('job-1')!.elapsed = 3 // in “second”
  await ctx.clock.advance(2_000)
  await press(ctx.ui, 'play-pause')
  await ctx.clock.settle()
  return ctx
}

test('paused, cycling the speed back to the one it plays at: ▶ just resumes, at that speed', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  for (const label of ['1.5×', '2×', '1×']) {
    await press(ui, 'speed')
    await clock.advance(600)
    expect(await props(ui, 'speed')).toMatchObject({ label })
  }
  const spoken = s.speaks().length
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().length).toBe(spoken) // no new reading at 2×
  expect(s.ran.at(-1)?.argv[1]).toBe('resume')
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('paused with a speed chosen, a seek back sends nothing; ▶ reads from there at that speed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600) // job-2 from “here”, ~3.5 s into the reply
  await press(ui, 'play-pause')
  await clock.settle()
  await press(ui, 'speed')
  await clock.advance(600) // 2×, waiting for ▶
  const spoken = s.speaks().length
  await press(ui, 'back') // to the start: before the part SayIt holds
  await clock.settle()
  expect(s.speaks().length).toBe(spoken) // nothing sent while paused
  expect(s.jobs[0]).toEqual({ id: 'job-2', state: 'paused' })
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  expect(await timeText(ui)).toBe('0:00')
  await press(ui, 'play-pause')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 2, text: STORY })
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('paused, a seek back with no speed chosen re-speaks on ▶ at the speed it played at', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  await press(ui, 'play-pause')
  await clock.settle()
  const spoken = s.speaks().length
  await scrub(ui, 0)
  await clock.settle()
  expect(s.speaks().length).toBe(spoken)
  await press(ui, 'play-pause')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  await ui.unmount()
})

test('▶ with a speed chosen while paused, which SayIt refuses, resumes the reading at its own speed', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600)
  s.mode.speak = 'refuse'
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.ran.filter(r => r.argv[1] === 'resume')).toHaveLength(1)
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'playing' })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  await clock.advance(2_000)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  await ui.unmount()
})

test('after ▶ applies a speed chosen in a long pause, ±10 and ⏸ count from the new reading', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on, LONG)
  await play(clock, s, ui, undefined, 60) // a minute paused
  await press(ui, 'speed')
  await clock.advance(600)
  await press(ui, 'play-pause')
  await clock.settle() // job-2 from “second”, 2.4 s into the reply
  const a = await anchorOf(ui)
  expect([a.isPlaying, a.rate, r1(a.elapsed)]).toEqual([true, 1.5, 2.4])
  await press(ui, 'ahead')
  await clock.settle()
  expect(r1(seeks(s).at(-1))).toBe(10) // 10 s into job-2, not the minute paused counted on
  await press(ui, 'play-pause')
  await clock.settle()
  expect(await timeText(ui)).toBe('0:12')
  await ui.unmount()
})

test('■ while a speed settles: idle shows the speed ▶ will really play at', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  await press(ui, 'speed') // 1.5×, not applied yet
  await press(ui, 'stop')
  await clock.advance(1_000)
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  await press(ui, 'play-pause')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: undefined, text: STORY })
  await ui.unmount()
})

test('a pause pressed while a re-speak starts holds for the new reading', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // SayIt starts job-2; its answer is held
  await press(ui, 'play-pause')
  held.open()
  await clock.settle()
  expect(s.jobs[0]).toEqual({ id: 'job-2', state: 'paused' })
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  expect(((await props(ui, 'clock')) as { props: { isPlaying: boolean } }).props.isPlaying).toBe(false)
  await ui.unmount()
})

// ── A band drawn anew mid-reply ───────────────────────────────────────────────────────────

test('a band dropped and drawn again mid-reply shows the real time', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  await play(clock, s, ui, 'job-1', 10)
  expect(await shown(ui)).toBe('0:10 / 0:28')
  await ui.unmount()
  const again = await $.ui.mount(HINT('desktop'))
  expect(await shown(again)).toBe('0:10 / 0:28')
  await play(clock, s, again, 'job-1', 4)
  expect(await shown(again)).toBe('0:14 / 0:28')
  await again.unmount()
})

test('a band held by a survey, then given back, shows the real time and bar', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  await play(clock, s, ui, 'job-1', 4)
  await ui.redraw((band('desktop', true) as { props: never }).props)
  await play(clock, s, ui, 'job-1', 8)
  await ui.redraw((band('desktop', false) as { props: never }).props)
  expect(await shown(ui)).toBe('0:12 / 0:28')
  type SvgNode = { props: { source: string; alt: string } }
  const bar = (await (ui as unknown as { findAll: (q: object) => Promise<SvgNode[]> }).findAll({ type: 'Svg' })).find(n => n.props.alt === 'Progress')!
  expect(bar.props.source).toMatch(/translateX\(-71\.[0-9]px\)/) // 12 of 27.2 s filled: 56% of 128 px
  await play(clock, s, ui, 'job-1', 6)
  expect(await shown(ui)).toBe('0:18 / 0:28')
  await ui.unmount()
})

test('a terminal bar drawn anew mid-reply shows where the reply is', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG, 'terminal')
  await play(clock, s, ui, 'job-1', 14)
  await ui.unmount()
  const again = await $.ui.mount(HINT('terminal'))
  await acts(again).resize({ columns: 16, rows: 1, in: 'scrub' })
  const cells = await (again as unknown as { findAll: (q: object) => Promise<{ props: { width: number; backgroundColor?: string } }[]> }).findAll({ type: 'Box', in: 'scrub' })
  expect(cells.find(c => c.props.backgroundColor === '#13A08F')?.props.width ?? 0).toBe(8)
  await again.unmount()
})

test('after a reload mid-reply the time counts on', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  await play(clock, s, ui, 'job-1', 4)
  await $.session.start(start())
  await clock.settle()
  await play(clock, s, ui, 'job-1', 4)
  expect(await shown(ui)).toBe('0:08 / 0:28')
  await ui.unmount()
})

test('an anchor set just before a tick of the surface does not run the time a second ahead', async ($, on) => {
  const { clock, s, ui } = await playing($, on, LONG)
  s.audio.get('job-1')!.generated = 27.2
  await (ui as unknown as Live).advance(900) // the surface's next whole second is 100 ms away
  await press(ui, 'ahead') // anchored at 10 s
  await clock.settle()
  s.audio.get('job-1')!.elapsed = 10
  await clock.advance(200)
  await (ui as unknown as Live).advance(200)
  expect(await shown(ui)).toBe('0:10 / 0:28')
  await press(ui, 'play-pause')
  await clock.settle()
  expect(await shown(ui)).toBe('0:10 / 0:28')
  await ui.unmount()
})

// ── Acts that land while ▶ or a speed starts a new reading ────────────────────────────────

test('paused, a seek back holds its time through the checks, and ▶ reads from there', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600) // job-2 from “here”
  await press(ui, 'play-pause')
  await clock.settle()
  await scrub(ui, 0)
  await clock.settle()
  await clock.advance(6_000) // three checks find SayIt's job paused at its own place
  expect(await timeText(ui)).toBe('0:00')
  await press(ui, 'play-pause')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  await ui.unmount()
})

test('⏸ while ▶ starts a new reading that SayIt refuses: it stays paused', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600)
  s.mode.speak = 'refuse'
  const held = s.holdSpeak()
  const resuming = press(ui, 'play-pause')
  await clock.settle()
  await press(ui, 'play-pause') // ⏸ while SayIt answers
  held.open()
  await resuming
  await clock.settle()
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'paused' })
  expect(s.ran.filter(r => r.argv[1] === 'resume')).toHaveLength(0)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  await ui.unmount()
})

test('▶ right after a speed click reads on at that speed, saved, with nothing left to settle', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600) // job-2 at 1.5×
  await press(ui, 'play-pause')
  await clock.settle()
  await scrub(ui, 0)
  await clock.settle()
  await press(ui, 'speed') // 2×, still settling
  await press(ui, 'play-pause')
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 2, text: STORY })
  const spoken = s.speaks().length
  await clock.advance(1_000)
  expect(s.speaks().length).toBe(spoken)
  expect(s.store.get('rate')).toBe(2)
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  await ui.unmount()
})

test('■ while ▶ starts a new reading stops that reading too', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600)
  const held = s.holdSpeak()
  const resuming = press(ui, 'play-pause')
  await clock.settle()
  await press(ui, 'stop')
  held.open()
  await resuming
  await clock.settle()
  expect(s.jobs.find(j => j.id === 'job-2')?.state).toBe('canceled')
  expect((await props(ui, 'stop'))?.dimColor).toBe(true)
  await ui.unmount()
})

test('■ while a speed change starts a new reading stops that reading too', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // SayIt starts job-2; its answer is held
  await press(ui, 'stop')
  held.open()
  await clock.settle()
  expect(s.jobs.find(j => j.id === 'job-2')?.state).toBe('canceled')
  expect((await props(ui, 'stop'))?.dimColor).toBe(true)
  await ui.unmount()
})

// ── Seeks, speeds and starts that overlap a re-speak ───────────────────────────────────────

test('a bar click while a speed change starts a new reading lands where it was clicked', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // SayIt starts job-2 from “here”; its answer is held
  await scrub(ui, 2) // ~1.4 s: in the first sentence, before the new part
  held.open()
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(STORY.indexOf('sentence')) }) // the clicked word
  expect(seeks(s)).toEqual([])
  await ui.unmount()
})

test('a bar click while ▶ starts a new reading at a chosen speed lands where it was clicked', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600) // 1.5×, waiting for ▶
  const held = s.holdSpeak()
  const resuming = press(ui, 'play-pause')
  await clock.settle()
  await scrub(ui, 2)
  held.open()
  await resuming
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(STORY.indexOf('sentence')) }) // the clicked word
  expect(seeks(s)).toEqual([])
  await ui.unmount()
})

test('paused with a speed chosen, then resumed in SayIt itself: the label and ⏸▶ keep the real speed', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600) // 1.5×, waiting for ▶
  s.jobs.find(j => j.id === 'job-1')!.state = 'playing' // resumed from SayIt's own controls
  await clock.advance(2_000)
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  const spoken = s.speaks().length
  await press(ui, 'play-pause')
  await clock.settle()
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().length).toBe(spoken)
  expect(s.ran.at(-1)?.argv[1]).toBe('resume')
  await ui.unmount()
})

test('▶ with a chosen speed that SayIt refuses keeps the speed that really plays, saved and shown idle', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600)
  s.mode.speak = 'refuse'
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.store.get('rate') ?? 1).toBe(1)
  await press(ui, 'stop')
  await clock.settle()
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  await ui.unmount()
})

test('■ while a re-speak pauses its new reading: the player does not come back', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600)
  await press(ui, 'play-pause') // ⏸ while SayIt starts job-2: it must be paused once taken
  const pausing = s.holdCommand('pause')
  held.open()
  await clock.settle()
  await press(ui, 'stop')
  const checks = s.ran.length
  pausing.open()
  await clock.settle()
  expect(s.ran.slice(checks).filter(r => r.argv[1] === 'status')).toEqual([])
  expect((await props(ui, 'stop'))?.dimColor).toBe(true)
  await ui.unmount()
})

test('paused after a seek back, a ▶ SayIt refuses shows where the reading really resumes', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600) // job-2 from “here”, 3.4 s into the reply
  s.audio.get('job-2')!.elapsed = 1
  await clock.advance(1_000) // 1 s into job-2: about 4.4 s into the reply
  await press(ui, 'play-pause')
  await clock.settle()
  const pausedAt = await timeText(ui)
  await scrub(ui, 0)
  await clock.settle()
  expect(await timeText(ui)).toBe('0:00')
  s.mode.speak = 'refuse'
  const report = s.holdCommand('status') // until SayIt's next report, the player's own write shows
  await press(ui, 'play-pause')
  await clock.settle()
  expect(await timeText(ui)).toBe(pausedAt) // SayIt resumes job-2 where it was paused
  report.open()
  await clock.settle()
  expect(await timeText(ui)).toBe('0:04') // SayIt's own report: 1 s into job-2, 3.4 s in
  await ui.unmount()
})

test('a re-speak SayIt takes late cannot cancel a newer reply', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeakBeforeStart()
  await press(ui, 'speed')
  await clock.advance(600) // the re-speak waits before SayIt takes it
  const replied = $.turn.complete(reply('A newer reply.')) // its hook waits for SayIt to take it
  await clock.settle()
  held.open()
  await replied
  await clock.settle()
  const newer = [...s.audio].find(([, a]) => a.text === 'A newer reply.')?.[0]
  expect(s.jobs.find(j => j.id === newer)?.state).toBe('playing')
  expect(s.jobs.filter(j => j.state === 'playing' || j.state === 'paused')).toHaveLength(1)
  expect(await ui.find({ key: 'player' })).toBeDefined()
  await ui.unmount()
})

test('after a reload inside a re-spoken part, a seek before it speaks the earlier text', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  await clock.settle()
  await $.session.start(start()) // a reload of the mod
  await clock.settle()
  const before = s.speaks().length
  await scrub(ui, 1)
  await clock.settle()
  expect(s.speaks().length).toBe(before + 1)
  expect(speaksWith(s).at(-1)?.text).toBe(STORY.slice(STORY.indexOf('first'))) // the clicked word
  await ui.unmount()
})

test('a bar click while a re-speak SayIt refuses is starting seeks the reading that goes on', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  s.mode.speak = 'refuse'
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600)
  await scrub(ui, 5) // 3.35 s, inside the part job-1 holds
  held.open()
  await clock.settle()
  expect(seeks(s)).toEqual([3.35])
  expect(s.jobs[0]).toEqual({ id: 'job-1', state: 'playing' })
  expect(await timeText(ui)).toBe('0:03')
  expect(await props(ui, 'speed')).toMatchObject({ label: '1×' })
  await ui.unmount()
})

test('after a reload inside a re-spoken part, ↺10 reaches back into the reply before it', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(600)
  await clock.settle()
  await $.session.start(start())
  await clock.settle()
  await press(ui, 'back') // from about 3.5 s to the start
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  await ui.unmount()
})

test('a bar click after SayIt answers a re-speak, before its reading is followed, is not lost', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600)
  const store = s.holdStore()
  held.open()
  await clock.settle() // the re-speak has its job and waits to record it
  await scrub(ui, 0)
  store.open()
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  expect(seeks(s)).toEqual([])
  await ui.unmount()
})

test('a reply that stays silent (auto-read off) does not drop a re-speak waiting its turn', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // 1.5× in flight
  await press(ui, 'speed')
  await clock.advance(600) // 2× waits its turn
  s.put('autoRead', false)
  const replied = $.turn.complete(reply('Quiet reply.'))
  await clock.settle()
  held.open()
  await replied
  await clock.settle()
  expect(speaksWith(s).slice(1).map(x => x.rate)).toEqual([1.5, 2])
  expect(s.speaks().some(r => r.stdin === 'Quiet reply.')).toBe(false)
  expect(await props(ui, 'speed')).toMatchObject({ label: '2×' })
  await ui.unmount()
})

test('⏸ and a bar click while a re-speak starts: it reads from the click, paused', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600)
  await press(ui, 'play-pause')
  await scrub(ui, 2)
  held.open()
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY.slice(STORY.indexOf('sentence')) })
  expect(s.jobs[0]?.state).toBe('paused')
  expect(s.jobs.filter(j => j.state === 'playing' || j.state === 'paused')).toHaveLength(1)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  await ui.unmount()
})

test('a bar click while ▶ starts a reading SayIt refuses: the time shows the click', async ($, on) => {
  const { clock, s, ui } = await pausedAt3($, on)
  await press(ui, 'speed')
  await clock.advance(600)
  s.mode.speak = 'refuse'
  const held = s.holdSpeak()
  const resuming = press(ui, 'play-pause')
  await clock.settle()
  await scrub(ui, 2) // 1.34 s: inside job-1's part, so SayIt is sought there
  const report = s.holdCommand('status')
  held.open()
  await resuming
  await clock.settle()
  expect(seeks(s)).toEqual([1.34])
  expect(await timeText(ui)).toBe('0:01')
  report.open()
  await ui.unmount()
})

test('a reload while SayIt answers a re-speak follows the reading it started', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const held = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600)
  await $.session.start(start()) // a reload of the mod
  held.open()
  await clock.settle()
  await clock.advance(1_000) // the new load looks again a tick later
  expect(s.jobs.find(j => j.state === 'playing')?.id).toBe('job-2')
  expect((await props(ui, 'stop'))?.dimColor).not.toBe(true)
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  await ui.unmount()
})

test('a speed change SayIt refuses, queued behind one it took, follows the one it took', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const first = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // 1.5× in flight: SayIt takes it
  await press(ui, 'speed')
  await clock.advance(600) // 2× waits its turn, then SayIt refuses it
  s.mode.speak = 'refuse'
  first.open()
  await clock.settle()
  expect(s.jobs.find(j => j.state === 'playing')?.id).toBe('job-2')
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  await clock.advance(2_000)
  expect((await props(ui, 'stop'))?.dimColor).not.toBe(true)
  await ui.unmount()
})

test('a held seek whose re-speak SayIt refuses, after it took an earlier one, follows that one', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const first = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // job-2 starts; its answer is held
  await press(ui, 'speed')
  await clock.advance(600) // a second re-speak waits behind it
  await scrub(ui, 0) // before job-2's part: a re-speak again
  s.mode.speak = 'refuse'
  first.open()
  await clock.settle()
  await clock.advance(2_000)
  expect(s.jobs.find(j => j.id === 'job-2')?.state).toBe('playing')
  expect((await props(ui, 'stop'))?.dimColor).not.toBe(true)
  await ui.unmount()
})

test('after a reload, the job adopted first cannot end the player of the re-speak that replaced it', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const beforeStart = s.holdSpeakBeforeStart()
  await press(ui, 'speed')
  await clock.advance(600) // job-1 still plays; SayIt has not taken job-2
  await $.session.start(start())
  await clock.settle() // the reload adopts job-1
  beforeStart.open()
  await clock.settle() // job-2 replaces job-1 and is recorded
  await clock.advance(2_000) // job-1's follower sees it ended
  expect(s.jobs.find(j => j.id === 'job-2')?.state).toBe('playing')
  expect((await props(ui, 'stop'))?.dimColor).not.toBe(true)
  expect(await props(ui, 'speed')).toMatchObject({ label: '1.5×' })
  await ui.unmount()
})

test('a re-speak dropped for a reply SayIt then refuses: the job SayIt took is still followed', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  const first = s.holdSpeak()
  await press(ui, 'speed')
  await clock.advance(600) // 1.5× in flight
  await press(ui, 'speed')
  await clock.advance(600) // 2× waits its turn
  const replied = $.turn.complete(reply('Another one.')) // drops the 2×, then SayIt refuses it
  await clock.settle()
  s.mode.speak = 'refuse'
  first.open()
  await replied
  await clock.settle()
  expect(s.jobs.find(j => j.state === 'playing')?.id).toBe('job-2')
  expect((await props(ui, 'stop'))?.dimColor).not.toBe(true)
  s.jobs[0]!.state = 'completed'
  await clock.advance(3_000)
  expect((await props(ui, 'stop'))?.dimColor).toBe(true) // followed, so its end is seen
  await ui.unmount()
})

test('a bar click while a re-speak checks for prompts lands where it was clicked', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  const store = s.holdStore()
  await clock.advance(600) // the settle starts the re-speak, which waits on the store
  await scrub(ui, 0)
  store.open()
  await clock.settle()
  expect(speaksWith(s).at(-1)).toEqual({ rate: 1.5, text: STORY })
  await ui.unmount()
})

test('a speed change that waits on the store cannot take over from a newer reply', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  s.audio.get('job-1')!.elapsed = 3
  await clock.advance(2_000)
  await press(ui, 'speed')
  await clock.advance(400)
  const store = s.holdStore()
  await clock.advance(200) // the settle starts the re-speak, which waits on the store
  const replied = $.turn.complete(reply('A newer reply.'))
  await clock.settle()
  store.open()
  await replied
  await clock.settle()
  const live = s.jobs.filter(j => j.state === 'playing' || j.state === 'paused')
  expect(live).toHaveLength(1)
  expect(s.audio.get(live[0]!.id)?.text).toBe('A newer reply.') // the newer reply wins
  expect(s.speaks().at(-1)?.stdin).toBe('A newer reply.')
  await ui.unmount()
})

// ── The ⌃⌥P key ────────────────────────────────────────────────────────────────────────────

const RAW = '\u0000raw:'

/** The key helper the mod starts: the test makes it say `ready`, `press`, `taken`, or end. */
function keyHelper(on: TestOn) {
  const spawns: (readonly string[])[] = []
  const queue: (string | null)[] = []
  let wake: (() => void) | undefined
  on('process.spawn', async function* (_, e, next) {
    if (e.argv[1] === 'mic') return yield* next(e) // the mic watch is another helper (micWatcher)
    spawns.push(e.argv)
    for (;;) {
      if (queue.length === 0) await new Promise<void>(r => (wake = r))
      const word = queue.shift()
      if (word === null || word === undefined) return { value: { code: 0, signal: null } }
      yield { stream: 'stdout' as const, text: word.startsWith(RAW) ? word.slice(RAW.length) : `${word}\n` }
    }
  })
  const send = (word: string | null) => {
    queue.push(word)
    wake?.()
    wake = undefined
  }
  return { spawns, say: (word: string) => send(word), raw: (text: string) => send(RAW + text), end: () => send(null) }
}

/** The helper's mic watch: the test says when an app turns the mic on. `running` counts those not ended. */
function micWatcher(on: TestOn, first = 'ready off') {
  const m = { started: 0, running: 0, say: (_: string) => {} }
  on('process.spawn', async function* (_, e, next) {
    if (e.argv[1] !== 'mic') return yield* next(e)
    m.started++
    m.running++
    const queue = [first]
    let wake: (() => void) | undefined
    m.say = line => {
      queue.push(line)
      wake?.()
    }
    const ended = new Promise<void>(r => next.signal.addEventListener('abort', () => r(), { once: true }))
    try {
      while (!next.signal.aborted) {
        const line = queue.shift()
        if (line !== undefined) yield { stream: 'stdout' as const, text: `${line}\n` }
        else await Promise.race([new Promise<void>(r => (wake = r)), ended])
      }
      return { value: { code: null, signal: 'SIGTERM' } }
    } finally {
      m.running--
    }
  })
  return m
}

/** The bar says its session is on screen, as its Client does when drawn or its window is focused. */
const onScreen = (ui: unknown) => acts(ui).post({ shown: true }, { in: 'scrub' })

test('the session on screen starts the key helper once, from the mod’s own folder', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  await onScreen(ui) // its window focused again: the helper still runs
  await clock.settle()
  expect(keys.spawns).toHaveLength(1)
  expect(keys.spawns[0]?.[0]).toMatch(/\/helper\/speakit-helper$/)
  await ui.unmount()
})

test('⌃⌥P pauses the reply playing, and resumes it', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, s, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  keys.say('ready')
  keys.say('press')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  keys.say('press')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('playing')
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('⌃⌥P with nothing playing reads the last reply, even with auto-read off', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  const s = fake(on)
  s.put('autoRead', false)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks()).toHaveLength(0)
  await onScreen(ui)
  await clock.settle()
  keys.say('press')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await ui.unmount()
})

test('⌃⌥P while another session reads only silences it; a second press reads this session’s last reply', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  const s = fake(on)
  s.put('autoRead', false)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await onScreen(ui)
  await clock.settle()
  s.jobs.push({ id: 'other-session-job', state: 'playing' }) // the session you moved away from
  s.put('readingJobs', ['other-session-job'])
  keys.say('press')
  await clock.settle()
  expect(s.jobs.find(j => j.id === 'other-session-job')?.state).toBe('canceled')
  expect(s.speaks()).toHaveLength(0)
  keys.say('press')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  await ui.unmount()
})

test('⌃⌥P with another session’s reply paused reads this session’s last reply', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  const s = fake(on)
  s.put('autoRead', false)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await onScreen(ui)
  await clock.settle()
  s.jobs.push({ id: 'other-session-job', state: 'paused' })
  s.put('readingJobs', ['other-session-job'])
  keys.say('press')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  await ui.unmount()
})

test('while a reply plays, keys.global names this session’s Claude, so ⌃⌥P works from any app; the reply ending takes it away', async ($, on) => {
  const files = disk(on)
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '4242' } }))
  on('fs.remove', (_, e) => (files.written.delete(e.path), { value: undefined }))
  const GLOBAL = '/Users/me/.claude/speakit/keys.global'
  const { clock, ui } = await playing($, on)
  await clock.settle()
  expect(files.written.get(GLOBAL)).toBe('4242\n')
  await $.prompt.submit(prompt('composer')) // a prompt stops the reading
  await clock.settle()
  expect(files.written.has(GLOBAL)).toBe(false)
  await ui.unmount()
})

test('a session whose reply ends leaves keys.global alone when another session named itself since', async ($, on) => {
  const files = disk(on)
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '4242' } }))
  on('fs.remove', (_, e) => (files.written.delete(e.path), { value: undefined }))
  const GLOBAL = '/Users/me/.claude/speakit/keys.global'
  const { clock, ui } = await playing($, on)
  await clock.settle()
  files.written.set(GLOBAL, '777\n') // another session's reply started
  await $.prompt.submit(prompt('composer'))
  await clock.settle()
  expect(files.written.get(GLOBAL)).toBe('777\n')
  await ui.unmount()
})

test('⌃⌥P before any reply does nothing', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await onScreen(ui)
  await clock.settle()
  keys.say('press')
  await clock.settle()
  expect(s.speaks()).toHaveLength(0)
  expect(s.said).toEqual([])
  await ui.unmount()
})

test('another app holding ⌃⌥P gets one quiet notice', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, s, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  keys.say('taken')
  keys.say('taken')
  await clock.settle()
  expect(s.said).toHaveLength(1)
  expect(s.said[0]).toContain('⌃⌥P')
  await ui.unmount()
})

test('a helper that ended (another session took the key) starts again when this session is shown', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  keys.end()
  await clock.settle()
  await onScreen(ui)
  await clock.settle()
  expect(keys.spawns).toHaveLength(2)
  await ui.unmount()
})

test('no helper on the terminal, or when the mod has no built helper', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, s, ui } = await playing($, on, STORY, 'terminal')
  await onScreen(ui)
  await clock.settle()
  expect(keys.spawns).toHaveLength(0)
  await ui.unmount()
  s.mode.hasKeys = false
  const desk = await $.ui.mount(HINT('desktop'))
  await onScreen(desk)
  await clock.settle()
  expect(keys.spawns).toHaveLength(0)
  expect(s.said).toEqual([])
  await desk.unmount()
})

test('after a reload, the session that held the key starts its helper again, saying which one it had', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  keys.say('ready 4242')
  await clock.settle()
  keys.end() // the reload ends the helper
  await clock.settle()
  await $.session.start(start()) // the new load
  await clock.settle()
  expect(keys.spawns).toHaveLength(2)
  expect(keys.spawns[1]?.slice(1)).toEqual(['--resume', '4242'])
  await ui.unmount()
})

test('a reload in a session that never held the key starts no helper', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  await $.session.start(start())
  await clock.settle()
  expect(keys.spawns).toHaveLength(0)
})

test('a helper that finds another session holding the key gives way, and the next reload starts none', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  keys.say('ready 4242')
  keys.end()
  await clock.settle()
  await $.session.start(start())
  await clock.settle()
  keys.say('busy')
  keys.end()
  await clock.settle()
  await $.session.start(start())
  await clock.settle()
  expect(keys.spawns).toHaveLength(2)
  await ui.unmount()
})

test('a press split across two reads still counts, and two in one read count twice', async ($, on) => {
  const keys = keyHelper(on)
  const { clock, s, ui } = await playing($, on)
  await onScreen(ui)
  await clock.settle()
  keys.raw('pr')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('playing')
  keys.raw('ess\n')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  keys.raw('press\npress\n')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused') // resumed, then paused again
  await ui.unmount()
})

test('⌃⌥P while a new reply is still starting pauses it once it plays, and replays nothing', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply('Previous reply.'))
  await clock.settle()
  await press(ui, 'stop')
  await clock.settle()
  await onScreen(ui)
  await clock.settle()
  const held = s.holdSpeakBeforeStart()
  const done = $.turn.complete(reply('Current reply.'))
  await clock.advance(100) // SayIt has not taken it yet
  keys.say('press')
  await clock.advance(100)
  held.open()
  await done
  await clock.settle()
  await clock.advance(1_000)
  expect(s.speaks().map(c => c.stdin)).toEqual(['Previous reply.', 'Current reply.'])
  expect(s.jobs[0]?.state).toBe('paused') // the newest job
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  await ui.unmount()
})

test('two presses while a reply starts leave it playing', async ($, on) => {
  const keys = keyHelper(on)
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await onScreen(ui)
  await clock.settle()
  const held = s.holdSpeakBeforeStart()
  const done = $.turn.complete(reply('Current reply.'))
  await clock.advance(100)
  keys.say('press')
  keys.say('press')
  await clock.advance(100)
  held.open()
  await done
  await clock.settle()
  await clock.advance(1_000)
  expect(s.speaks()).toHaveLength(1)
  expect(s.jobs[0]?.state).toBe('playing')
  await ui.unmount()
})

test('on the desktop, hovering ▶ reveals its action and the ⌃⌥P keycap at the band’s end; at rest the hint is hidden', async ($, on) => {
  const { ui } = await playing($, on)
  type El = { props: { display?: string }; hover?: { scope?: string; display?: string }; children?: unknown[] }
  const tip = (await ui.find({ key: 'play-pause-tip' })) as unknown as El & { text?: string }
  expect(JSON.stringify(tip)).toContain('Pause')
  expect(JSON.stringify(tip)).toContain('⌃⌥P')
  expect(tip.props.display).toBe('none')
  const button = (await ui.find({ key: 'play-pause' })) as unknown as { children: El[] }
  const scope = button.children[0]?.hover?.scope // the button's spaces, its hover
  expect(scope).toBeTruthy()
  // The reveal (hover: { scope, display: 'flex' }) is not kept on a found Box: checked in the app.
  await ui.unmount()
})

test('the terminal has no tooltip', async ($, on) => {
  const { ui } = await playing($, on, STORY, 'terminal')
  expect(await ui.find({ key: 'play-pause-tip' })).toBeUndefined()
  await ui.unmount()
})

test('the key hint keeps its keycap in one place for Play and Pause', () => {
  const at = (svg: string) => svg.match(/<rect x="([\d.]+)"/)?.[1]
  const play = keyHintSvg('Play', '⌃⌥P')
  const pause = keyHintSvg('Pause', '⌃⌥P')
  expect(at(play.svg)).toBe(at(pause.svg))
  expect(play.width).toBe(pause.width)
})

// ── The dictionary and cleanup ──────────────────────────────────────────────────────────────

/** The disk beneath: the mod's bundled dictionary and the person's own, by path. */
function disk(on: TestOn, files: Record<string, string> = {}) {
  const written = new Map<string, string>()
  const state = { written, failWrites: false, unreadable: new Set<string>(), renames: [] as [string, string][] }
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/Users/me' : undefined }))
  on('fs.read', (_, e) => {
    if (state.unreadable.has(e.path)) throw new Error('EACCES')
    const text = written.get(e.path) ?? Object.entries(files).find(([p]) => e.path.endsWith(p))?.[1]
    if (text === undefined) throw new Error('ENOENT')
    return { value: text }
  })
  on('fs.write', (_, e) => {
    if (state.failWrites) throw new Error('EACCES')
    written.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.rename', (_, e) => {
    const text = written.get(e.from)
    if (text === undefined) throw new Error('ENOENT')
    written.delete(e.from)
    written.set(e.to, text)
    state.renames.push([e.from, e.to])
    return { value: undefined }
  })
  return state
}
const MINE = '/Users/me/.config/speakit/dictionary.json'

test('a reply is cleaned and read by the dictionaries before SayIt hears it, the right pack included', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  disk(on, {
    '/dictionary/base.json': JSON.stringify({ nginx: 'engine x', npm: 'N P M' }),
    '/dictionary/packs/typescript.json': JSON.stringify({ tsx: 'T S X' }),
    '/dictionary/packs/python.json': JSON.stringify({ tsx: 'WRONG PACK' }),
    [MINE]: JSON.stringify({ npm: 'node package manager' }),
  })
  await $.session.start(start())
  await $.turn.complete(reply('## Restart `nginx`\n\nRun npm in app.tsx:\n\n```ts\nlet a\n```'))
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Restart engine x.\n\nRun node package manager in app.T S X:\n\none line of Typescript.')
})

test('with no dictionary to read, the reply is still cleaned', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('**Done.** See `readAloud`.'))
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Done. See read Aloud.')
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`/speakit hides the player and brings it back, and show and hide go one way only (${surface})`, async ($, on) => {
    const clock = mock.clock(on)
    fake(on)
    await $.session.start(start(surface))
    await clock.settle()
    const ui = await $.ui.mount(band(surface))
    const run = async (args = '') => {
      const { text } = await $.command.run({ command: 'speakit', args } as never)
      await clock.settle()
      return text
    }
    const isShown = async () => (await ui.find({ key: 'play-pause' })) !== undefined
    expect(await isShown()).toBe(true)
    expect(await run()).toContain('hidden')
    expect(await isShown()).toBe(false)
    expect(await run('hide')).toContain('already hidden')
    expect(await run()).toBe('SpeakIt player shown.')
    expect(await isShown()).toBe(true)
    expect(await run('show')).toContain('already showing')
    await run('hide')
    expect(await isShown()).toBe(false)
    await run('show')
    expect(await isShown()).toBe(true)
    await ui.unmount()
  })
}

test('with the player hidden, a reply that cannot be read still says why, and × clears it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  s.put('askedSayIt', 'never')
  s.mode.macFails = true
  await $.session.start(start())
  const ui = await $.ui.mount(band('desktop'))
  await $.command.run({ command: 'speakit', args: 'hide' } as never)
  await $.turn.complete(reply('one'))
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'band-note' }))).toContain('Mac voice failed')
  expect(await ui.find({ key: 'play-pause' })).toBeUndefined()
  await ui.press({ key: 'band-note-dismiss' })
  await clock.settle()
  expect(await ui.find({ key: 'band-note' })).toBeUndefined()
  await ui.unmount()
})

const beside = (surface: 'terminal' | 'desktop') =>
  ({
    plugin: 'speakit',
    surface,
    component: 'BesidePrompt',
    props: { maxColumns: 10, floatRows: 5, floatColumns: 40, isWorking: false, view: { kind: 'main' } },
  }) as never

test('with the player hidden, nothing is left above the prompt, a cell beside it says the session is on screen, and replies are read', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(band('desktop'))
  const cell = await $.ui.mount(beside('desktop'))
  expect(await cell.find({ key: 'on-screen-cell' })).toBeUndefined() // the player says it
  await $.command.run({ command: 'speakit', args: 'hide' } as never)
  await clock.settle()
  for (const key of ['on-screen-cell', 'band-note-line', 'play-pause', 'scrub']) expect(await ui.find({ key })).toBeUndefined()
  expect(await cell.find({ key: 'on-screen-cell' })).toBeDefined()
  await $.turn.complete(reply('Still read aloud.'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(1)
  await $.command.run({ command: 'speakit', args: 'show' } as never)
  await clock.settle()
  expect(await cell.find({ key: 'on-screen-cell' })).toBeUndefined()
  await cell.unmount()
  await ui.unmount()
})

test('/speakit say adds to your own dictionary, which the next reply uses; forget takes it away', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const d = disk(on, { [MINE]: JSON.stringify({ kept: 'still here' }) })
  await $.session.start(start())
  const said = await $.command.run({ command: 'speakit', args: 'say lives next to = livz next to' } as never)
  expect(said.text).toContain('Saved')
  expect(JSON.parse(d.written.get(MINE)!)).toEqual({ kept: 'still here', 'lives next to': 'livz next to' })
  await $.turn.complete(reply('She lives next to us.'))
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('She livz next to us.')

  await $.command.run({ command: 'speakit', args: 'forget lives next to' } as never)
  expect(JSON.parse(d.written.get(MINE)!)).toEqual({ kept: 'still here' })
  expect((await $.command.run({ command: 'speakit', args: 'words' } as never)).text).toContain('kept → still here')
})

test('forget leaves names every object has alone, and a failed write is said, not thrown', async ($, on) => {
  fake(on)
  const d = disk(on, { [MINE]: JSON.stringify({ kept: 'x' }) })
  await $.session.start(start())
  const forgot = await $.command.run({ command: 'speakit', args: 'forget toString' } as never)
  expect(forgot.text).toContain('not in your dictionary')
  expect(d.written.size).toBe(0)
  d.failWrites = true
  const said = await $.command.run({ command: 'speakit', args: 'say nginx engine x' } as never)
  expect(said.text).toContain('could not')
})

test('a dictionary file of yours that cannot be read is never overwritten', async ($, on) => {
  const s = fake(on)
  const d = disk(on)
  s.mode.files.add(MINE) // it is there, but cannot be read
  d.unreadable.add(MINE)
  await $.session.start(start())
  const said = await $.command.run({ command: 'speakit', args: 'say nginx engine x' } as never)
  expect(said.text).toContain('could not read')
  expect(d.written.size).toBe(0)
})

test('your dictionary is saved whole or not at all: written aside, then moved into place', async ($, on) => {
  fake(on)
  const d = disk(on, { [MINE]: JSON.stringify({ kept: 'x' }) })
  await $.session.start(start())
  await $.command.run({ command: 'speakit', args: 'say nginx engine x' } as never)
  expect(d.renames).toEqual([[expect.stringMatching(/dictionary\.json\..+/), MINE]])
  expect(JSON.parse(d.written.get(MINE)!)).toEqual({ kept: 'x', nginx: 'engine x' })
  expect([...d.written.keys()]).toEqual([MINE]) // nothing left aside
})

test('a broken dictionary file of yours is never overwritten', async ($, on) => {
  fake(on)
  const d = disk(on, { [MINE]: '{ oops' })
  await $.session.start(start())
  const said = await $.command.run({ command: 'speakit', args: 'say nginx engine x' } as never)
  expect(said.text).toContain('fix it by hand')
  expect(d.written.size).toBe(0)
})

test('Claude can add a fix with the pronounce tool when told a word sounds wrong', async ($, on) => {
  fake(on)
  const d = disk(on)
  await $.session.start(start())
  const ran = await $.tool.call({ tool: 'mcp__speakit__pronounce', term: 'Kokoro', sounds_like: 'ko ko ro' } as never)
  expect(JSON.stringify(ran)).toContain('Saved')
  expect(JSON.parse(d.written.get(MINE)!)).toEqual({ Kokoro: 'ko ko ro' })
})

// ── Only the session on screen reads aloud ──────────────────────────────────────────────────

test('a reply in a session that is not on screen stays silent, and ▶ still plays it', async ($, on) => {
  on('session.id', () => ({ value: 'me' }))
  const clock = mock.clock(on)
  const s = fake(on)
  s.put('onScreen', 'other') // another session's player was shown last
  await $.session.start(start()) // its player is not drawn: the person is in the other session
  await $.turn.complete(reply('Done in the background.'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(0)

  const ui = await $.ui.mount(HINT('desktop')) // the person comes here
  await press(ui, 'play-pause')
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Done in the background.')
  await ui.unmount()
})

test('the session shown last reads its replies, and takes over from the one before', async ($, on) => {
  on('session.id', () => ({ value: 'me' }))
  const clock = mock.clock(on)
  const s = fake(on)
  s.put('onScreen', 'other')
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await onScreen(ui)
  await clock.settle()
  expect(s.store.get('onScreen')).toBe('me')
  await $.turn.complete(reply('Read me.'))
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe('Read me.')
  await ui.unmount()
})

test('SPEAKIT_NO_SAYIT=1 (for trying the other voices) reads as if SayIt were not installed', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on) // SayIt installed
  on('env.get', (_, e) => ({ value: e.name === 'SPEAKIT_NO_SAYIT' ? '1' : undefined }))
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks().at(-1)?.argv.slice(1, 3)).toEqual(['voice', 'speak'])
  expect(s.ran.some(r => r.argv[0] === SAYIT_CLI)).toBe(false)
})

test('without the artifact tools (the terminal), the band has no SpeakIt Panel button', async ($, on) => {
  const clock = mock.clock(on)
  fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(await ui.find({ key: 'open-panel' })).toBeUndefined()
  await ui.unmount()
})

// ── The panel follows SayIt ───────────────────────────────────────────────────────────────────

/** A SpeakIt Panel beside the SayIt fake: the artifact tools answer, and its writes are kept. */
function withPanel(on: TestOn, s: ReturnType<typeof fake>) {
  s.store.set('panel', { slug: 'panel-slug', pageVersion: 3, url: 'https://claude.ai/artifact/PANEL' })
  const docs: { path: string; data: Record<string, unknown> }[] = []
  const tools: string[] = []
  const knobs = { listFails: false, writeFails: 0, getFails: false }
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'claude-artifacts' } as never }))
  on('mcp.call', (_, e) => {
    const a = e.args as { slug?: string; ops?: { op: string; path: string; data?: Record<string, unknown> }[] }
    const text = (t: string) => ({ value: { content: [{ type: 'text', text: t }] } as never })
    tools.push(e.tool)
    if (e.server === 'ccd_view') return text('Showing the artifact pane.')
    if (e.tool === 'list_artifacts') {
      if (knobs.listFails) throw new Error('the artifact service did not answer')
      return text('{"artifacts":[]}')
    }
    if (e.tool === 'get_artifact' && knobs.getFails) throw new Error('the artifact service did not answer')
    if (e.tool === 'get_artifact') return text(JSON.stringify({ slug: a.slug, title: 'SpeakIt Panel', version: 'v1', url: 'https://claude.ai/artifact/PANEL' }))
    if (e.tool === 'publish_version') return text(JSON.stringify({ slug: 'made-1', title: 'SpeakIt Panel', version: 'v1', url: 'https://claude.ai/artifact/made-1' }))
    if (e.tool === 'declare_capabilities') return text(JSON.stringify({ slug: a.slug, version: 'v2' }))
    if (e.tool === 'db_write') {
      if (knobs.writeFails > 0) {
        knobs.writeFails--
        throw new Error('the artifact service did not answer')
      }
      for (const op of a.ops ?? []) if (op.op === 'set') docs.push({ path: op.path, data: op.data ?? {} })
      return text('{"results":[{}]}')
    }
    return { value: { content: [{ type: 'text', text: `no ${e.tool}` }], isError: true } as never }
  })
  return { reading: () => docs.filter(d => d.path.startsWith('reading/')).map(d => d.data), docs, tools, knobs }
}

test('with SayIt and a panel, a reading writes its text once and then only its changes', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks()).toHaveLength(1) // SayIt reads it
  const first = panel.reading()[0]
  expect(first).toMatchObject({ state: 'playing', text: STORY, rate: 1 })
  expect((first?.chunks as unknown[]).length).toBeGreaterThan(0)
  const written = panel.reading().length
  for (let t = 1; t <= 5; t++) {
    s.audio.get('job-1')!.elapsed = t // steady play: SayIt's audio moves with the clock
    await clock.advance(1_000)
  }
  await clock.settle()
  expect(panel.reading()).toHaveLength(written)
  await press(ui, 'play-pause')
  await clock.settle()
  const paused = panel.reading().at(-1)
  expect(paused).toMatchObject({ state: 'paused', reply: first?.reply })
  expect(paused?.text).toBeUndefined() // the text went once
  expect(panel.docs.some(d => d.path.startsWith('replies/'))).toBe(false) // the panel doesn't speak
  await ui.unmount()
})

test('a stop under SayIt tells the panel', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await press(ui, 'stop')
  await clock.settle()
  expect(panel.reading().at(-1)).toMatchObject({ state: 'stopped' })
  await ui.unmount()
})

test('without a panel, SayIt readings write nothing', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  s.store.delete('panel')
  s.mode.answer = 'Not now'
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(panel.reading()).toEqual([])
})

test('under SayIt too, an older panel page is brought up to date as the session starts', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  s.store.set('panel', { slug: 'panel-slug', pageVersion: 1, url: 'https://claude.ai/artifact/PANEL' })
  on('fs.read', (_, e) => (e.path.endsWith('/panel/index.html') ? { value: '<!DOCTYPE html>' as never } : (() => { throw new Error('ENOENT') })()))
  await $.session.start(start())
  await clock.settle()
  expect(panel.tools).toContain('publish_version')
})

const READ_ALONG = 'Read replies along in a SpeakIt Panel? SayIt keeps reading them aloud.'

test('with SayIt and no panel, the first reply asks once to read along', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  withPanel(on, s)
  s.store.delete('panel')
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(s.asks).toEqual([READ_ALONG])
  expect(s.speaks()).toHaveLength(2) // SayIt reads both all the same
})

test('Set up under SayIt makes the panel and the next reading follows in it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  s.store.delete('panel')
  s.mode.answer = 'Set up'
  on('fs.read', (_, e) => (e.path.endsWith('/panel/index.html') ? { value: '<!DOCTYPE html>' as never } : (() => { throw new Error('ENOENT') })()))
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.store.get('panel')).toMatchObject({ slug: 'made-1' })
  expect(s.said).toEqual(['Panel ready: it reads along with SayIt'])
  expect(panel.tools).toContain('show_pane')
  await $.prompt.submit(prompt('composer'))
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(panel.reading().at(-1)).toMatchObject({ state: 'playing', text: 'Another one.' })
  await ui.unmount()
})

test('quitting Claude Code mid-reading tells the panel the reading stopped', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  await $.session.start(start())
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await $.session.end(end('prompt_input_exit'))
  await clock.settle()
  expect(panel.reading().at(-1)).toMatchObject({ state: 'stopped' })
})

test('when the first read-along write fails, the next one carries the text again', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  panel.knobs.writeFails = 1
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(panel.reading()).toEqual([])
  await press(ui, 'play-pause')
  await clock.settle()
  expect(panel.reading().at(-1)).toMatchObject({ state: 'paused', text: STORY })
  await ui.unmount()
})

test('when the panel lookup fails, SayIt users get neither a set-up button nor the ask', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  s.store.delete('panel')
  panel.knobs.listFails = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await ui.find({ key: 'open-panel' })).toBeUndefined()
  expect(s.asks).toEqual([])
  await ui.unmount()
})

test('a stored panel whose link is unknown gets no set-up button', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  s.store.set('panel', { slug: 'panel-slug', pageVersion: 3, url: '' })
  panel.knobs.getFails = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await ui.find({ key: 'play-pause' })).toBeDefined() // the band is drawn
  expect(JSON.stringify(await ui.find({ key: 'open-panel' }) ?? null)).not.toContain('Set up')
  await ui.unmount()
})

test('with SayIt, the panel reads along in the reply as written, not its respelling', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  await $.session.start(start())
  await $.turn.complete(reply('Yesterday I read the **docs**.\n\nThen I fixed `toLines`.'))
  await clock.settle()
  const first = panel.reading()[0]
  expect(first?.text).toContain('red') // SayIt's timings count in what it said
  expect(first).toMatchObject({ written: 'Yesterday I read the docs.\n\nThen I fixed toLines.' })
})

test('with SayIt down and a panel set up, the panel reads in Claude’s voice, not the Mac', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  const panel = withPanel(on, s)
  await $.session.start(start())
  s.mode.sayitDown = true // quit after the session started
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(s.speaks().some(r => /speakit-helper$/.test(r.argv[0] ?? ''))).toBe(false)
  expect(panel.docs.filter(d => d.path.startsWith('replies/'))).toHaveLength(1)
  expect(s.said).toEqual(['Click anywhere in the panel to hear it']) // SayIt being off shows on its head, not as a message
  s.mode.sayitDown = false // SayIt is back: the next reply is its
  await $.prompt.submit(prompt('composer'))
  await $.turn.complete(reply('Another one.'))
  await clock.settle()
  expect(s.speaks().at(-1)?.argv[0]).toMatch(/sayit$/)
  expect(s.speaks().at(-1)?.stdin).toBe('Another one.')
})

test('a message shows on the band, stays, and its × clears it', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await clock.settle()
  await press(ui, 'report')
  await clock.settle()
  expect(s.said).toHaveLength(1)
  await clock.advance(60_000) // no toast's few seconds: still there a minute on
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'band-note' }))).toContain(s.said[0]!.slice(0, 20))
  await press(ui, 'band-note-dismiss')
  await clock.settle()
  expect(await ui.find({ key: 'band-note' })).toBeUndefined()
  await ui.unmount()
})


// The band's SayIt head (teal when SayIt is on; a click starts it, or opens sayit.sh) and the voice
// that reads the next reply.
const sayItHead = async (ui: { find: (q: { key: string }) => Promise<unknown> }) => JSON.stringify((await ui.find({ key: 'sayit-icon' })) ?? null)
const voiceName = async (ui: { find: (q: { key: string }) => Promise<unknown> }) => JSON.stringify((await ui.find({ key: 'voice-name' })) ?? null)

test('with SayIt on, the head is teal, a click starts nothing, and the voice is SayIt', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(await sayItHead(ui)).toContain('#13A08F')
  expect(await voiceName(ui)).toContain('SayIt')
  await press(ui, 'sayit') // it looks, finds SayIt on, and leaves it
  await clock.settle()
  expect(s.ran.filter(r => r.argv[0] === '/usr/bin/open')).toEqual([])
  await ui.unmount()
})

test('quitting SayIt is noticed within seconds, with no reply', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  s.mode.sayitDown = true // quit from its menu
  await clock.advance(10_000)
  await clock.settle()
  expect(await sayItHead(ui)).not.toContain('#13A08F')
  expect(await voiceName(ui)).toContain('Mac')
  s.mode.sayitDown = false // and opened again
  await clock.advance(10_000)
  await clock.settle()
  expect(await sayItHead(ui)).toContain('#13A08F')
  await ui.unmount()
})

test('a click on a teal head after SayIt quit, before it was noticed, starts SayIt', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  s.mode.sayitDown = true
  await press(ui, 'sayit')
  await clock.advance(2_000)
  await clock.settle()
  expect(s.ran.map(r => r.argv.join(' '))).toContain('/usr/bin/open -b sh.sayit.mac')
  expect(await sayItHead(ui)).toContain('#13A08F')
  await ui.unmount()
})

test('with SayIt off from the start, the head is grey and the Mac voice is named; a click starts SayIt', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.sayitDown = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(await sayItHead(ui)).not.toContain('#13A08F')
  expect(await voiceName(ui)).toContain('Mac')
  await press(ui, 'sayit')
  await clock.advance(3_000)
  await clock.settle()
  expect(s.ran.map(r => r.argv.join(' '))).toContain('/usr/bin/open -b sh.sayit.mac')
  expect(await sayItHead(ui)).toContain('#13A08F')
  expect(await voiceName(ui)).toContain('SayIt')
  await $.turn.complete(reply(STORY)) // and the next reply is SayIt's
  await clock.settle()
  expect(s.speaks().at(-1)?.argv[0]).toBe(SAYIT_CLI)
  expect(s.said).toEqual(['Starting SayIt…']) // and nothing else
  expect(await ui.find({ key: 'band-note' })).toBeUndefined() // gone once SayIt answered
  await ui.unmount()
})

test('SayIt quit mid-session turns the head grey and names the voice standing in', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  s.mode.sayitDown = true
  await $.turn.complete(reply(STORY))
  await clock.settle()
  expect(await sayItHead(ui)).not.toContain('#13A08F')
  expect(await voiceName(ui)).toContain('Mac')
  await ui.unmount()
})

test('without SayIt installed, a click on the head opens sayit.sh', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(await sayItHead(ui)).not.toContain('#13A08F')
  expect(await voiceName(ui)).toContain('Mac')
  await press(ui, 'sayit')
  await clock.settle()
  expect(s.ran.map(r => r.argv.join(' '))).toContain('/usr/bin/open https://sayit.sh')
  await ui.unmount()
})

test('with no voice at all, no voice is named', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on, { hasCli: false })
  s.mode.hasKeys = false
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  expect(await ui.find({ key: 'voice-name' })).toBeUndefined()
  await ui.unmount()
})

test('a click on the grey head says SayIt is starting, until it answers', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.sayitDown = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  s.mode.slowStart = true // SayIt takes a few seconds to come up after open
  await press(ui, 'sayit')
  await clock.settle()
  const note = async () => JSON.stringify((await ui.find({ key: 'band-note' })) ?? null)
  expect(await note()).toContain('Starting SayIt')
  s.mode.sayitDown = false // it's up
  await clock.advance(1_000)
  await clock.settle()
  expect(await ui.find({ key: 'band-note' })).toBeUndefined()
  expect(await sayItHead(ui)).toContain('#13A08F')
  await ui.unmount()
})

test('SayIt not answering 15 s after a click says so', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.sayitDown = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  s.mode.slowStart = true // it never comes up
  await press(ui, 'sayit')
  await clock.advance(16_000)
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'band-note' }))).toContain('SayIt didn’t start')
  await ui.unmount()
})

test('a session started again in the same load keeps one SayIt check every 10 s, not two', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await clock.settle()
  await $.session.start(start()) // resumed, or /clear
  await clock.settle()
  s.mode.watches = 0
  await clock.advance(10_000)
  await clock.settle()
  expect(s.mode.watches).toBe(1)
})

test('SayIt coming up after “didn’t start” clears that message', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.sayitDown = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await clock.settle()
  s.mode.slowStart = true
  await press(ui, 'sayit')
  await clock.advance(16_000)
  await clock.settle()
  expect(JSON.stringify(await ui.find({ key: 'band-note' }))).toContain('SayIt didn’t start')
  s.mode.sayitDown = false // it came up late
  await clock.advance(10_000)
  await clock.settle()
  expect(await sayItHead(ui)).toContain('#13A08F')
  expect(await ui.find({ key: 'band-note' })).toBeUndefined()
  await ui.unmount()
})

test('the picker lists this session’s replies right of the flag, and a pick reads that one', async ($, on) => {
  const { clock, s, ui } = await playing($, on)
  expect(await ui.find({ key: 'reply-picker' })).toBeUndefined() // one reply: nothing to pick
  const NEWER = 'A newer reply. It has two sentences.'
  await $.turn.complete(reply(NEWER))
  await clock.settle()
  const picker = (await props(ui, 'reply-picker')) as { options: { value: string; label: string }[]; value: string }
  expect(picker.options.map(o => o.label)).toEqual(['Latest: A newer reply. It has two…', 'The first sentence. The second is…'])
  expect(picker.value).toBe(picker.options[0]!.value)
  const row = (await ui.find({ type: 'Box' }))?.children as { props?: { key?: string } }[]
  const keys = row.map(c => c.props?.key)
  expect(keys.indexOf('reply-picker-slot')).toBeGreaterThan(keys.findIndex(k => k?.startsWith('report')))
  expect(keys.indexOf('play-pause-tip')).toBeGreaterThan(keys.indexOf('reply-picker-slot')) // the hint moves nothing

  await ui.select({ key: 'reply-picker', value: picker.options[1]!.value })
  await clock.settle()
  expect(s.speaks().at(-1)?.stdin).toBe(STORY)
  expect(((await props(ui, 'reply-picker')) as { value: string }).value).toBe(picker.options[1]!.value)
  await ui.unmount()
})

test('a band message takes the picker’s place while it shows', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  s.mode.mic = true
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  await $.turn.complete(reply(STORY))
  await $.turn.complete(reply('Another reply.'))
  await clock.settle()
  expect(await ui.find({ key: 'reply-waiting' })).toBeDefined()
  expect(await ui.find({ key: 'reply-picker' })).toBeUndefined()
  await press(ui, 'reply-waiting-play')
  await clock.settle()
  expect(await ui.find({ key: 'reply-picker' })).toBeDefined()
  await ui.unmount()
})

test('short of room, the band leaves out the flag, then the voice, then the rest in order; the controls stay', async ($, on) => {
  const { clock, ui } = await playing($, on)
  const keys = async () => (((await ui.find({ type: 'Box' }))?.children ?? []) as { props?: { key?: string } }[]).map(c => c.props?.key)
  expect(await keys()).toContain('report-icon')
  await acts(ui).post({ room: 66 }, { in: 'room' })
  await clock.settle()
  expect(await keys()).not.toContain('report-icon')
  expect(await keys()).toContain('voice-name')
  await acts(ui).post({ room: 30 }, { in: 'room' })
  await clock.settle()
  const left = await keys()
  for (const gone of ['report-icon', 'voice-name', 'sayit-icon']) expect(left).not.toContain(gone)
  expect(await ui.find({ key: 'speed' })).toBeUndefined()
  expect(await ui.find({ key: 'clock' })).toBeUndefined()
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PAUSE })
  await acts(ui).post({ room: 120 }, { in: 'room' })
  await clock.settle()
  expect(await keys()).toContain('report-icon')
  expect(await ui.find({ key: 'clock' })).toBeDefined()
  await ui.unmount()
})

test('/speakit quiet stops the reading and turns auto-read off; auto turns it back on', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('First.'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(1)
  const quiet = await $.command.run({ command: 'speakit', args: 'quiet' } as never)
  await clock.settle()
  expect(quiet.text).toContain('quiet')
  expect(s.stops().length).toBeGreaterThan(0)
  await $.turn.complete(reply('Second.'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(1)
  await $.command.run({ command: 'speakit', args: 'auto' } as never)
  await $.turn.complete(reply('Third.'))
  await clock.settle()
  expect(s.speaks()).toHaveLength(2)
})

test('typing a /speakit command does not stop the reply being read; another prompt does', async ($, on) => {
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  await $.turn.complete(reply('First.'))
  await clock.settle()
  const before = s.stops().length
  await $.prompt.submit({ text: '/speakit show', wait: false, origin: { kind: 'composer' }, command: { name: 'speakit' } } as never)
  await clock.settle()
  expect(s.stops().length).toBe(before)
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as never)
  await clock.settle()
  expect(s.stops().length).toBeGreaterThan(before)
})

// ── The mic, while a reply is read ───────────────────────────────────────────────────────────

test('any app turning the mic on pauses the reply being read, until ▶', async ($, on) => {
  const mic = micWatcher(on)
  const { clock, s, ui } = await playing($, on)
  expect(mic.started).toBe(1)
  mic.say('on com.apple.dictation')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  expect(await props(ui, 'play-pause')).toMatchObject({ label: PLAY })
  await clock.advance(30_000) // it never goes on by itself
  expect(s.jobs[0]?.state).toBe('paused')
  await press(ui, 'play-pause') // asked for, so it plays, whatever the mic does
  await clock.advance(10_000)
  expect(s.jobs[0]?.state).toBe('playing')
  mic.say('on us.zoom.xos') // another app: it pauses again
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  mic.say('on com.apple.dictation') // paused already: this must not resume it
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  expect(mic.running).toBe(1)
  await press(ui, 'stop')
  await clock.settle()
  expect(mic.running).toBe(0) // the watch lives only as long as the player
  await ui.unmount()
})

test('the mic turned on while a reply is still starting pauses it as it begins', async ($, on) => {
  const mic = micWatcher(on)
  const clock = mock.clock(on)
  const s = fake(on)
  await $.session.start(start())
  const ui = await $.ui.mount(HINT('desktop'))
  const held = s.holdSpeakBeforeStart()
  const done = $.turn.complete(reply(STORY))
  await clock.advance(100)
  mic.say('on com.apple.dictation')
  await clock.advance(100)
  held.open()
  await done
  await clock.advance(100)
  expect(s.jobs[0]?.state).toBe('paused')
  await ui.unmount()
})

test('a mic already on as the watch begins pauses a reply read by itself, not one asked for', async ($, on) => {
  const mic = micWatcher(on, 'ready on')
  const { clock, s, ui } = await playing($, on)
  await clock.advance(100)
  expect(s.jobs[0]?.state).toBe('paused')
  await press(ui, 'stop')
  await clock.settle()
  await press(ui, 'play-pause')
  await clock.advance(5_000)
  expect(s.speaks()).toHaveLength(2)
  expect(s.jobs[0]?.state).toBe('playing')
  mic.say('on com.apple.dictation')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  await ui.unmount()
})

test('the mic watch ends with the reply, and when a voice refuses it', async ($, on) => {
  const mic = micWatcher(on)
  const { clock, s, ui } = await playing($, on)
  s.jobs[0]!.state = 'completed'
  await clock.advance(10_000)
  expect(mic.running).toBe(0)
  s.mode.speak = 'refuse'
  await $.turn.complete(reply('Nothing to read.'))
  await clock.settle()
  expect(mic.started).toBe(2)
  expect(mic.running).toBe(0)
  await ui.unmount()
})

test('a reload mid-reply watches the mic again', async ($, on) => {
  const mic = micWatcher(on)
  const { clock, s, ui } = await playing($, on)
  await $.session.start(start())
  await clock.settle()
  expect(mic.running).toBe(1)
  mic.say('on com.apple.dictation')
  await clock.settle()
  expect(s.jobs[0]?.state).toBe('paused')
  await ui.unmount()
})

test('a pause SayIt loses while it prepares is sent again until it holds', async ($, on) => {
  const mic = micWatcher(on)
  const { clock, s, ui } = await playing($, on)
  s.mode.losesPauses = 2
  mic.say('on com.apple.dictation')
  await clock.settle()
  await clock.advance(1_000)
  expect(s.jobs[0]?.state).toBe('paused')
  const pauses = () => s.ran.filter(r => sub(r) === 'pause').length
  expect(pauses()).toBe(3)
  await press(ui, 'play-pause')
  await clock.advance(8_000)
  expect(pauses()).toBe(3) // held once, it is not sent again over your ▶
  expect(s.jobs[0]?.state).toBe('playing')
  await ui.unmount()
})
