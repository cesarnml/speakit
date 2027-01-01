import { expect, test } from 'claude-code/testing'

import { compileLexicon, languagesIn, optionsFor, parseCommandArgs, sayText, toSpeech } from '../hooks/speech'

const none = compileLexicon([])
const say = (text: string, ...layers: Record<string, unknown>[]) => toSpeech(text, compileLexicon(layers))

// ── Cleanup ────────────────────────────────────────────────────────────────────────────────

test('markdown marks are dropped; headings and list items end as sentences', () => {
  expect(toSpeech('## The plan\n\n- **First** step\n- *second* step.\n1. ~~third~~ one', none)).toBe(
    'The plan.\n\nFirst step.\nsecond step.\nthird one.',
  )
  expect(toSpeech('> quoted line\n\n---\n\nAfter.', none)).toBe('quoted line\n\nAfter.')
  expect(toSpeech('- [x] done\n- [ ] open', none)).toBe('done.\nopen.')
})

test('a code block becomes how long it is and in what language', () => {
  const block = '```ts\nconst a = 1\nconst b = 2\n```'
  expect(toSpeech(`Here:\n\n${block}\n\nDone.`, none)).toBe('Here:\n\ntwo lines of Typescript.\n\nDone.')
  expect(toSpeech('```\nonly\n```', none)).toBe('one line of code.')
  expect(toSpeech('```python\nprint(1)\n', none)).toBe('one line of Python.') // never closed
  const many = (n: number) => '```js\n' + 'x\n'.repeat(n) + '```'
  expect(toSpeech(many(20), none)).toBe('twenty lines of Javascript.')
  expect(toSpeech(many(21), none)).toBe('21 lines of Javascript.')
})

test('links read their words; a bare URL reads its site', () => {
  expect(toSpeech('See [the docs](https://example.com/a) and ![a chart](c.png).', none)).toBe('See the docs and a chart.')
  expect(toSpeech('Go to https://www.github.com/cesarnml/repo/pull/3, then <https://docs.python.org/3/>.', none)).toBe(
    'Go to github.com, then docs.python.org.',
  )
})

test('inline code keeps its words; identifiers split into words', () => {
  expect(toSpeech('Call `readAloud` with `last_reply` and `XMLHttpRequest`.', none)).toBe(
    'Call read Aloud with last reply and XML Http Request.',
  )
  expect(toSpeech('A plain Word, an ID, and v2 stay as they are.', none)).toBe('A plain Word, an ID, and v2 stay as they are.')
})

test('a table is named in one line, its rows not read; html tags go', () => {
  expect(toSpeech('| Name | Size |\n| --- | ---: |\n| a | 1 |', none)).toBe('A table, one row: Name, Size.')
  const rows = Array.from({ length: 20 }, (_, i) => `| ${i + 1} | \`t${i}\` | sound | ✓ |`)
  const table = ['| # | **Term** | Sounds like | |', '|---|---|---|---|', ...rows].join('\n')
  expect(toSpeech(`Pick from these:\n\n${table}\n\nDone.`, none)).toBe(
    'Pick from these:\n\nA table, twenty rows: Term, Sounds like.\n\nDone.',
  )
  expect(toSpeech('a | b\n--|--\n1 | 2\n3 | 4', none)).toBe('A table, two rows: a, b.') // no outer pipes
  expect(toSpeech('| a | b |\n|---|---|', none)).toBe('A table: a, b.')
  expect(toSpeech('Use a | b to pipe.', none)).toBe('Use a | b to pipe.') // a pipe in prose is no table
  expect(toSpeech('One<br>two <kbd>Esc</kbd>.', none)).toBe('One two Esc.')
})

// ── The dictionary ─────────────────────────────────────────────────────────────────────────

test('a sound-alike replaces the whole word only; a lowercase entry matches any case', () => {
  const d = { nginx: 'engine x', JSON: 'jay son' }
  expect(say('Restart Nginx and NGINX, not nginxes.', d)).toBe('Restart engine x and engine x, not nginxes.')
  expect(say('JSON and json.', d)).toBe('jay son and json.') // written with capitals: exact
})

test('an all-caps entry also fixes its plural with a lowercase s', () => {
  const d = { URL: 'U R L', API: 'A P I', JSON: 'jay son', nginx: 'engine x' }
  expect(say('Two URLs and an API.', d)).toBe("Two U R L's and an A P I.")
  expect(say('The APIs.', d)).toBe("The A P I's.") // not "A P Is", read "a P is"
  expect(say('The APIs.', { API: 'A-P-I' })).toBe("The A-P-I's.")
  expect(say('Two JSONs.', d)).toBe('Two jay sons.')
  expect(say('URLS and nginxs.', d)).toBe('URLS and nginxs.') // only a lowercase s, only all caps
  expect(say('URLs', d, { URLs: 'earls' })).toBe('earls') // an entry for the plural itself wins
})

