// A thin client for SayIt's `sayit` CLI. SayIt (https://github.com/callebtc/sayit) owns the voice,
// the playback queue and history; Make It Known only hands it text and asks it to stop.

// The CLI ships inside the app bundle; SayIt does not put it on PATH by itself.
export const SAYIT_CLI = '/Applications/Say It.app/Contents/Helpers/SayItCLI.app/Contents/MacOS/sayit'

type RunResult = { exitCode: number; stdout: string; stderr: string }

// The slice of `$` this module needs, so it can be tested with a fake.
export type Host = {
  process: {
    run: (argv: readonly string[], init?: { stdin?: string; timeoutMs?: number }) => Promise<RunResult>
  }
}

export type Job = { id: string; state: string }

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
export async function speak(host: Host, text: string): Promise<Job | undefined> {
  const ran = await host.process.run([SAYIT_CLI, 'speak', '--detach', '--json', '--allow-long-text'], {
    stdin: text,
    timeoutMs: 10_000,
  })
  if (ran.exitCode !== 0) return undefined
  return parseJob(ran.stdout)
}

/** SayIt's recent jobs, newest first; empty when the list cannot be read. */
/** SayIt's recent jobs, newest first; undefined when SayIt could not be asked or answered oddly. */
export async function listJobs(host: Host): Promise<Job[] | undefined> {
  try {
    const ran = await host.process.run([SAYIT_CLI, 'jobs', '--json'], { timeoutMs: 5_000 })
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
  const ran = await host.process.run([SAYIT_CLI, 'stop'], { timeoutMs: 5_000 })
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

export function parseJob(stdout: string): Job | undefined {
  try {
    const job: unknown = JSON.parse(stdout)
    return isJobLike(job) ? { id: job.id, state: job.state } : undefined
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
