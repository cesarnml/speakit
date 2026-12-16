import type { test } from 'claude-code/testing'

import { PANEL_PAGE_VERSION } from '../../hooks/panel'
import { SAYIT_CLI } from '../../hooks/sayit'

// A world with no SayIt, where the claude-artifacts server is played in memory: the user's
// artifacts (list, get, publish, declare) and one panel's database. The test sets the panel's
// presence and tells it when it "starts speaking" a reply (deletes it).

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1]
type Doc = { version: number; data: Record<string, unknown> }

const HELPER = '/helper/speakit-helper'
export const SLUG = 'panel-slug'
export const PAGE = '<!DOCTYPE html><title>SpeakIt Panel</title><meta name="speakit-panel-version" content="10">'

const out = (exitCode: number, stdout = '') => ({
  value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})
const text = (...blocks: string[]) => ({ value: { content: blocks.map(t => ({ type: 'text', text: t })), isError: false } as never })
const tagged = (lines: unknown[]) => `<untrusted-document-abc>\n${lines.map(l => JSON.stringify(l)).join('\n')}\n</untrusted-document-abc>`

type Artifact = { title: string; version: number; mine: boolean; updatedAt: string; deleted?: boolean; content?: string; capabilities?: unknown }

export function world(on: TestOn, options: { panel?: boolean; pageVersion?: number } = {}) {
  const db = new Map<string, Doc>()
  const calls: { tool: string; args: Record<string, unknown>; server?: string }[] = []
  const said: string[] = []
  const notes: { text: string; key?: string }[] = []
  const cancels: string[] = []
  const store = new Map<string, unknown>()
  if (options.panel !== false) store.set('panel', { slug: SLUG, pageVersion: options.pageVersion ?? PANEL_PAGE_VERSION, url: 'https://claude.ai/artifact/PANEL' })
  // The user's artifacts, by slug. The stored panel exists unless a test says otherwise.
  const artifacts = new Map<string, Artifact>([[SLUG, { title: 'SpeakIt Panel', version: 1, mine: true, updatedAt: '2026-12-01T00:00:00Z' }]])
  const asks: { question: string; options: string[] }[] = []
  const answer = { text: 'Not now' }
  let made = 0
  const state = { failing: false, connects: 0, publishFails: 0 } // publishFails: that many publishes are refused first
  const view = { open: false }
  // The desktop app's Artifacts pane lists only what this session published: until then, it can't be shown.
  const publishedHere = new Set<string>()

  on('fs.exists', (_, e) => ({ value: e.path.endsWith(HELPER) }))
  on('fs.read', (_, e) => {
    if (e.path.endsWith('/panel/index.html')) return { value: PAGE as never }
    throw new Error('ENOENT')
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const q = (e as unknown as { questions: { question: string; options: { label: string }[] }[] }).questions[0]
    asks.push({ question: q?.question ?? '', options: (q?.options ?? []).map(o => o.label) })
    return { result: { questions: (e as never as { questions: unknown[] }).questions, answers: { [q?.question ?? '']: answer.text } } } as never
  })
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
  // While one is set, that call waits for it: the way to the panel takes a while. `commands` and
  // `replies` hold writes there; `presence` holds reads of the panel's presence.
  const slow = { commands: undefined as Promise<void> | undefined, replies: undefined as Promise<void> | undefined, presence: undefined as Promise<void> | undefined }
  on('mcp.call', async (_, e) => {
    calls.push({ tool: e.tool, args: e.args, server: e.server })
    if (e.server === 'ccd_view') {
      // The desktop app's own panes: whether the Artifacts pane is open beside the session.
      if (e.tool === 'show_pane') {
        if (publishedHere.size === 0) return { value: { content: [{ type: 'text', text: "This session hasn't published an artifact yet, so there is nothing to show in the artifacts pane." }], isError: true } as never }
        view.open = true
      }
      if (e.tool === 'close_pane') view.open = false
      if (e.tool === 'get_layout') return text(JSON.stringify({ views: [{ placement: 'primary' }], open_panes: view.open ? ['artifact'] : [] }))
      return text(view.open ? 'Showing the artifact pane.' : 'Closed the artifact pane.')
    }
    if (state.failing) throw new Error('claude-artifacts is not connected')
    const a = e.args as { slug?: string; path?: string; collection?: string; query?: string; base_version?: string; title?: string; content?: string; capabilities?: unknown; ops?: { op: string; path: string; data?: Record<string, unknown>; ifVersion?: number }[] }
    const url = (slug: string) => (slug === SLUG ? 'https://claude.ai/artifact/PANEL' : `https://claude.ai/artifact/${slug}`)
    const summary = (slug: string, x: Artifact) => JSON.stringify({ slug, title: x.title, version: `v${x.version}`, url: url(slug) })
    if (e.tool === 'list_artifacts') {
      const found = [...artifacts].filter(([, x]) => !x.deleted && x.title.toLowerCase().includes((a.query ?? '').toLowerCase()))
      return text(JSON.stringify({ artifacts: found.map(([slug, x]) => ({ slug, title: x.title, version: `v${x.version}`, rel: x.mine ? 'mine' : 'shared', updated_at: x.updatedAt, url: url(slug) })) }))
    }
    if (e.tool === 'publish_version') {
      if (state.publishFails > 0) {
        state.publishFails--
        throw new Error('The working directory no longer leads where it did when this call was permission-checked')
      }
      if (a.slug === undefined) {
        const slug = `made-${++made}`
        artifacts.set(slug, { title: a.title ?? '', version: 1, mine: true, updatedAt: '2026-12-16T00:00:00Z', content: a.content })
        publishedHere.add(slug)
        return text(summary(slug, artifacts.get(slug)!))
      }
      const x = artifacts.get(a.slug)
      if (!x || x.deleted) return { value: { content: [{ type: 'text', text: 'not found' }], isError: true } as never }
      if (a.base_version !== `v${x.version}`) return { value: { content: [{ type: 'text', text: '{"error":{"code":"conflict"}}' }], isError: true } as never }
      x.version++
      x.content = a.content
      publishedHere.add(a.slug)
      return text(summary(a.slug, x))
    }
    const x = artifacts.get(a.slug ?? '')
    if (!x || x.deleted) return { value: { content: [{ type: 'text', text: 'not found' }], isError: true } as never }
    if (e.tool === 'get_artifact') return text(summary(a.slug ?? '', x))
    if (e.tool === 'declare_capabilities') {
      x.version++
      x.capabilities = a.capabilities
      return text(summary(a.slug ?? '', x))
    }
    if (e.tool === 'db_get') {
      if (slow.presence && a.path === 'panel/presence') await slow.presence
      const d = db.get(a.path ?? '')
      return d ? text(JSON.stringify({ exists: true, version: d.version }), tagged([d.data])) : text('{"exists":false}')
    }
    if (e.tool === 'db_list') {
      const docs = [...db].filter(([p]) => p.startsWith(`${a.collection}/`)).map(([p, d]) => ({ id: p.split('/')[1], version: d.version, data: d.data }))
      return docs.length ? text(JSON.stringify({ count: docs.length, nextCursor: '' }), tagged(docs)) : text('{"docs":[],"nextCursor":""}')
    }
    if (e.tool === 'db_write') {
      if (slow.commands && (a.ops ?? []).some(op => op.path.startsWith('commands/'))) await slow.commands
      if (slow.replies && (a.ops ?? []).some(op => op.path.startsWith('replies/') && op.op === 'set')) await slow.replies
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
    store,
    artifacts,
    asks,
    answer,
    calls,
    view,
    said,
    notes,
    cancels,
    state,
    slow,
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

