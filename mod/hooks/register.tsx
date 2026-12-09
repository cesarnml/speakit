import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, StateDollar, StoreDeleteCall, StoreGetCall, StoreSetCall } from 'claude-code'

import type { Player } from '../types'
import {
  BACK_GRACE_S,
  SEGMENTS,
  formatRate,
  formatTime,
  litSegments,
  nextRate,
  nextTime,
  previousTime,
  segmentTime,
  sentenceAt,
} from './player'
import { SAYIT_CLI, control, isLive, listJobs, speak, status, stopIfLive } from './sayit'
import type { Host, Playback } from './sayit'
import { WAVE_HEIGHT, WAVE_WIDTH, waveSvg } from './wave'

// Steps 4 and 5: speak each finished reply while auto-read is on, stop it when a new prompt goes
// in, and show a player on the hint line while it plays. Viewed-session rules and text cleanup
// come in later steps (README.md, "Build order").

// Shared by every session through $.store (each desktop session is its own process):
const AUTO_READ_KEY = 'autoRead' // the global switch; unset means on
const READING_KEY = 'readingJobs' // ids of the SayIt jobs replies were sent as, newest first
const PROMPTS_KEY = 'promptSeq' // bumped by each person's prompt in any session
const RATE_KEY = 'rate' // the speed last chosen in the player; unset means SayIt's own setting
const KEEP_JOBS = 5

// Mirrors in $.state, so a write redraws the hint line. A draw may not write state, so the
// mirrors are synced in events instead: session start, reply end, prompt, and a click.
const autoRead = atom({ plugin: 'make-it-known', key: 'autoRead' } as const, true)
const hasSayIt = atom({ plugin: 'make-it-known', key: 'hasSayIt' } as const, true)
const player = atom({ plugin: 'make-it-known', key: 'player' } as const, null as Player)

// While this session's reply plays, the player ticks its clock locally every TICK_MS and asks SayIt
// only every CHECK_EVERY ticks (one `jobs` and one `status` call), and nothing at all when idle.
// The wave is animated by the surface itself (wave.ts).
const TICK_MS = 1_000
const CHECK_EVERY = 2
const MAX_MISSES = 3 // checks SayIt may fail in a row before the player gives up on it
const RATE_SETTLE_MS = 500 // a speed is applied once the clicks stop for this long

// Prompts that mean "the person moved on": their own submissions, not notifications or peers.
const PERSON_ORIGINS = new Set(['composer', 'bridge', 'sdk'])

const GET_SAYIT = 'Make It Known reads replies aloud with SayIt, which is not installed: github.com/callebtc/sayit'

// Text presentation, so no font draws these as colour emoji of another width.
const PREV = '\u23EE\uFE0E'
const NEXT = '\u23ED\uFE0E'
const PAUSE = '\u23F8\uFE0E'
const PLAY = '\u25B6\uFE0E'
const RESTART = '\u21BA'

// Per-process memory; a hot reload starts it over. The store's PROMPTS_KEY covers other
// sessions; promptCount covers a prompt in this session before its store write lands.
//
// The player works in the reply's own time. A speed change or a jump back re-speaks part of the
// reply as a new job: `offset` and `charOffset` are where that job starts in the reply (seconds,
// characters); `reply` is SayIt's report on the job that spoke the reply from its start, whose
// text is the whole reply and whose timing places every sentence before the part.
// `generation` is bumped by everything that replaces or ends the job the player follows, so an
// older follower or re-speak learns it was overtaken and bows out.
const session = {
  promptCount: 0,
  watching: undefined as string | undefined,
  title: undefined as string | undefined, // SayIt's title for the watched job, to know its reports
  playback: undefined as Playback | undefined, // SayIt's last report on the watched job
  reply: undefined as Playback | undefined,
  offset: 0,
  charOffset: 0,
  audioRate: 1, // the speed the watched job really plays at; the label may show a pending one
  generation: 0,
  rateClicks: 0,
  pendingRate: undefined as number | undefined,
}

type StoreHost = { store: { get: StoreGetCall; set: StoreSetCall; delete: StoreDeleteCall } }
type ToastHost = { ui: { toast: (text: string) => unknown } }
type FsHost = { fs: { exists: (path: string) => Promise<boolean> } }
type ClockHost = { clock: { sleep: (ms: number) => Promise<void> } }

