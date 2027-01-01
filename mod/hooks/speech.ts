// What a reply sounds like: markdown read as speech, code blocks summed up, links read as their
// words or site, identifiers split into words, emojis named (emoji.ts), and the pronunciation
// dictionary applied. Pure: the dictionary's files are read in dictionary.ts.
//
// The rewrite is done once, on the reply as Claude wrote it, before SayIt hears it. Re-speaks
// (seeks, a new speed) slice the text SayIt reports it spoke, which is already rewritten, so they
// never pass through here again; still, running it twice gives what once gives.

import { sayEmojis } from './emoji'

/** A dictionary entry: a sound-alike spelling, or `{ say }`; `{ phonemes }` waits until SayIt takes phonemes. */
export type Entry = string | { say?: string; phonemes?: string }
export type Dictionary = Record<string, Entry>

/** A dictionary compiled for one pass over a text. */
export type Lexicon = { pattern: RegExp; terms: Map<string, string>; anyCase: Map<string, string>; size: number }

// ── Languages ──────────────────────────────────────────────────────────────────────────────

/** A code block's tag → [pack name, the name read aloud: one word each, so no identifier split]. */
// Small counts as words: a voice can slur a lone digit in a long reply ("3 lines" heard as "X lines").
const COUNT_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']

const LANGUAGES: Record<string, [string, string]> = {}
for (const [pack, spoken, tags] of [
  ['typescript', 'Typescript', 'ts tsx typescript mts cts'],
  ['javascript', 'Javascript', 'js jsx javascript mjs cjs node'],
  ['python', 'Python', 'py python python3 ipython'],
  ['shell', 'shell', 'sh bash zsh shell console fish powershell ps1'],
  ['swift', 'Swift', 'swift'],
  ['rust', 'Rust', 'rs rust'],
  ['go', 'Go', 'go golang'],
  ['java', 'Java', 'java'],
  ['kotlin', 'Kotlin', 'kt kotlin'],
  ['ruby', 'Ruby', 'rb ruby'],
  ['c', 'C', 'c h'],
  ['cpp', 'C plus plus', 'cpp c++ cc hpp cxx'],
  ['csharp', 'C sharp', 'cs csharp c#'],
  ['php', 'P H P', 'php'],
  ['sql', 'S Q L', 'sql'],
  ['html', 'H T M L', 'html xml svg'],
  ['css', 'C S S', 'css scss sass less'],
  ['json', 'jay son', 'json jsonc json5'],
  ['yaml', 'yammel', 'yaml yml'],
  ['toml', 'tom ul', 'toml'],
  ['markdown', 'markdown', 'md markdown mdx'],
  ['diff', 'diff', 'diff patch'],
] as const) {
  for (const tag of tags.split(' ')) LANGUAGES[tag] = [pack, spoken]
}

const FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*\n([\s\S]*?)(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm

/** The packs a reply turns on: the languages of its code blocks, in order, once each. */
export function languagesIn(text: string): string[] {
  const found: string[] = []
  for (const m of text.matchAll(FENCE)) {
    const pack = LANGUAGES[(m[2] ?? '').toLowerCase()]?.[0]
    if (pack && !found.includes(pack)) found.push(pack)
  }
  return found
}

// ── The dictionary ─────────────────────────────────────────────────────────────────────────

const WORDISH = /^[A-Za-z0-9].*[A-Za-z0-9]$|^[A-Za-z0-9]$/s
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A lowercase entry matches any case: each letter a class of both. */
const anyCasePattern = (s: string) =>
  [...s].map(ch => (/[a-z]/.test(ch) ? `[${ch}${ch.toUpperCase()}]` : escape(ch))).join('')
const isLower = (s: string) => s === s.toLowerCase()
/** `URL`, `UUID`, `K8S`: all caps, two or more, ending in a letter. Their plural (`URLs`) matches too. */
const isAllCaps = (s: string) => /^[A-Z][A-Z0-9]*[A-Z]$/.test(s)

function soundOf(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry.trim() || undefined
  if (entry && typeof entry === 'object' && typeof (entry as { say?: unknown }).say === 'string') {
    return (entry as { say: string }).say.trim() || undefined
  }
  return undefined // phonemes alone: SayIt has no way to take them yet
}

/** Any run of letters, digits and underscores that starts with a letter: an identifier, maybe. */
const IDENTIFIER = '(?<![A-Za-z0-9_])[A-Za-z][A-Za-z0-9_]*(?![A-Za-z0-9_])'

/**
 * Compiles dictionary layers, the first lowest: base, then packs, then the person's own, which
 * wins. Longer entries come first in the pattern, so a phrase beats its own words.
 */
export function compileLexicon(layers: readonly Record<string, unknown>[]): Lexicon {
  const terms = new Map<string, string>()
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) continue
    for (const [key, entry] of Object.entries(layer)) {
      const term = key.trim()
      const sound = soundOf(entry)
      if (term === '') continue
      if (sound === undefined) terms.delete(term) // a later layer can take an entry away
      else terms.set(term, sound)
    }
  }
  const anyCase = new Map<string, string>()
  for (const [term, sound] of terms) if (isLower(term)) anyCase.set(term, sound)
  const alternatives = [...terms.keys()]
    .sort((a, b) => b.length - a.length)
    .map(term => {
      const body = isLower(term) ? anyCasePattern(term) : isAllCaps(term) ? `${escape(term)}s?` : escape(term)
      // Words match whole; symbols (⌘, ⌃) match wherever they are, no spaces needed.
      return WORDISH.test(term) ? `(?<![A-Za-z0-9_])${body}(?![A-Za-z0-9_])` : body
    })
  const pattern = new RegExp([...alternatives.map(a => `(?:${a})`), IDENTIFIER].join('|'), 'g')
  return { pattern, terms, anyCase, size: terms.size }
}