test('a plural in capitals with no entry stays whole, also inside an identifier', () => {
  expect(say('Two SDKs and a userIDs list.', {})).toBe('Two SDKs and a user IDs list.')
  expect(say('userIDs', { ID: 'I-D' })).toBe("user I-D's")
  expect(say('XMLHttpRequest', {})).toBe('XML Http Request')
})

test('the say form works; phonemes alone are skipped (SayIt takes no phonemes yet)', () => {
  expect(say('GitHub and Kokoro.', { GitHub: { say: 'git hub' }, Kokoro: { phonemes: 'kˈOkəɹO' } })).toBe('git hub and Kokoro.')
})

test('a phrase entry wins over its words, so context picks the sound', () => {
  const d = { lives: 'lyves', 'lives next to': 'livz next to' }
  expect(say('She lives next to us. Nine lives.', d)).toBe('She livz next to us. Nine lyves.')
})

test('symbols match with no spaces around them, and read as words', () => {
  const d = { '⌃': 'Control', '⌥': 'Option', '⌘': 'Command' }
  expect(say('Press ⌃⌥P or ⌘.', d)).toBe('Press Control Option P or Command.')
  // The band's panel button, as base.json says it.
  expect(say('Click ▤ on the player.', { '▤': 'side panel' })).toBe('Click side panel on the player.')
})

test('a shortcut key that is also a Roman numeral is read as its letter', () => {
  const d = { '⌃': 'Control', '⌥': 'Option', '⌘': 'Command', '⇧': 'Shift' }
  expect(say('Press ⌥⌘V, then ⌘V.', d)).toBe('Press Option Command vee, then Command vee.')
  expect(say('Copy with `⌘C`, cut with ⇧⌘X.', d)).toBe('Copy with Command see, cut with Shift Command ex.')
  // Other keys, a word after a symbol, and a V standing alone are left alone.
  expect(say('⌘K, ⌘Delete, Volume V.', d)).toBe('Command K, Command Delete, Volume V.')
})

test('a shortcut written in words reads its letter too', () => {
  expect(say('Press Command V, or Option Command V.')).toBe('Press Command vee, or Option Command vee.')
  expect(say('Shift Command X, Control Option D, Fn C, Alt L, Command M')).toBe('Shift Command ex, Control Option dee, Fn see, Alt el, Command em')
  expect(say('Use Ctrl-C, Cmd+Shift+V, Command + I or ctrl+c.')).toMatch(/Ctrl see, Cmd\S*Shift vee, Command eye or ctrl/)
  // Not shortcuts, or not a key read as a number.
  expect(say('In Command I ran it. Pick option C. Command K. Command Center. Shift Ctrl.')).toBe(
    'In Command I ran it. Pick option C. Command K. Command Center. Shift Ctrl.',
  )
})

test('later layers win: your own dictionary over the packs over the base', () => {
  const base = { npm: 'N P M', repo: 'reepo' }
  const pack = { npm: 'node package manager' }
  const mine = { repo: 'reh po' }
  expect(say('npm repo', base, pack, mine)).toBe('node package manager reh po')
})

test('an entry also fixes a word inside an identifier, and its sound is not read again', () => {
  const d = { kubectl: 'kube control', JSON: 'jay son', control: 'NOPE' }
  expect(say('Run `kubectl_apply` on parseJSON.', d)).toBe('Run kube control apply on parse jay son.')
})

test('cleanup and the dictionary twice give what once gives', () => {
  const d = { nginx: 'engine x', '⌘': 'Command' }
  const once = say('## Use `nginxConfig` with ⌘K\n\n```sh\nls\n```', d)
  expect(say(once, d)).toBe(once)
})

// ── Language packs ─────────────────────────────────────────────────────────────────────────

test('the languages of a reply are those of its code blocks', () => {
  expect(languagesIn('```tsx\nx\n```\ntext `inline`\n```py\ny\n```\n```\nz\n```')).toEqual(['typescript', 'python'])
  expect(languagesIn('no code')).toEqual([])
})

// ── /speakit say ───────────────────────────────────────────────────────────────────────────

test('/speakit say takes a word then its sound, or a phrase before =', () => {
  expect(parseCommandArgs('say nginx engine x')).toEqual({ kind: 'say', term: 'nginx', sound: 'engine x' })
  expect(parseCommandArgs('say lives next to = livz next to')).toEqual({ kind: 'say', term: 'lives next to', sound: 'livz next to' })
  expect(parseCommandArgs('say "lives next to" livz next to')).toEqual({ kind: 'say', term: 'lives next to', sound: 'livz next to' })
  expect(parseCommandArgs('forget nginx')).toEqual({ kind: 'forget', term: 'nginx' })
  expect(parseCommandArgs('')).toEqual({ kind: 'toggle' })
  expect(parseCommandArgs(' Quiet ')).toEqual({ kind: 'quiet' })
  expect(parseCommandArgs('list')).toEqual({ kind: 'words' })
  expect(parseCommandArgs('say auto aw toe')).toEqual({ kind: 'say', term: 'auto', sound: 'aw toe' })
  expect(parseCommandArgs('say nginx')).toEqual({ kind: 'help' })
  expect(parseCommandArgs('dance')).toEqual({ kind: 'help' })
})

