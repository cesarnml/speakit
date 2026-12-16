import { PANEL, panelControl, panelJobs, panelSpeak, panelStatus, panelStop } from './panel'
import type { PanelHost } from './panel'

// A thin client for SayIt's `sayit` CLI. SayIt (https://github.com/callebtc/sayit) owns the voice,
// the playback queue and history; SpeakIt hands it text and drives its player.

// The CLI ships inside the app bundle; SayIt does not put it on PATH by itself.
export const SAYIT_CLI = '/Applications/Say It.app/Contents/Helpers/SayItCLI.app/Contents/MacOS/sayit'

/**
 * Where the commands go: SayIt's CLI, or, when SayIt is not installed, SpeakIt Panel (`[PANEL]`)
 * or the mod's helper speaking with the Mac's own voices (`[helper, 'voice']`), which answer the
 * same commands.
 */
let cli: readonly string[] = [SAYIT_CLI]
export function useVoice(prefix: readonly string[]): void {
  cli = prefix
}

/** The helper's exit code when its speaker could not start (helper/voice.swift); SayIt's CLI uses it when the app is not running. */
export const VOICE_DID_NOT_START = 69

/** SayIt is installed, but its app is not running, so it cannot speak. */
export class SayItNotRunning extends Error {}

type RunResult = { exitCode: number; stdout: string; stderr: string }

// The slice of `$` this module needs, so it can be tested with a fake. The panel voice also
// needs the artifacts server and the clock.
export type Host = {
  process: {
    run: (argv: readonly string[], init?: { stdin?: string; timeoutMs?: number }) => Promise<RunResult>
  }
} & Partial<PanelHost>

function isPanel(): boolean {
  return cli[0] === PANEL
}

/** A speech job; `title` is SayIt's name for it (its first sentence), as `status` also reports it. */
export type Job = { id: string; state: string; title?: string }

// Job states after which a job never speaks again. Any other state, including one a newer
// SayIt adds, counts as live, so a job we started is never left talking by a name we missed.
const TERMINAL_STATES = new Set(['completed', 'canceled', 'cancelled', 'failed', 'finished'])

export function isLive(job: Job | undefined): boolean {
  return job !== undefined && !TERMINAL_STATES.has(job.state)
}

/**
 * Speaks `text`, replacing whatever SayIt is saying now (SayIt's default `--interrupt`).
 * Text goes through stdin, so its length and leading dashes never meet argv.
 * Resolves the job SayIt accepted, or undefined when SayIt refused or is not there.
 */
export async function speak(host: Host, text: string, rate?: number): Promise<Job | undefined> {
  if (isPanel()) return panelSpeak(host as PanelHost, text, rate)
  const argv = [...cli, 'speak', '--detach', '--json', '--allow-long-text']
  if (rate !== undefined) argv.push('--rate', String(rate))
  const ran = await host.process.run(argv, {
    stdin: text,
    timeoutMs: 10_000,
  })
  // The Mac voice could not start (the helper's own code): a failure to say, not a refusal.
  if (ran.exitCode === VOICE_DID_NOT_START && cli[0] !== SAYIT_CLI) throw new Error(ran.stderr.trim() || 'The Mac voice did not start.')
  if (ran.exitCode === VOICE_DID_NOT_START) throw new SayItNotRunning(ran.stderr.trim())
  if (ran.exitCode !== 0) return undefined
  return parseJob(ran.stdout)
}

/** SayIt's recent jobs, newest first; undefined when SayIt could not be asked or answered oddly. */
export async function listJobs(host: Host): Promise<Job[] | undefined> {
  try {
    if (isPanel()) return await panelJobs(host as PanelHost)
    const ran = await host.process.run([...cli, 'jobs', '--json'], { timeoutMs: 5_000 })
    if (ran.exitCode !== 0) return undefined
    const jobs: unknown = JSON.parse(ran.stdout)
    return Array.isArray(jobs) ? jobs.filter(isJobLike).map(j => ({ id: j.id, state: j.state })) : undefined
  } catch {
    return undefined
  }
}

/** SayIt's recent jobs, newest first; [] when it cannot say. */
export async function recentJobs(host: Host): Promise<Job[]> {
  return (await listJobs(host)) ?? []
}

