// The session's past replies, for the band's picker: each turn's answer, as `turn.complete` gives
// it, found again in the transcript. Pure: the band reads the transcript and keeps the list.

/** A transcript row, as `$.session.messages` gives it. */
export type Row = { role: string; text: string; toolUses: unknown[]; toolResults?: unknown[] }

/** How many past replies the picker offers. */
export const REPLIES_KEPT = 10

/** A person's prompt: a user row that carries no tool results (an image alone has no words). */
const isPrompt = (r: Row) => r.role === 'user' && (r.toolResults?.length ?? 0) === 0

/**
 * The text Claude Code puts in a turn that ended with no words (one woken by a background task's
 * notification, say): the desktop app shows it, but it is no reply, so it is never read or listed.
 */
export const NO_RESPONSE = 'No response requested.'

/** Words worth reading: not blank, and not Claude Code's placeholder for a turn with none. */
export const isSpoken = (text: string) => text.trim() !== '' && text.trim() !== NO_RESPONSE

/** Text with no tool call after it: words before a call are mid-turn. */
const isAnswer = (r: Row) => r.role === 'assistant' && isSpoken(r.text) && r.toolUses.length === 0

/**
 * The answer ending at the last finished row of `rows`: the assistant's text after the last tool
 * round. Undefined when there is none.
 */
export function lastAnswer(rows: readonly Row[]): string | undefined {
  let end = rows.length - 1
  while (end >= 0 && !isAnswer(rows[end]!)) end -= 1
  if (end < 0) return undefined
  const parts: string[] = []
  for (let i = end; i >= 0; i -= 1) {
    const row = rows[i]!
    if (row.role !== 'assistant') break
    if (isSpoken(row.text)) parts.unshift(row.text)
    if (row.toolUses.length > 0) break // text before a tool call belongs to the round before
  }
  const answer = parts.join('\n\n')
  return answer.trim() === '' ? undefined : answer
}

/** Each turn's answer in `rows`, newest first, at most `max`. A turn begins at a person's prompt. */
export function answersIn(rows: readonly Row[], max = REPLIES_KEPT): string[] {
  const found: string[] = []
  let end = rows.length
  for (let i = rows.length - 1; i >= -1 && found.length < max; i -= 1) {
    if (i >= 0 && !isPrompt(rows[i]!)) continue
    const answer = lastAnswer(rows.slice(i + 1, end))
    if (answer !== undefined) found.push(answer)
    end = i
  }
  return found
}

const LABEL_MAX = 34

/** The picker's name for a reply: its first words as plain text, cut at a word near LABEL_MAX. */
export function replyLabel(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>|]/g, '')
    .replace(/^\s*(?:[-+•]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= LABEL_MAX) return plain
  const cut = plain.lastIndexOf(' ', LABEL_MAX - 1)
  return plain.slice(0, cut > LABEL_MAX / 2 ? cut : LABEL_MAX - 1).replace(/[\s,;:.–—-]+$/, '') + '…'
}