/** Said letter by letter: `U R L`, `A-P-I`. */
const SPELLED = /^[A-Z](?:[ -][A-Z])+$/

/** The sound of one matched term: exact first, then a lowercase entry, then an all-caps one's plural. */
function lookUp(lex: Lexicon, found: string): string | undefined {
  const sound = lex.terms.get(found) ?? lex.anyCase.get(found.toLowerCase())
  if (sound !== undefined || !found.endsWith('s')) return sound
  const stem = found.slice(0, -1)
  const single = isAllCaps(stem) ? lex.terms.get(stem) : undefined
  if (single === undefined) return undefined
  return SPELLED.test(single) ? `${single}'s` : `${single}s` // "A P Is" would be read "a P is"
}

/** `parseJSON` → parse JSON, `last_reply` → last reply, `XMLHttpRequest` → XML Http Request. */
function splitIdentifier(word: string): string[] {
  return word
    .split('_')
    .flatMap(part => part.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' '))
    .flatMap(part => /^[A-Z]{2,}s$/.test(part) ? part : part.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ')) // SDKs stays whole
    .filter(Boolean)
}

/** One pass: each entry and identifier is rewritten once, and what it becomes is not read again. */
function applyLexicon(text: string, lex: Lexicon): string {
  return text.replace(lex.pattern, found => {
    const sound = lookUp(lex, found)
    if (sound !== undefined) return WORDISH.test(found) ? sound : ` ${sound} `
    if (!/[a-z0-9][A-Z]|[A-Z][A-Z][a-z]|_/.test(found)) return found // a plain word
    return splitIdentifier(found)
      .map(part => lookUp(lex, part) ?? part)
      .join(' ')
  })
}

// ── Cleanup ────────────────────────────────────────────────────────────────────────────────

/** `https://www.github.com/a/b` → github.com */
function siteOf(url: string): string {
  const host = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0] ?? ''
  return host.replace(/^www\./i, '').replace(/:\d+$/, '').replace(/^[^@]*@/, '')
}

const HTML_TAGS =
  'a|abbr|b|br|code|del|details|div|em|hr|i|img|ins|kbd|li|mark|ol|p|pre|s|small|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul'
