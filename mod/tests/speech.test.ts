import { expect, test } from 'claude-code/testing'

import { compileLexicon, languagesIn, parseCommandArgs, toSpeech } from '../hooks/speech'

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

test('table rows read as lists; html tags go', () => {
  expect(toSpeech('| Name | Size |\n| --- | ---: |\n| a | 1 |', none)).toBe('Name, Size.\na, 1.')
  expect(toSpeech('One<br>two <kbd>Esc</kbd>.', none)).toBe('One two Esc.')
})

// ── The dictionary ─────────────────────────────────────────────────────────────────────────

test('a sound-alike replaces the whole word only; a lowercase entry matches any case', () => {
  const d = { nginx: 'engine x', JSON: 'jay son' }
  expect(say('Restart Nginx and NGINX, not nginxes.', d)).toBe('Restart engine x and engine x, not nginxes.')
  expect(say('JSON and json.', d)).toBe('jay son and json.') // written with capitals: exact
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
  expect(parseCommandArgs('')).toEqual({ kind: 'list' })
  expect(parseCommandArgs('say nginx')).toEqual({ kind: 'help' })
  expect(parseCommandArgs('dance')).toEqual({ kind: 'help' })
})

// ── Review round fixes ───────────────────────────────────────────────────────────────────

test('a leading dot keeps the space before it: .gitignore, ./bar', () => {
  expect(toSpeech('Add it to .gitignore and .env, then edit ./bar and ../baz.', none)).toBe(
    'Add it to .gitignore and .env, then edit ./bar and ../baz.',
  )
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
