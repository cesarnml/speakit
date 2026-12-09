import { atom, read, update } from 'claude-code'
import type { Register, StateDollar, StoreDeleteCall, StoreGetCall, StoreSetCall } from 'claude-code'

import type { Player } from '../types'
import {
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
// watching is the job the player follows. A speed change re-speaks the rest of the reply as a new
// job: offset is where that job starts in the reply, and text is the whole reply, for a restart.
const session = {
  promptCount: 0,
  watching: undefined as string | undefined,
  playback: undefined as Playback | undefined, // SayIt's last report on the watched job
  offset: 0,
  text: undefined as string | undefined,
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

/** Takes SayIt's report into the player, in the reply's own time. */
async function takeReport($: StateDollar, p: Playback, isPaused: boolean): Promise<void> {
  session.playback = p
  await update($, player, (cur): Player => ({
    state: isPaused ? 'paused' : 'playing',
    elapsed: session.offset + p.elapsed,
    duration: session.offset + p.duration,
    rate: session.pendingRate ?? cur?.rate ?? p.rate, // a speed being chosen shows at once
  }))
}

/** Shows the player while job `id` plays, keeps its clock, and takes it away when the job ends. */
async function followPlayback($: Host & StateDollar & ClockHost, id: string, rate: number): Promise<void> {
  session.watching = id
  session.playback = undefined
  await update($, player, (cur): Player => ({ state: 'playing', elapsed: session.offset, duration: cur?.duration ?? 0, rate }))
  let misses = 0
  try {
    const first = await status($) // the reply's length, before the first check
    if (session.watching !== id) return
    if (first && first.state !== 'idle') await takeReport($, first, false)
    for (let tick = 1; session.watching === id; tick++) {
      await $.clock.sleep(TICK_MS)
      if (session.watching !== id) break
      if (tick % CHECK_EVERY !== 0) {
        await update($, player, cur =>
          cur && cur.state === 'playing' && cur.duration > 0
            ? { ...cur, elapsed: Math.min(cur.duration, cur.elapsed + cur.rate * (TICK_MS / 1000)) }
            : cur,
        )
        continue
      }
      const jobs = await listJobs($)
      if (session.watching !== id) break // stopped while SayIt answered: endPlayer took it away
      if (jobs === undefined) {
        // A hiccup: keep the player as it is, unless SayIt keeps failing.
        if (++misses >= MAX_MISSES) break
        continue
      }
      misses = 0
      const job = jobs.find(j => j.id === id)
      if (!isLive(job)) break
      const isPaused = job?.state === 'paused'
      // Only our job's report is ours: while it waits in SayIt's queue, the report is someone else's.
      const report = job?.state === 'playing' || isPaused ? await status($) : undefined
      if (session.watching !== id) break
      if (report && report.state !== 'idle') await takeReport($, report, isPaused)
      else await update($, player, (cur): Player => cur && { ...cur, state: isPaused ? 'paused' : 'playing' })
    }
  } finally {
    if (session.watching === id) await endPlayer($)
  }
}

/** Takes the player away at once, when this session stops or loses the reply. */
async function endPlayer($: StateDollar): Promise<void> {
  session.watching = undefined
  session.playback = undefined
  session.pendingRate = undefined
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
  session.offset = 0
  session.text = undefined
  void followPlayback($, job.id, rate ?? 1).catch(() => undefined)
}

/**
 * Speaks `text` again at `rate` as the reply from `offset` on, in place of the job playing now.
 * SayIt has no live speed change, so a new speed means a new job from the current sentence.
 */
async function respeak($: Host & StoreHost & ClockHost & StateDollar, text: string, rate: number, offset: number) {
  const was = session.watching
  const localAtStart = session.promptCount
  const seqAtStart = await promptSeq($)
  const job = await speak($, text, rate).catch(() => undefined)
  if (job === undefined) return
  // Overtaken while SayIt started: a prompt, the switch, or the reply ending or being replaced.
  if (session.promptCount !== localAtStart || (await promptSeq($)) !== seqAtStart || session.watching !== was) {
    await stopIfLive($, [job.id])
    return
  }
  await rememberJob($, job.id)
  session.offset = offset
  session.pendingRate = undefined
  void followPlayback($, job.id, rate).catch(() => undefined)
}

/** Applies a chosen speed: saved for later replies, and the rest of this one re-spoken at it. */
async function applyRate($: Host & StoreHost & ClockHost & StateDollar, rate: number): Promise<void> {
  await $.store.set(RATE_KEY, rate)
  const p = session.playback
  const cur = await read($, player)
  if (!p || !cur || session.watching === undefined) {
    session.pendingRate = undefined
    return
  }
  const from = sentenceAt(p, cur.elapsed - session.offset)
  const rest = p.text.slice(from.char)
  if (session.text === undefined) session.text = p.text
  if (rest.trim() === '') {
    session.pendingRate = undefined
    return
  }
  await respeak($, rest, rate, session.offset + from.time)
}

/** A click on the speed: shows the next speed at once, and applies it once the clicks stop. */
async function chooseRate($: Host & StoreHost & ClockHost & StateDollar): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  const rate = nextRate(session.pendingRate ?? cur.rate)
  session.pendingRate = rate
  await update($, player, p => p && { ...p, rate })
  const click = ++session.rateClicks
  // Not awaited: the press returns at once, and the next click may come before this settles.
  void (async () => {
    await $.clock.sleep(RATE_SETTLE_MS)
    if (click === session.rateClicks && session.pendingRate === rate) await applyRate($, rate)
  })().catch(() => undefined)
}

/** Moves to `t` in the reply; before a re-spoken part's start, that is the whole reply again. */
async function seekTo($: Host & StoreHost & ClockHost & StateDollar, t: number): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  if (t < session.offset - 0.05 && session.text !== undefined) {
    // The re-spoken job starts mid-reply; going back before it means speaking from the start.
    const full = session.text
    session.text = undefined
    await update($, player, p => p && { ...p, elapsed: 0 })
    await respeak($, full, cur.rate, 0)
    return
  }
  const local = Math.max(0, t - session.offset)
  const p = session.playback
  const target = p && p.generated > 0 ? Math.min(local, Math.max(0, p.generated - 0.25)) : local
  await update($, player, q => q && { ...q, elapsed: session.offset + target })
  await control($, 'seek', target)
}

async function previousSentence($: Host & StoreHost & ClockHost & StateDollar): Promise<void> {
  const cur = await read($, player)
  const p = session.playback
  if (!cur || !p) return
  const local = cur.elapsed - session.offset
  const back = previousTime(p, local)
  // At the start of a re-spoken part, "previous" reaches into the reply before it.
  await seekTo($, local - back < 0.05 && session.offset > 0 ? 0 : session.offset + back)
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

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const elements = $.ui.resolve(e)
    const { Box, Button, Text } = elements
    // Every surface but the terminal draws Svg; the terminal gets the glyph instead.
    const Svg = e.surface !== 'terminal' && 'Svg' in elements ? elements.Svg : undefined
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
        {await next(e)}
      </Box>
    )
  })
}