const ENDS_SENTENCE = /[.!?:;…]["')\]]*$/

function codeBlock(lang: string, body: string): string {
  const lines = body.replace(/\n$/, '').split('\n').length
  const spoken = LANGUAGES[lang.toLowerCase()]?.[1] ?? 'code'
  return `${(lines >= 1 && COUNT_WORDS.at(lines - 1)) || lines} ${lines === 1 ? 'line' : 'lines'} of ${spoken}.`
}

/** Markdown read as speech. */
function cleanMarkdown(input: string): string {
  let text = input.replace(/\r\n?/g, '\n')
  text = text.replace(FENCE, (_m, _fence: string, lang: string, body: string) => codeBlock(lang ?? '', body ?? ''))
  // Links and pictures read their words; URLs, their site.
  // An address may hold one level of parentheses (Wikipedia's Foo_(bar)).
  const target = String.raw`\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)`
  text = text.replace(new RegExp(String.raw`!\[([^\]]*)\]` + target, 'g'), '$1')
  text = text.replace(new RegExp(String.raw`\[([^\]]+)\]` + target, 'g'), '$1')
  text = text.replace(/<((?:https?|ftp):\/\/[^>\s]+)>/gi, (_m, url: string) => siteOf(url))
  text = text.replace(/\b(?:https?|ftp):\/\/[^\s<>()]+[^\s<>().,;:!?'"]/gi, url => siteOf(url))
  // Inline code: its words, without the ticks, kept aside so no markdown or html rule touches it.
  const codes: string[] = []
  text = text.replace(/(`+)([^`\n]+?)\1/g, (_m, _t: string, code: string) => `\u0001${codes.push(code.trim()) - 1}\u0001`)
  // Html, written in lowercase as Markdown has it (so Vec<S> stays): a break is a space, other known tags go.
  text = text.replace(/<br\s*\/?>/g, ' ')
  text = text.replace(new RegExp(`</?(?:${HTML_TAGS})(?:\\s[^>\\n]*)?/?>`, 'g'), '')

  text = readTables(text)

  const lines = text.split('\n').flatMap(line => {
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return [] // a rule
    if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-') && line.includes('|')) return []
    let out = line
    let isItem = false
    const heading = out.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/)
    if (heading) {
      out = heading[1] ?? ''
      isItem = true
    }
    out = out.replace(/^\s*(?:>\s?)+/, '')
    const item = out.match(/^\s*(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/)
    if (item) {
      out = item[1] ?? ''
      isItem = true
    }
    if (/^\s*\|.*\|\s*$/.test(out)) {
      out = out.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()).filter(Boolean).join(', ')
      isItem = true
    }
    out = stripEmphasis(out).trimEnd()
    if (isItem && out.trim() !== '' && !ENDS_SENTENCE.test(out)) out += '.'
    return [out]
  })
  return lines.join('\n').replace(/\u0001(\d+)\u0001/g, (_m, i: string) => codes[Number(i)] ?? '')
}

const TABLE_ROW = /^\s*\|.*\|\s*$|^[^|\n]*[^\\|\n]\|[^\n]*$/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/
const isTableLine = (line: string) => line.includes('|') && TABLE_ROW.test(line)
/** A header row's names; a column only numbering the rows (#, No.) has none worth saying. */
const columnsOf = (row: string) =>
  row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/)
    .map(c => stripEmphasis(c.trim().replace(/\\\|/g, '|')).replace(/[.:]+$/, ''))
    .filter(c => c !== '' && !/^(#|no|n)$/i.test(c))

/**
 * A table is named, not read: heard cell by cell it is a spreadsheet read aloud. One line says how
 * many rows and what its columns are, as a code block says how long it is, so the listener knows
 * there is one to look at. "| Term | Says |" over two rows → "A table, two rows: Term, Says."
 */
function readTables(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i] ?? ''
    const rule = lines[i + 1] ?? ''
    if (!(isTableLine(head) && TABLE_RULE.test(rule) && rule.includes('-') && rule.includes('|'))) {
      out.push(head)
      continue
    }
    let j = i + 2
    while (j < lines.length && isTableLine(lines[j] ?? '')) j++
    const rows = j - i - 2
    const columns = columnsOf(head)
    const size = rows === 0 ? '' : `, ${(rows <= 20 && COUNT_WORDS[rows - 1]) || rows} ${rows === 1 ? 'row' : 'rows'}`
    out.push(`A table${size}${columns.length > 0 ? `: ${columns.join(', ')}` : ''}.`)
    i = j - 1
  }
  return out.join('\n')
}

function stripEmphasis(s: string): string {
  return s
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/~~(?=\S)([^\n]*?\S)~~/g, '$1')
    .replace(/(^|[^\w*/.])\*(?=\S)([^*\n]*?\S)\*(?![\w*/.])/g, '$1$2') // not a glob's star: src/*.ts
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')
}

// ── "read": "reed" or "red" ───────────────────────────────────────────────────────────────
// Voices say "reed" every time. The words just before it usually tell the past apart, so the
// past is respelled "red". What stays unclear ("you read the docs") keeps "reed", the commoner.

const words = (s: string) => new Set(s.split(' '))
/** Before "read": a present or infinitive follows. */
const READ_PRESENT = words('to will would can could should must might may shall do does did let\'s lets please cannot')
/** Before "read": a perfect or a passive follows, so the past participle. */
const READ_PAST = words('have has had having been was were is are am be being get gets got gotten getting')
/** A subject whose present would be "reads", or that is "I" in a reply about work done. */
const READ_SUBJECT_PAST = words('i he she it claude speakit')
const READ_SUBJECT = words('you we they who')
/** Skipped on the way back to the word that decides. */
const READ_SKIP = words('already just never not also all actually carefully quickly first only now ever once both each still really fully then next')
const PAST_VERB = /^(?:[a-z]{2,}[^e\W]ed|[a-z]+ied|found|saw|ran|got|made|wrote|took|went|did|had|said|told|thought|knew|left|put|set|kept|built|sent|spent|began|brought|caught|felt|heard|held|lost|meant|met|paid|sat|stood|understood|came|became)$/
const PAST_TIME = /\b(?:yesterday|ago|earlier|last (?:night|week|month|year|time)|this morning)\b/i

