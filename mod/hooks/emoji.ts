// How emojis sound: by name ("banana emoji"), since a voice handed the character itself garbles it.
// The names are Unicode's (emoji-names.ts, generated), with friendlier ones here. Pure.

import { EMOJI_NAMES } from './emoji-names'

/** Said in place of Unicode's name, where that is a mouthful. */
const FRIENDLY = `
😀 grinning
😃 grinning
😄 grinning
😁 beaming
😆 laughing
😅 nervous laugh
😂 crying laughing
🤣 rolling laughing
😊 smiling
🙂 slight smile
🙃 upside-down smile
😉 winking
😍 heart eyes
🥰 smiling with hearts
😘 blowing a kiss
🤩 star eyes
🥳 party face
😎 cool sunglasses
😇 halo
🥲 smiling with a tear
🥹 holding back tears
😢 crying
😭 sobbing
😤 huffing
😱 screaming
🤔 thinking
🙄 eye roll
🤯 mind blown
😮‍💨 sighing
🤷 shrug
🤷‍♂ shrug
🤷‍♀ shrug
🤦 facepalm
🤦‍♂ facepalm
🤦‍♀ facepalm
👏 clapping
🙌 raised hands
🤘 rock on
☝ pointing up
👆 pointing up
👇 pointing down
👈 pointing left
👉 pointing right
🫱‍🫲 handshake
💯 one hundred
🎱 eight ball
`

/** Labels more than pictures: said on their own, every one, without "emoji". */
const MARKS = `
✅ check
✔ check
☑ check
❌ cross
❎ cross
✖ cross
⚠ warning
0⃣ zero
1⃣ one
2⃣ two
3⃣ three
4⃣ four
5⃣ five
6⃣ six
7⃣ seven
8⃣ eight
9⃣ nine
🔟 ten
#⃣ hash
*⃣ star
`

const tableOf = (list: string) =>
  list.trim().split('\n').map(line => [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)] as const)
const marks = new Map(tableOf(MARKS))
const names = new Map([...tableOf(EMOJI_NAMES), ...tableOf(FRIENDLY)])

// One picture, with what may follow it: a variation selector, a skin tone, a flag's region tags.
const PICTURE = String.raw`\p{Extended_Pictographic}[\uFE0E\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*`
const ONE = String.raw`\p{Regional_Indicator}{1,2}|[0-9#*]\uFE0F?\u20E3|${PICTURE}(?:\u200D(?:${PICTURE}|[♀♂⚕]\uFE0F?))*|\p{Emoji_Modifier}`
const EACH = new RegExp(ONE, 'gu')
/** Emojis side by side, or with only spaces between. */
const RUN = new RegExp(String.raw`(?:${ONE})(?:[ \t]*(?:${ONE}))*`, 'gu')

/** Characters that are text unless asked to be an emoji: arrows, ▶, ℹ, ♀, ■… and always © ® ™. */
const isText = (found: string) =>
  /^[©®™]/.test(found) ||
  (/^[\u2000-\u25FF\u2640\u2642\u267E\u2733\u2734\u27A1\u2934\u2935\u2B00-\u2BFF\u3030-\u32FF]\uFE0E?$/.test(found) &&
    !/^\p{Emoji_Presentation}/u.test(found))

type Piece = { said: string; kind: 'picture' | 'mark' | 'entry' | 'asIs' }

function pieceOf(found: string, hasEntry: (term: string) => boolean): Piece | undefined {
  const plain = found.replace(/[\uFE0E\uFE0F]/g, '')
  const key = plain.replace(/(?!^)\p{Emoji_Modifier}/gu, '')
  // The dictionary has its own word for it: left as the entry has it, for the dictionary to say.
  const entry = [found, plain, key, `${key}\uFE0F`].find(hasEntry)
  if (entry !== undefined) return { said: entry, kind: 'entry' }
  if (isText(found)) return { said: plain, kind: 'asIs' }
  const mark = marks.get(key)
  if (mark !== undefined) return { said: mark, kind: 'mark' }
  // A joined emoji too new for the list is said as the one it starts with.
  const name = names.get(key) ?? names.get(key.split('\u200D')[0]!)
  if (name !== undefined) return { said: name, kind: 'picture' }
  // Too new for the list: nothing, not a garble. Older symbols (★, ☐) are not emojis: left alone.
  return key.codePointAt(0)! < 0x1f000 ? { said: plain, kind: 'asIs' } : undefined
}

/** One is "fire emoji", however often repeated; two are both named; more are "several emojis". */
function together(pictures: readonly string[]): string {
  const [one, two, ...more] = new Set(pictures)
  if (two === undefined) return `${one} emoji`
  return more.length > 0 ? 'several emojis' : `${one} and ${two} emojis`
}

/** Each emoji by name; `hasEntry` tells which the dictionary already says its own way. */
export function sayEmojis(text: string, hasEntry: (term: string) => boolean): string {
  return text.replace(RUN, (run: string, ...rest: unknown[]) => {
    const at = rest.find(x => typeof x === 'number') as number
    const before = text.slice(text.lastIndexOf('\n', at - 1) + 1, at) // this line's
    const after = text.slice(at + run.length, at + run.length + 60) // enough for the next word
    const pieces = (run.match(EACH) ?? []).map(found => pieceOf(found, hasEntry)).filter(p => p !== undefined)
    if (pieces.length > 0 && pieces.every(p => p.kind === 'asIs')) {
      return run.replace(EACH, found => pieceOf(found, hasEntry)?.said ?? '') // spaces kept as written
    }

    const said: string[] = []
    for (let i = 0; i < pieces.length; i++) {
      const pictures: string[] = []
      while (pieces[i]?.kind === 'picture') pictures.push(pieces[i++]!.said)
      if (pictures.length > 0) said.push(together(pictures))
      const other = pieces[i]
      if (other && !(other.kind === 'entry' && said.at(-1) === other.said)) said.push(other.said)
    }
    const last = pieces.at(-1)
    const isMark = last?.kind === 'mark'
    // "⚠️ Warning: …" already says it; "❌ Cross-origin …" does not.
    const heading = after.match(/^[ \t]*(\p{L}+)[ \t]*(?:[:.!,—–\n]|$)/u)?.[1]
    if (isMark && heading?.toLowerCase() === last.said) said.pop()
    if (said.length === 0) return ' '

    // Heard apart from what it labels: "✅ Tests pass" → "check, Tests pass", "CI: ✅ pass" →
    // "CI: check, pass"; but "rows marked ✅ are done" runs on.
    const opens = /^[ \t]*$|[:;,.!?(—–-][ \t]*$/.test(before.slice(-20))
    const labels =
      /^[ \t]*(?!\p{Ll})[\p{L}\p{N}]/u.test(after) || (isMark && opens && /^[ \t]*["'“‘$@~#(\[/.-]*[\p{L}\p{N}]/u.test(after))
    const lead = /[\p{L}\p{N}.,;:!?)\]…]$|\S["'”’%]$/u.test(before.slice(-2)) ? ' ' : ''
    const tail = labels ? ', ' : /^[\p{L}\p{N}(\[]/u.test(after) ? ' ' : ''
    return `${lead}${said.join(', ')}${tail}`
  })
}