/** Clears the active speech. SayIt then moves on to its queue, if any. */
export async function stop(host: Host): Promise<boolean> {
  if (isPanel()) return panelStop(host as PanelHost)
  const ran = await host.process.run([...cli, 'stop'], { timeoutMs: 5_000 })
  return ran.exitCode === 0
}

/**
 * Stops the active speech only while one of `ids` is still live, so speech someone else started
 * is left alone. SayIt 0.4 has no stop-by-id: `stop` clears whatever is active. If our job ends
 * in the ~100 ms between the check and the stop, the stop can hit speech that started after it.
 */
export async function stopIfLive(host: Host, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return false
  const jobs = await recentJobs(host)
  if (!jobs.some(job => ids.includes(job.id) && isLive(job))) return false
  return stop(host)
}

/** Where SayIt's text and audio line up: one generated chunk of a few sentences. */
export type Chunk = { textStart: number; textEnd: number; audioStart: number; audioEnd: number }

/**
 * What SayIt is playing now. Times are audio seconds at 1× (they run faster than the clock at a
 * higher rate); `text` is SayIt's own cleaned text, which the chunks index.
 */
export type Playback = {
  state: string
  title: string
  elapsed: number
  duration: number
  generated: number
  rate: number
  text: string
  chunks: Chunk[]
}

/** SayIt's playback now; undefined when it cannot be read. */
export async function status(host: Host): Promise<Playback | undefined> {
  try {
    if (isPanel()) return await panelStatus(host as PanelHost)
    const ran = await host.process.run([...cli, 'status', '--json'], { timeoutMs: 5_000 })
    if (ran.exitCode !== 0) return undefined
    return parsePlayback(ran.stdout)
  } catch {
    return undefined
  }
}

export function parsePlayback(stdout: string): Playback | undefined {
  try {
    const all: unknown = JSON.parse(stdout)
    const p = (all as { playback?: Record<string, unknown> } | null)?.playback
    if (typeof p !== 'object' || p === null || typeof p.state !== 'string') return undefined
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    const chunks = Array.isArray(p.spokenChunks) ? p.spokenChunks.filter(isChunk) : []
    const spoken = typeof p.spokenText === 'string' ? p.spokenText : ''
    return {
      state: p.state,
      title: typeof p.currentTitle === 'string' ? p.currentTitle : '',
      elapsed: num(p.elapsed),
      duration: num(p.estimatedDuration),
      generated: num(p.generatedDuration),
      rate: num(p.rate) || 1,
      text: spoken,
      chunks: chunks.map(c => ({ textStart: c.textStart, textEnd: c.textEnd, audioStart: c.audioStart, audioEnd: c.audioEnd })),
    }
  } catch {
    return undefined
  }
}

function isChunk(v: unknown): v is Chunk {
  if (typeof v !== 'object' || v === null) return false
  const c = v as Record<string, unknown>
  return ['textStart', 'textEnd', 'audioStart', 'audioEnd'].every(k => typeof c[k] === 'number')
}

/** Pauses, resumes or seeks the active speech; false when SayIt said no. */
export async function control(host: Host, command: 'pause' | 'resume' | 'seek', seconds?: number): Promise<boolean> {
  // The panel's voice has no seek: its player skips by paragraph instead (panelControl).
  if (isPanel()) return command === 'seek' ? false : panelControl(host as PanelHost, command)
  const argv = [...cli, command]
  if (command === 'seek') argv.push(Math.max(0, seconds ?? 0).toFixed(2))
  try {
    const ran = await host.process.run(argv, { timeoutMs: 5_000 })
    return ran.exitCode === 0
  } catch {
    return false
  }
}

export function parseJob(stdout: string): Job | undefined {
  try {
    const job: unknown = JSON.parse(stdout)
    if (!isJobLike(job)) return undefined
    const title = (job as { title?: unknown }).title
    return typeof title === 'string' ? { id: job.id, state: job.state, title } : { id: job.id, state: job.state }
  } catch {
    return undefined
  }
}

function isJobLike(v: unknown): v is Job {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as Job).id === 'string' &&
    typeof (v as Job).state === 'string'
  )
}