function readSound(before: string, after: string): 'red' | 'read' {
  const clause = before.split(/[.!?:;\n]/).pop() ?? ''
  const all = clause.match(/[A-Za-z][A-Za-z']*/g) ?? []
  let i = all.length - 1
  while (i >= 0 && READ_SKIP.has(all[i]!.toLowerCase())) i--
  if (i < 0) return 'read' // opens the sentence: "Read the docs."
  const raw = all[i]!
  const w = raw.toLowerCase().replace(/[’]/g, "'")
  if (READ_PRESENT.has(w) || /'ll$|'d$/.test(w)) return 'read'
  if (w.endsWith("n't")) return /^(?:has|have|had|was|were|is|are)n't$/.test(w) ? 'red' : 'read'
  if (READ_PAST.has(w) || /'ve$|'re$|'m$/.test(w) || (/'s$/.test(w) && w !== "let's")) return 'red'
  if (READ_SUBJECT_PAST.has(w)) return 'red'
  if (READ_SUBJECT.has(w)) return PAST_TIME.test(clause + (after.split(/[.!?\n]/)[0] ?? '')) ? 'red' : 'read'
  if (w === 'and' || w === 'or' || w === 'but') {
    // "We opened the file and read it": the first verb sets the tense.
    const [subject, verb] = all.slice(0, 2).map(x => x.toLowerCase())
    return (READ_SUBJECT_PAST.has(subject ?? '') || READ_SUBJECT.has(subject ?? '')) && PAST_VERB.test(verb ?? '') ? 'red' : 'read'
  }
  // A name mid-sentence: "SpeakIt read it to you."
  if (/^[A-Z]/.test(raw) && i > 0 && /^\s+(?:it|them|the|a|an|this|that|these|those|your|my|our|its|both|all|every|each|through|over)\b/i.test(after)) return 'red'
  return 'read'
}

/** Respells past-tense "read" as "red". Leaves read-only, read(), readFile and reread alone. */
function readTense(text: string, lex: Lexicon): string {
  if (lex.terms.has('read') || lex.terms.has('Read')) return text // the person's own fix wins
  return text.replace(/(?<![A-Za-z0-9_.\/'’-])read(?![A-Za-z0-9_'’(-]|\.[A-Za-z])/g, (found, at: number, all: string) =>
    readSound(all.slice(Math.max(0, at - 200), at), all.slice(at + found.length, at + found.length + 200)) === 'red' ? 'red' : found,
  )
}

// ── Shortcut keys ─────────────────────────────────────────────────────────────────────────
// Voices read a lone capital that is also a Roman numeral as a number: "Command V" is heard as
// "Command the fifth". After a modifier, as a symbol or a word, such a key is spelled as its letter name.

const ROMAN_KEYS: Record<string, string> = { I: 'eye', V: 'vee', X: 'ex', L: 'el', C: 'see', D: 'dee', M: 'em' }

/**
 * The same key after a modifier's name: "Command V", "Option + Command + V", "Ctrl-C", "Cmd+Shift+V".
 * The name is capitalized, or joined to the key by + or -, so "shift I made" and "option C" are left
 * alone; and "I" needs the join, since "Command I ran" is a sentence.
 */
const KEY_AFTER_WORD =
  /(?<![A-Za-z0-9_])((?:Command|Cmd|Control|Ctrl|Option|Opt|Alt|Shift|Fn)(?=[ +-])|(?:command|cmd|control|ctrl|option|opt|alt|shift|fn)(?=[ ]?[+-]))(?:[ ]?[+-][ ]?([IVXLCDM])|[ ]([VXLCDM]))(?![A-Za-z0-9_'’])/g

/** `⌥⌘V` → `⌥⌘ vee`; "Command V" → "Command vee"; `⌘K` and `⌘Enter` stay as they are. */
function keyLetters(text: string): string {
  return text
    .replace(/([⌃⌥⌘⇧]+)([IVXLCDM])(?![A-Za-z0-9_])/g, (_m, mods: string, key: string) => `${mods} ${ROMAN_KEYS[key]}`)
    .replace(KEY_AFTER_WORD, (_m, mod: string, joined?: string, spaced?: string) => `${mod} ${ROMAN_KEYS[(joined ?? spaced)!]}`)
}

/** The reply as it should sound: cleaned, then each term and identifier read by the dictionary. */
export function toSpeech(text: string, lexicon: Lexicon): string {
  return sayText(cleanMarkdown(text), lexicon)
}

/**
 * Plain text as it should sound: everything but the markdown. Cesar's sites load this from `main`
 * when they build (the narrator), along with compileLexicon and the dictionary's files, so keep
 * both exports, and keep this file's imports to its own folder.
 */
export function sayText(text: string, lexicon: Lexicon): string {
  const words = readTense(keyLetters(text), lexicon)
  return tidy(applyLexicon(sayEmojis(words, term => lexicon.terms.has(term)), lexicon))
}

/**
 * The reply as written, for the eye: the markdown cleaned as for speech (so its paragraphs line up
 * with the spoken form's), with no respelling ("read" stays "read", SayIt stays SayIt).
 */
export function toReadable(text: string): string {
  return tidy(cleanMarkdown(text))
}

function tidy(spoken: string): string {
  return spoken
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])(?=\s|$)/g, '$1') // "Command ." from a symbol's padding; .gitignore keeps its space
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ── /speakit ──────────────────────────────────────────────────────────────────────────────

export type SpeakitCommand =
  | { kind: 'say'; term: string; sound: string }
  | { kind: 'forget'; term: string }
  | { kind: PlainCommand }
  | { kind: 'toggle' }
  | { kind: 'help' }

type PlainCommand = 'show' | 'hide' | 'auto' | 'quiet' | 'words' | 'panel' | 'bug'

/** What can follow `/speakit `, as the typeahead offers it, most wanted first. */
export const COMMAND_OPTIONS: readonly { name: PlainCommand | 'say' | 'forget'; does: string }[] = [
  { name: 'show', does: 'Show the player above the prompt' },
  { name: 'hide', does: 'Hide the player; replies are still read aloud' },
  { name: 'auto', does: 'Read every reply aloud' },
  { name: 'quiet', does: 'Stop reading now, and stop reading new replies' },
  { name: 'say', does: 'Fix how a word sounds: say <word> <sounds like>' },
  { name: 'forget', does: 'Remove one of your fixes: forget <word>' },
  { name: 'words', does: 'List the words you have fixed' },
  { name: 'panel', does: 'Open the SpeakIt Panel beside your session, or set it up' },
  { name: 'bug', does: 'Draft a bug report' },
]

/** The options that go on from what is typed after `/speakit `, while the first word is typed. */
export function optionsFor(draft: string, cursor: number) {
  const typed = draft.slice(0, cursor).match(/^\s*\/speakit\s+(\S+)$/i)?.[1]?.toLowerCase()
  if (typed === undefined || cursor !== draft.length) return []
  return COMMAND_OPTIONS.filter(o => o.name.startsWith(typed) && o.name !== typed)
}

const PLAIN: ReadonlySet<string> = new Set(['show', 'hide', 'auto', 'quiet', 'words', 'panel', 'bug'])

/**
 * `say <word> <sounds like…>`, `say <phrase> = <sounds like…>`, `say "<phrase>" <sounds like…>`,
 * `forget <term>`, one word that stands alone (`show`, `quiet`…), or nothing: the player, toggled.
 */
export function parseCommandArgs(args: string): SpeakitCommand {
  const trimmed = args.trim()
  if (trimmed === '') return { kind: 'toggle' }
  const word = trimmed.toLowerCase()
  if (word === 'list') return { kind: 'words' }
  if (PLAIN.has(word)) return { kind: word as PlainCommand }
  const [verb = '', ...rest] = trimmed.split(/\s+/)
  const body = trimmed.slice(verb.length).trim()
  if (verb === 'forget' && body !== '') return { kind: 'forget', term: unquote(body) }
  if (verb !== 'say' || rest.length < 2) return { kind: 'help' }
  let term: string
  let sound: string
  const eq = body.indexOf('=')
  const quoted = body.match(/^"([^"]+)"\s+(.+)$/) ?? body.match(/^'([^']+)'\s+(.+)$/)
  if (eq > 0) {
    term = body.slice(0, eq).trim()
    sound = body.slice(eq + 1).trim()
  } else if (quoted) {
    term = quoted[1]!.trim()
    sound = quoted[2]!.trim()
  } else {
    term = rest[0]!
    sound = rest.slice(1).join(' ')
  }
  term = unquote(term)
  sound = unquote(sound)
  return term && sound ? { kind: 'say', term, sound } : { kind: 'help' }
}

const unquote = (s: string) => s.replace(/^(["'])(.*)\1$/, '$2').trim()
