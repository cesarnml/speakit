import { expect, test } from 'claude-code/testing'

import { compileLexicon, toReadable, toSpeech } from '../hooks/speech'

const say = (text: string, dictionary: Record<string, unknown> = {}) => toSpeech(text, compileLexicon([dictionary]))

test('an emoji is said by name', () => {
  expect(say('I ate a 🍌 today.')).toBe('I ate a banana emoji today.')
  expect(say('Shipped🚀!')).toBe('Shipped rocket emoji!')
  expect(say('It is "done"🎉')).toBe('It is "done" party popper emoji')
  expect(say('Great (🎉).')).toBe('Great (party popper emoji).')
  expect(say('That is funny 😂')).toBe('That is funny crying laughing emoji')
  expect(say('Flying to 🇹🇭 or 🏴󠁧󠁢󠁷󠁬󠁳󠁿.')).toBe('Flying to Thailand flag emoji or Wales flag emoji.')
  expect(say('❤️ and ❤')).toBe('red heart emoji and red heart emoji')
})

test('skin tones and joined emojis are one emoji', () => {
  expect(say('👍🏽')).toBe('thumbs up emoji')
  expect(say('🤷🏻‍♀️')).toBe('shrug emoji')
  expect(say('👩🏽‍💻')).toBe('woman technologist emoji')
  expect(say('🫱🏻‍🫲🏿')).toBe('handshake emoji')
  expect(say('👨‍👩‍👧‍👦')).toBe('family emoji')
})

test('a run: repeats once, two named, three or more summed up', () => {
  expect(say('🔥🔥🔥')).toBe('fire emoji')
  expect(say('🎉🚀')).toBe('party popper and rocket emojis')
  expect(say('🔥🔥 🚀')).toBe('fire and rocket emojis')
  expect(say('Done! 🎉🚀🔥')).toBe('Done! several emojis')
  expect(say('🎉\n🚀\n🔥')).toBe('party popper emoji\nrocket emoji\nfire emoji') // lines apart: no run
})

test('status marks and number keys are labels: each said, without "emoji"', () => {
  expect(say('- ✅ tests pass\n- ❌ Lint fails')).toBe('check, tests pass.\ncross, Lint fails.')
  expect(say('✅✅❌')).toBe('check, check, cross')
  expect(say('⚠️ This deletes it.')).toBe('warning, This deletes it.')
  expect(say('⚠️ **Warning:** this deletes it.')).toBe('Warning: this deletes it.')
  expect(say('1️⃣ Build\n2️⃣ Test')).toBe('one, Build\ntwo, Test')
  expect(say('❌ Cross-origin requests fail')).toBe('cross, Cross-origin requests fail') // not "Cross:"
  expect(say('❌ `--force` is off\n✅ .env is ignored')).toBe('cross, --force is off\ncheck, .env is ignored')
  expect(say('CI: ✅ pass. Rows marked ✅ are done.')).toBe('CI: check, pass. Rows marked check are done.')
  expect(say('✅🎉🚀🔥')).toBe('check, several emojis')
})

test('an emoji that opens a line is heard apart from its heading', () => {
  expect(say('## 🚀 Launch\n\n🍌 is a fruit.')).toBe('rocket emoji, Launch.\n\nbanana emoji is a fruit.')
})

test('the dictionary wins over the name', () => {
  expect(say('A 🍌 here', { '🍌': 'potassium' })).toBe('A potassium here')
  expect(say('A ❤ here', { '❤️': 'love' })).toBe('A love here')
  expect(say('🍌🍌', { '🍌': 'potassium' })).toBe('potassium')
  expect(say('👍🏽', { '👍': 'yes' })).toBe('yes')
  expect(say('Press ▶️ or ▶.', { '▶': 'play button' })).toBe('Press play button or play button.')
})

test('text symbols are left alone; an unknown emoji is silent', () => {
  expect(say('© 2026 Acme™, a ↔ b, ★ and ☐, 3 * 4 #1')).toBe('© 2026 Acme™, a ↔ b, ★ and ☐, 3 * 4 #1')
  expect(say('Hi \u{1FAFF} there')).toBe('Hi there')
})

test('the written form keeps its emojis, and saying twice changes nothing', () => {
  expect(toReadable('Done 🎉')).toBe('Done 🎉')
  const once = say('## 🚀 Launch\n\n✅ Done 🎉🔥 ⚠️')
  expect(say(once)).toBe(once)
})