async function isAutoReadOn($: StoreHost): Promise<boolean> {
  return (await $.store.get(AUTO_READ_KEY)) !== false
}

async function promptSeq($: StoreHost): Promise<number> {
  const seq = await $.store.get(PROMPTS_KEY)
  return typeof seq === 'number' ? seq : 0
}

async function chosenRate($: StoreHost): Promise<number | undefined> {
  const rate = await $.store.get(RATE_KEY)
  return typeof rate === 'number' && rate >= 0.5 && rate <= 3 ? rate : undefined
}

async function readingJobs($: StoreHost): Promise<{ ids: string[]; version: number }> {
  const held = await $.store.get(READING_KEY, { isVersioned: true })
  const ids = Array.isArray(held.value) ? held.value.filter((v): v is string => typeof v === 'string') : []
  return { ids, version: held.version }
}

/** Records `id` as a reply being read, keeping the few newest. */
async function rememberJob($: StoreHost, id: string): Promise<void> {
  const { ids } = await readingJobs($)
  await $.store.set(READING_KEY, [id, ...ids.filter(x => x !== id)].slice(0, KEEP_JOBS))
}

/** Takes SayIt's report on the watched job into the player, in the reply's own time. */
async function takeReport($: StateDollar, p: Playback, isPaused: boolean): Promise<void> {
  session.playback = p
  session.audioRate = p.rate
  if (session.offset === 0) session.reply = p
  await update($, player, (): Player => ({
    state: isPaused ? 'paused' : 'playing',
    elapsed: session.offset + p.elapsed,
    duration: session.offset + p.duration,
    rate: session.pendingRate ?? p.rate, // a speed being chosen shows at once
  }))
}

/** Whether `p` reports the watched job, not one it interrupted or one waiting before it. */
function isOurs(p: Playback | undefined): p is Playback {
  return p !== undefined && p.state !== 'idle' && (session.title === undefined || p.title === session.title)
}

/** Shows the player while job `id` plays, keeps its clock, and takes it away when the job ends. */
async function followPlayback(
  $: Host & StateDollar & ClockHost,
  job: { id: string; title?: string },
  rate: number,
  isPaused = false,
): Promise<void> {
  const generation = session.generation
  const id = job.id
  const isMine = () => session.watching === id && session.generation === generation
  session.watching = id
  session.title = job.title
  session.playback = undefined
  session.audioRate = rate
  await update($, player, (cur): Player => ({
    state: isPaused ? 'paused' : 'playing',
    elapsed: session.offset,
    duration: Math.max(cur?.duration ?? 0, session.offset),
    rate: session.pendingRate ?? rate,
  }))
  let misses = 0
  try {
    const first = await status($) // the reply's length, before the first check
    if (!isMine()) return
    if (isOurs(first)) await takeReport($, first, isPaused)
    for (let tick = 1; isMine(); tick++) {
      await $.clock.sleep(TICK_MS)
      if (!isMine()) break
      if (tick % CHECK_EVERY !== 0) {
        await update($, player, (cur): Player =>
          cur && cur.state === 'playing' && cur.duration > 0
            ? { ...cur, elapsed: Math.min(cur.duration, cur.elapsed + session.audioRate * (TICK_MS / 1000)) }
            : cur,
        )
        continue
      }
      const jobs = await listJobs($)
      if (!isMine()) break // overtaken while SayIt answered
      if (jobs === undefined) {
        // A hiccup: keep the player as it is, unless SayIt keeps failing.
        if (++misses >= MAX_MISSES) break
        continue
      }
      misses = 0
      const found = jobs.find(j => j.id === id)
      if (!isLive(found)) break
      const paused = found?.state === 'paused'
      // Only our job's report is ours: while it waits in SayIt's queue, the report is someone else's.
      const report = found?.state === 'playing' || paused ? await status($) : undefined
      if (!isMine()) break
      if (isOurs(report)) await takeReport($, report, paused)
      else await update($, player, (cur): Player => cur && { ...cur, state: paused ? 'paused' : 'playing' })
    }
  } finally {
    if (isMine()) await endPlayer($)
  }
}

