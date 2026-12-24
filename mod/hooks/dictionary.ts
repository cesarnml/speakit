// The pronunciation dictionary's files: the bundled base and language packs (in the mod's own
// `dictionary/` folder) and the person's own, which always wins. The rules live in speech.ts.

import { compileLexicon, languagesIn } from './speech'
import type { Lexicon } from './speech'

/** The person's own dictionary, under their home folder. */
export const MY_DICTIONARY = '.config/speakit/dictionary.json'
/** Where a fix can be shared with everyone: the person's own choice, never automatic. */
export const SHARE_AT = 'https://github.com/cesarnml/speakit/issues'

export type DictionaryHost = {
  plugin: { root: string }
  env: { get: (name: string) => Promise<string | undefined> }
  fs: {
    read: (path: string) => Promise<unknown>
    write: (path: string, text: string) => Promise<unknown>
    exists: (path: string) => Promise<boolean>
    rename: (from: string, to: string) => Promise<unknown>
  }
}

async function readText($: DictionaryHost, path: string): Promise<string | undefined> {
  try {
    const text = await $.fs.read(path)
    return typeof text === 'string' ? text : undefined
  } catch {
    return undefined // missing or unreadable: that layer is empty
  }
}

function parse(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined || text.trim() === '') return undefined
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

export async function myDictionaryPath($: DictionaryHost): Promise<string | undefined> {
  const home = await $.env.get('HOME').catch(() => undefined)
  return home ? `${home.replace(/\/$/, '')}/${MY_DICTIONARY}` : undefined
}

// The files are small and read for each reply; they are compiled again only when one changed.
let compiled: { key: string; lexicon: Lexicon } | undefined

/** The dictionary for this reply: base, the packs of its code's languages, then the person's own. */
export async function lexiconFor($: DictionaryHost, reply: string): Promise<Lexicon> {
  const folder = `${$.plugin.root}/dictionary`
  const mine = await myDictionaryPath($)
  const paths = [`${folder}/base.json`, ...languagesIn(reply).map(l => `${folder}/packs/${l}.json`), mine]
  const texts = await Promise.all(paths.map(p => (p ? readText($, p) : undefined)))
  const key = JSON.stringify([paths, texts])
  if (compiled?.key !== key) compiled = { key, lexicon: compileLexicon(texts.map(t => parse(t) ?? {})) }
  return compiled.lexicon
}

/** The person's own entries, or why they cannot be read. */
export async function myEntries($: DictionaryHost): Promise<{ path: string; entries: Record<string, unknown> } | { error: string }> {
  const path = await myDictionaryPath($)
  if (!path) return { error: 'SpeakIt could not find your home folder.' }
  const text = await readText($, path)
  if (text === undefined && (await $.fs.exists(path).catch(() => true))) {
    // There but unreadable: writing now would replace it with one entry.
    return { error: `SpeakIt could not read ${tilde(path)}; check its permissions first.` }
  }
  if (text === undefined || text.trim() === '') return { path, entries: {} }
  const entries = parse(text)
  // A file the person broke by hand is never overwritten: they would lose their entries.
  return entries ? { path, entries } : { error: `${tilde(path)} is not a JSON object; fix it by hand first.` }
}

const tilde = (path: string) => path.replace(/^\/(?:Users|home)\/[^/]+/, '~')

/** Saved whole or not at all: written beside it, then moved into place in one step. */
async function save($: DictionaryHost, path: string, entries: Record<string, unknown>) {
  const aside = `${path}.${Date.now().toString(36)}.tmp`
  await $.fs.write(aside, `${JSON.stringify(entries, null, 2)}\n`)
  await $.fs.rename(aside, path)
}

/** Adds or replaces one of the person's own entries. Answers what to tell them. */
export async function addEntry($: DictionaryHost, term: string, sound: string): Promise<string> {
  const t = term.trim()
  const s = sound.trim()
  if (t === '' || s === '') return 'Give a word or phrase and how it should sound.'
  const mine = await myEntries($)
  if ('error' in mine) return mine.error
  await save($, mine.path, { ...mine.entries, [t]: s })
  return (
    `Saved: "${t}" now sounds like "${s}" (in ${tilde(mine.path)}). It applies from the next reply read.\n` +
    `To share it with everyone, you can open an issue at ${SHARE_AT}.`
  )
}

/** Takes one of the person's own entries away. */
export async function removeEntry($: DictionaryHost, term: string): Promise<string> {
  const t = term.trim()
  const mine = await myEntries($)
  if ('error' in mine) return mine.error
  if (!Object.prototype.hasOwnProperty.call(mine.entries, t)) return `"${t}" is not in your dictionary (${tilde(mine.path)}).`
  const { [t]: _gone, ...rest } = mine.entries
  await save($, mine.path, rest)
  return `Removed "${t}" from your dictionary.`
}

/** The person's own entries, one per line, and how to add more. */
export async function listEntries($: DictionaryHost): Promise<string> {
  const mine = await myEntries($)
  if ('error' in mine) return mine.error
  const lines = Object.entries(mine.entries).map(([t, e]) => `  ${t} → ${typeof e === 'string' ? e : JSON.stringify(e)}`)
  return [
    lines.length > 0 ? `Your pronunciations (${tilde(mine.path)}):\n${lines.join('\n')}` : 'Your dictionary is empty.',
    '',
    HELP,
  ].join('\n')
}

export const HELP = [
  '/speakit                                  shows or hides the player above the prompt',
  '/speakit show | hide                      the same, one way only',
  '/speakit auto                             reads every reply aloud',
  '/speakit quiet                            stops reading now, and stops reading new replies',
  '/speakit say <word> <sounds like>        e.g. /speakit say nginx N gin X',
  '/speakit say <phrase> = <sounds like>    e.g. /speakit say lives next to = livz next to',
  '/speakit forget <word or phrase>',
  '/speakit words                            lists your own entries',
  'Yours always win over the bundled dictionary.',
  '/speakit bug                              drafts a bug report you check before it is sent',
  '/speakit panel                            opens your SpeakIt Panel, set up if you have none',
].join('\n')
