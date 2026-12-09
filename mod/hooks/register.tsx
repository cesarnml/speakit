import { atom, read, update } from 'claude-code'
import type { Register, StateDollar, StoreDeleteCall, StoreGetCall, StoreSetCall } from 'claude-code'

import { SAYIT_CLI, speak, stopIfLive } from './sayit'
import type { Host } from './sayit'

// Build step 4: speak each finished reply while auto-read is on; stop it when a new prompt goes in.
// Viewed-session rules, the player and text cleanup come in later steps (README.md, "Build order").

// Shared by every session through $.store (each desktop session is its own process):
const AUTO_READ_KEY = 'autoRead' // the global switch; unset means on
const READING_KEY = 'readingJobs' // ids of the SayIt jobs replies were sent as, newest first
const PROMPTS_KEY = 'promptSeq' // bumped by each person's prompt in any session
const KEEP_JOBS = 5

// Mirrors in $.state, so a write redraws the hint line. A draw may not write state, so the
// mirrors are synced in events instead: session start, reply end, prompt, and a click.
const autoRead = atom({ plugin: 'make-it-known', key: 'autoRead' } as const, true)
const hasSayIt = atom({ plugin: 'make-it-known', key: 'hasSayIt' } as const, true)

// Prompts that mean "the person moved on": their own submissions, not notifications or peers.
const PERSON_ORIGINS = new Set(['composer', 'bridge', 'sdk'])

const GET_SAYIT = 'Make It Known reads replies aloud with SayIt, which is not installed: github.com/callebtc/sayit'

// Per-process memory; a hot reload starts it over. The store's PROMPTS_KEY covers other
// sessions; this covers a prompt in this session before its store write lands.
const session = { promptCount: 0 }

type StoreHost = { store: { get: StoreGetCall; set: StoreSetCall; delete: StoreDeleteCall } }
type ToastHost = { ui: { toast: (text: string) => unknown } }
type FsHost = { fs: { exists: (path: string) => Promise<boolean> } }

async function isAutoReadOn($: StoreHost): Promise<boolean> {
  return (await $.store.get(AUTO_READ_KEY)) !== false
}

async function promptSeq($: StoreHost): Promise<number> {
  const seq = await $.store.get(PROMPTS_KEY)
  return typeof seq === 'number' ? seq : 0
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

/** Stops the reply being read, whichever session started it, if it is still speaking. */
async function stopReading($: Host & StoreHost): Promise<void> {
  const { ids, version } = await readingJobs($)
  if (ids.length === 0) return
  // Forget them only if no session recorded a newer job meanwhile; the stop below covers both.
  await $.store.delete(READING_KEY, { ifVersion: version })
  await stopIfLive($, ids)
}

/** Sends a finished reply to SayIt, unless auto-read is off or a prompt overtakes it. */
async function readAloud($: Host & StoreHost & ToastHost & FsHost & StateDollar, text: string): Promise<void> {
  const localAtStart = session.promptCount
  const [isOn, seqAtStart] = await Promise.all([isAutoReadOn($), promptSeq($)])
  await update($, autoRead, () => isOn)
  if (!isOn || !(await read($, hasSayIt))) return
  if (session.promptCount !== localAtStart) return // overtaken before SayIt heard of it

  let job
  try {
    job = await speak($, text)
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
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const [isOn, found] = await Promise.all([isAutoReadOn($), $.fs.exists(SAYIT_CLI).catch(() => true)])
    await update($, autoRead, () => isOn)
    await update($, hasSayIt, () => found)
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
    const { Box, Button, Text } = $.ui.resolve(e)
    const isOn = await read($, autoRead)
    const found = await read($, hasSayIt)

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

    const label = !found ? '〰 no SayIt' : isOn ? '〰 live' : '〰 off'
    return (
      <Box flexDirection="row">
        <Button key="auto-read" plain dimColor={!found || !isOn} label={label} onPress={toggle} />
        <Text> </Text>
        {await next(e)}
      </Box>
    )
  })
}