// ── Review round fixes ───────────────────────────────────────────────────────────────────

test('a leading dot keeps the space before it: .gitignore, ./bar', () => {
  expect(toSpeech('Add it to .gitignore and .env, then edit ./bar and ../baz.', none)).toBe(
    'Add it to .gitignore and .env, then edit ./bar and ../baz.',
  )
})

test('an entry that starts with a dot reads its dot: .gitignore', () => {
  const d = { '.gitignore': 'dot git ignore' }
  expect(say('Add it to .gitignore, then commit `.gitignore`.', d)).toBe('Add it to dot git ignore, then commit dot git ignore.')
})

test('tags inside inline code, and generics, keep their words', () => {
  expect(toSpeech('Wrap it in a `<div>` or `<span>`; use Vec<S> or Option<I>.', none)).toBe(
    'Wrap it in a <div> or <span>; use Vec<S> or Option<I>.',
  )
})

test('a glob keeps its star', () => {
  expect(toSpeech('Match src/*.ts and lib/*.ts, but *this* is emphasis.', none)).toBe(
    'Match src/*.ts and lib/*.ts, but this is emphasis.',
  )
})

test('a link whose address has parentheses reads its words alone', () => {
  expect(toSpeech('See [Foo](https://en.wikipedia.org/wiki/Foo_(bar)) now.', none)).toBe('See Foo now.')
})

// ── "read": past tense sounds like "red" ───────────────────────────────────────────────────

test('"read" after a helper word for the past says "red"', () => {
  expect(toSpeech("I've read it. It was read aloud. She has already read the docs.", none)).toBe(
    "I've red it. It was red aloud. She has already red the docs.",
  )
  expect(toSpeech("It hasn't been read yet, and they're read in order.", none)).toBe(
    "It hasn't been red yet, and they're red in order.",
  )
})

test('"read" after to, will, can, do and the like, or opening a sentence, stays "read"', () => {
  const present = "I want to read it. You can read the log. Did you read it? Don't read that. Let's read. Read the docs. I'll read it."
  expect(toSpeech(present, none)).toBe(present)
  expect(toSpeech('Then read the diff. A good read.', none)).toBe('Then read the diff. A good read.')
})

test('I, he, she, it or a name before "read" is the past: the present would be "reads"', () => {
  expect(toSpeech('I read the config and found the bug.', none)).toBe('I red the config and found the bug.')
  expect(toSpeech('And you didn\'t read a word of this: SpeakIt read it to you.', none)).toBe(
    'And you didn\'t read a word of this: Speak It red it to you.',
  )
  expect(toSpeech('He also read it. Claude read both files.', none)).toBe('He also red it. Claude red both files.')
  expect(toSpeech('Give the app GitHub read access. Let me read it.', none)).toBe('Give the app Git Hub read access. Let me read it.')
})

test('you, we and they read in the present unless the sentence is in the past', () => {
  expect(toSpeech('If you read the docs, they read from stdin.', none)).toBe('If you read the docs, they read from stdin.')
  expect(toSpeech('We read it yesterday. We opened the file and read it.', none)).toBe(
    'We red it yesterday. We opened the file and red it.',
  )
  expect(toSpeech('Open the file and read it.', none)).toBe('Open the file and read it.')
})

test('identifiers, read-only and code calls keep "read"', () => {
  expect(toSpeech('It is read-only; call `read()` or `readFile`, then reread.', none)).toBe(
    'It is read-only; call read() or read File, then reread.',
  )
})

test('a dictionary entry for "read" wins over the rule, and the rule is idempotent', () => {
  expect(say('I read it.', { read: 'reed' })).toBe('I reed it.')
  const once = toSpeech('SpeakIt read it to you.', none)
  expect(toSpeech(once, none)).toBe(once)
})

test('plain text is said the same way, with its punctuation left alone', () => {
  const lex = compileLexicon([{ URL: 'U R L' }])
  expect(sayText('I read the URL in parseJSON 🍌', lex)).toBe('I red the U R L in parse JSON banana emoji')
  expect(sayText('- 2 * 3 * 4 | <b> # 1', lex)).toBe('- 2 * 3 * 4 | <b> # 1') // no markdown here
})

test('the options that fit are offered while the word after /speakit is typed, and nowhere else', () => {
  const names = (draft: string, cursor = draft.length) => optionsFor(draft, cursor).map(o => o.name)
  expect(names('/speakit q')).toEqual(['quiet'])
  expect(names('/speakit S')).toEqual(['show', 'say'])
  expect(names('/speakit quiet')).toEqual([]) // typed in full: Enter sends it
  expect(names('/speakit say q')).toEqual([])
  expect(names('/speakit')).toEqual([])
  expect(names('type /speakit q')).toEqual([])
  expect(names('/speakit qu', 10)).toEqual([]) // editing in the middle
})
