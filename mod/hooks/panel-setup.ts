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