/** Takes the player away at once, when this session stops or loses the reply. */
async function endPlayer($: StateDollar): Promise<void> {
  session.generation++
  session.watching = undefined
  session.title = undefined
  session.playback = undefined
  session.reply = undefined
  session.pendingRate = undefined
  session.offset = 0
  session.charOffset = 0
  await update($, player, () => null)
}

/** Stops the reply being read, whichever session started it, if it is still speaking. */
async function stopReading($: Host & StoreHost & StateDollar): Promise<void> {
  await endPlayer($)
  const { ids, version } = await readingJobs($)
  if (ids.length === 0) return
  // Forget them only if no session recorded a newer job meanwhile; the stop below covers both.
  await $.store.delete(READING_KEY, { ifVersion: version })
  await stopIfLive($, ids)
}

/** Sends a finished reply to SayIt, unless auto-read is off or a prompt overtakes it. */
async function readAloud($: Host & StoreHost & ToastHost & FsHost & ClockHost & StateDollar, text: string): Promise<void> {
  const localAtStart = session.promptCount
  const [isOn, seqAtStart, rate] = await Promise.all([isAutoReadOn($), promptSeq($), chosenRate($)])
  await update($, autoRead, () => isOn)
  if (!isOn || !(await read($, hasSayIt))) return
  if (session.promptCount !== localAtStart) return // overtaken before SayIt heard of it

  let job
  try {
    job = await speak($, text, rate)
  } catch {
    // The CLI could not start, or SayIt took too long. Only a missing CLI changes the chip.
    if (!(await $.fs.exists(SAYIT_CLI))) {
      await update($, hasSayIt, () => false)
      $.ui.toast(GET_SAYIT)
    }
    return
  }
  if (job === undefined) return // SayIt refused, e.g. nothing left after its own markdown cleanup

  // Overtaken while SayIt started: by a prompt in any session, or by the switch going off.
  const [stillOn, seqNow] = await Promise.all([isAutoReadOn($), promptSeq($)])
  if (session.promptCount !== localAtStart || seqNow !== seqAtStart || !stillOn) {
    await stopIfLive($, [job.id])
    return
  }
  await rememberJob($, job.id)
  session.generation++ // a new reply overtakes any follower or re-speak of the last one
  session.offset = 0
  session.charOffset = 0
  session.reply = undefined
  session.pendingRate = undefined
  void followPlayback($, job, rate ?? 1).catch(() => undefined)
}

/** The sentence spoken at reply time `t`: its start in the reply's text and time. */
function sentenceIn(t: number): { char: number; time: number } | undefined {
  const p = session.playback
  if (p && session.offset > 0 && t >= session.offset) {
    const s = sentenceAt(p, t - session.offset)
    return { char: session.charOffset + s.char, time: session.offset + s.time }
  }
  return session.reply && sentenceAt(session.reply, t)
}

/**
 * Speaks the reply again from the sentence at reply time `t`, at `rate`, in place of the job
 * playing now. SayIt has no live speed change, and cannot seek into audio it no longer holds,
 * so both mean a new job. A paused player stays paused.
 */
async function respeakFrom($: Host & StoreHost & ClockHost & StateDollar, t: number, rate: number): Promise<void> {
  const reply = session.reply
  const at = sentenceIn(t)
  const cur = await read($, player)
  if (!reply || !at || !cur) return
  const text = reply.text.slice(at.char)
  if (text.trim() === '') return
  const was = { id: session.watching, title: session.title, rate: session.audioRate, offset: session.offset }
  const generation = ++session.generation // overtakes the follower of the job playing now
  const localAtStart = session.promptCount
  const seqAtStart = await promptSeq($)
  try {
    const job = await speak($, text, rate).catch(() => undefined)
    if (job === undefined) {
      // SayIt said no: the job playing now goes on, so follow it again, at its real speed.
      if (generation === session.generation && was.id !== undefined) {
        session.pendingRate = undefined
        session.generation++
        session.offset = was.offset
        void followPlayback($, { id: was.id, title: was.title }, was.rate, cur.state === 'paused').catch(() => undefined)
      }
      return
    }
    await rememberJob($, job.id) // first, so a prompt from now on stops it
    if (session.promptCount !== localAtStart || (await promptSeq($)) !== seqAtStart) {
      await stopIfLive($, [job.id]) // a prompt came while SayIt started it
      return
    }
    if (generation !== session.generation) return // a newer re-speak or reply took over; it speaks
    const isPaused = cur.state === 'paused'
    if (isPaused) await control($, 'pause')
    session.offset = at.time
    session.charOffset = at.char
    void followPlayback($, job, rate, isPaused).catch(() => undefined)
  } finally {
    if (generation === session.generation) session.pendingRate = undefined
  }
}

