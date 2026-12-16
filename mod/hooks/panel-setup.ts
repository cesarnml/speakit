import { declarePanel, findArtifacts, getArtifact, publishPage } from './artifacts'
import type { McpHost } from './artifacts'
import { PANEL_PAGE_VERSION } from './panel'

// SpeakIt Panel's place in the user's account: which artifact is theirs, kept in the shared store
// so every session (and a reload) finds it.

/** In `$.store` (shared): `{ slug, pageVersion, url }` of the user's SpeakIt Panel. */
export const PANEL_KEY = 'panel'

export type StoredPanel = { slug: string; pageVersion: number; url: string }
type StoreGet = { store: { get: (key: string) => Promise<unknown> } }

export async function storedPanel($: StoreGet): Promise<StoredPanel | undefined> {
  const v = (await $.store.get(PANEL_KEY).catch(() => undefined)) as Partial<StoredPanel> | undefined
  if (typeof v?.slug !== 'string' || v.slug === '') return undefined
  return { slug: v.slug, pageVersion: typeof v.pageVersion === 'number' ? v.pageVersion : 0, url: typeof v.url === 'string' ? v.url : '' }
}

export async function panelSlug($: StoreGet): Promise<string | undefined> {
  return (await storedPanel($))?.slug
}

// ── Setting it up, finding it again, keeping its page current ─────────────────────────────────

export const PANEL_TITLE = 'SpeakIt Panel'

type SetupHost = McpHost & {
  store: { get: (key: string) => Promise<unknown>; set: (key: string, value: unknown) => Promise<unknown>; delete: (key: string) => Promise<unknown> }
  fs: { read: (path: string) => Promise<string> }
  plugin: { root: string }
}

/**
 * The user's panel. A stored one is checked, and forgotten once deleted; with none stored, the
 * newest artifact the user owns titled exactly SpeakIt Panel is adopted (made on another Mac, or
 * before the store was cleared). Unsure (the server erred) keeps what is stored.
 */
export async function findPanel($: SetupHost): Promise<{ slug: string; url: string } | undefined> {
  const kept = await storedPanel($)
  if (kept !== undefined) {
    const now = await getArtifact($, kept.slug).catch(() => null)
    if (now === null) return { slug: kept.slug, url: kept.url }
    if (now !== undefined) return { slug: kept.slug, url: now.url || kept.url }
    await $.store.delete(PANEL_KEY).catch(() => undefined)
  }
  // A listing that fails throws: "couldn't look" must not read as "none", or a second panel is made.
  const mine = (await findArtifacts($, PANEL_TITLE))
    .filter(a => a.mine && a.title === PANEL_TITLE)
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  const newest = mine[0]
  if (newest === undefined) return undefined
  const url = newest.url ?? ''
  // Its page may be older than this mod's: version 0 has the next session start bring it up to date.
  await $.store.set(PANEL_KEY, { slug: newest.slug, pageVersion: 0, url } satisfies StoredPanel)
  return { slug: newest.slug, url }
}

/** Publishes the panel page into the user's account, private to them, and keeps where it is. */
export async function createPanel($: SetupHost): Promise<{ slug: string; url: string }> {
  const content = await $.fs.read(`${$.plugin.root}/panel/index.html`)
  const made = await publishPage($, { content, title: PANEL_TITLE, icon: 'speaker' })
  await declarePanel($, made.slug, made.version)
  await $.store.set(PANEL_KEY, { slug: made.slug, pageVersion: PANEL_PAGE_VERSION, url: made.url } satisfies StoredPanel)
  return { slug: made.slug, url: made.url }
}

/**
 * A stored panel whose page is older than this mod's is republished, and declared again. With
 * `always`, it is republished even when current: the desktop app's Artifacts pane lists only what
 * the session published, so a panel made in an earlier session can't be shown until then. True once
 * published.
 */
export async function ensurePanelCurrent($: SetupHost, always = false): Promise<boolean> {
  const kept = await storedPanel($)
  if (kept === undefined || kept.pageVersion > PANEL_PAGE_VERSION || (!always && kept.pageVersion === PANEL_PAGE_VERSION)) return false // never an older page over a newer
  const now = await getArtifact($, kept.slug)
  if (now === undefined) return false
  const content = await $.fs.read(`${$.plugin.root}/panel/index.html`)
  const done = await publishPage($, { content, slug: kept.slug, baseVersion: now.version })
  await declarePanel($, kept.slug, done.version)
  await $.store.set(PANEL_KEY, { slug: kept.slug, pageVersion: PANEL_PAGE_VERSION, url: done.url || kept.url } satisfies StoredPanel)
  return true
}