/** Applies a chosen speed: saved for later replies, and the rest of this one re-spoken at it. */
async function applyRate($: Host & StoreHost & ClockHost & StateDollar, rate: number): Promise<void> {
  await $.store.set(RATE_KEY, rate)
  const cur = await read($, player)
  if (!cur || !session.reply || Math.abs(rate - session.audioRate) < 0.01) {
    // Nothing known to re-speak yet, or already at that speed: the next reply gets it.
    session.pendingRate = undefined
    if (cur) await update($, player, (p): Player => p && { ...p, rate: session.audioRate })
    return
  }
  await respeakFrom($, cur.elapsed, rate)
}

/** A click on the speed: shows the next speed at once, and applies it once the clicks stop. */
async function chooseRate($: Host & StoreHost & ClockHost & StateDollar): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  const rate = nextRate(session.pendingRate ?? cur.rate)
  session.pendingRate = rate
  await update($, player, (p): Player => p && { ...p, rate })
  const click = ++session.rateClicks
  // Not awaited: the press returns at once, and the next click may come before this settles.
  void (async () => {
    await $.clock.sleep(RATE_SETTLE_MS)
    if (click === session.rateClicks && session.pendingRate === rate) await applyRate($, rate)
  })().catch(() => undefined)
}

/** Moves to reply time `t`; before the part the job playing now starts at, that part is re-spoken. */
async function seekTo($: Host & StoreHost & ClockHost & StateDollar, t: number): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  if (t < session.offset - 0.05) {
    await update($, player, (q): Player => q && { ...q, elapsed: Math.max(0, t) })
    await respeakFrom($, t, session.audioRate)
    return
  }
  const local = Math.max(0, t - session.offset)
  const p = session.playback
  const target = p && p.generated > 0 ? Math.min(local, Math.max(0, p.generated - 0.25)) : local
  await update($, player, (q): Player => q && { ...q, elapsed: session.offset + target })
  await control($, 'seek', target)
}

async function previousSentence($: Host & StoreHost & ClockHost & StateDollar): Promise<void> {
  const cur = await read($, player)
  const p = session.playback
  if (!cur) return
  const t = cur.elapsed
  if (p && session.offset > 0 && t >= session.offset) {
    const local = t - session.offset
    const back = previousTime(p, local)
    // Near the start of a re-spoken part, "previous" reaches into the reply before it.
    if (back > 0 || local > BACK_GRACE_S) return seekTo($, session.offset + back)
    if (session.reply) return seekTo($, previousTime(session.reply, session.offset))
    return
  }
  if (session.reply) await seekTo($, previousTime(session.reply, t))
}

async function nextSentence($: Host & StoreHost & ClockHost & StateDollar): Promise<void> {
  const cur = await read($, player)
  const p = session.playback
  if (!cur || !p) return
  const ahead = nextTime(p, cur.elapsed - session.offset)
  if (ahead !== undefined) await seekTo($, session.offset + ahead)
}

async function togglePause($: Host & StateDollar): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  const pausing = cur.state === 'playing'
  await update($, player, (p): Player => p && { ...p, state: pausing ? 'paused' : 'playing' })
  if (!(await control($, pausing ? 'pause' : 'resume'))) {
    await update($, player, (p): Player => p && { ...p, state: cur.state }) // SayIt said no: show it as it is
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const [isOn, found] = await Promise.all([isAutoReadOn($), $.fs.exists(SAYIT_CLI).catch(() => true)])
    await update($, autoRead, () => isOn)
    await update($, hasSayIt, () => found)
    // A reload starts the module over with no follower, so a player left showing would never go.
    await endPlayer($)
    return started
  })

  on('turn.complete', async ($, e, next) => {
    // The main loop's own answer only: no subagent reports, interruptions, refusals or errors.
    if (e.agentId === undefined && e.reason === 'answer' && e.answer.trim() !== '') {
      void readAloud($, e.answer).catch(() => undefined)
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (!e.isMeta && PERSON_ORIGINS.has(e.origin.kind)) {
      session.promptCount += 1
      void (async () => {
        await $.store.set(PROMPTS_KEY, (await promptSeq($)) + 1)
        await stopReading($)
        const isOn = await isAutoReadOn($)
        await update($, autoRead, () => isOn) // pick up a switch flipped in another session
      })().catch(() => undefined)
    }
    return next(e)
  })

  // Desktop: on the footer row, beside the model and permission labels. The terminal: on the
  // hint line, as its footer row has room for labels only. Each slot passes where the other draws.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface === 'terminal') return next(e)
    return drawChip($, $.ui.resolve(e), e.surface, () => next(e))
  })

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface === 'desktop') return next(e)
    return drawChip($, $.ui.resolve(e), e.surface, () => next(e))
  })
}

/** The auto-read chip and, while a reply plays, the player; then what the app draws there. */
// The elements differ by surface; these are the ones every surface here has, and Svg where drawn.
type ChipElements = { Box: unknown; Button: unknown; Text: unknown; Svg?: unknown }

async function drawChip($: EngineInterface, resolved: object, surface: string, drawRest: () => Promise<unknown>) {
    const elements = resolved as ChipElements as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const { Box, Button, Text } = elements
    // Every surface but the terminal draws Svg; the terminal gets the glyph instead.
    const Svg = surface !== 'terminal' && 'Svg' in elements ? elements.Svg : undefined
    const isOn = await read($, autoRead)
    const found = await read($, hasSayIt)
    const p = await read($, player)

    const toggle = async () => {
      if (!found) {
        // Look again: SayIt may have been installed since.
        if (await $.fs.exists(SAYIT_CLI)) await update($, hasSayIt, () => true)
        else $.ui.toast(GET_SAYIT)
        return
      }
      const turnOn = !(await isAutoReadOn($))
      await $.store.set(AUTO_READ_KEY, turnOn)
      await update($, autoRead, () => turnOn)
      if (!turnOn) await stopReading($)
    }

    const word = !found ? 'no SayIt' : isOn ? 'auto' : 'off'
    const isPlaying = p?.state === 'playing'
    const look = isPlaying ? 'speaking' : !found || !isOn ? 'off' : 'idle'
    const lit = p ? litSegments(p.elapsed, p.duration) : 0
    return (
      <Box flexDirection="row" alignItems="center">
        {Svg && (
          <Svg
            source={waveSvg(look)}
            alt={look === 'speaking' ? 'Reading the reply aloud' : `Auto-read ${found && isOn ? 'on' : word}`}
            width={WAVE_WIDTH}
            height={WAVE_HEIGHT}
          />
        )}
        {Svg && <Text> </Text>}
        <Button
          key="auto-read"
          plain
          dimColor={!found || !isOn}
          label={Svg ? word : `〰 ${word}`}
          onPress={toggle}
        />
        <Text> </Text>
        {p && (
          <Box key="player" flexDirection="row" alignItems="center">
            <Button key="previous" plain label={PREV} onPress={() => previousSentence($)} />
            <Text> </Text>
            <Button key="play-pause" plain label={isPlaying ? PAUSE : PLAY} onPress={() => togglePause($)} />
            <Text> </Text>
            <Button key="next" plain label={NEXT} onPress={() => nextSentence($)} />
            <Text> </Text>
            <Button key="restart" plain label={RESTART} onPress={() => seekTo($, 0)} />
            <Text>  </Text>
            <Button key="speed" plain label={formatRate(p.rate)} onPress={() => chooseRate($)} />
            <Text>  </Text>
            {Array.from({ length: SEGMENTS }, (_, i) => (
              <Button
                key={`seek-${i}`}
                plain
                dimColor={i >= lit}
                label={i < lit ? '━' : '─'}
                onPress={() => seekTo($, segmentTime(i, p.duration))}
              />
            ))}
            <Text dimColor> {formatTime(p.elapsed)}</Text>
            <Text>  </Text>
          </Box>
        )}
        {(await drawRest()) as never}
      </Box>
    )
}
