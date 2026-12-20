import { expect, test } from 'claude-code/testing'

import { leftOut } from '../hooks/fit'
import { answersIn, lastAnswer, replyLabel } from '../hooks/replies'

const you = (text: string) => ({ role: 'user', text, toolUses: [] })
const result = () => ({ role: 'user', text: '', toolUses: [], toolResults: [{}] })
const says = (text: string, calls = 0) => ({ role: 'assistant', text, toolUses: Array.from({ length: calls }, () => ({})) })

test('each turn’s answer is the text after its last tool round, newest first', () => {
  const rows = [
    you('first'), says('Looking.', 1), result(), says('One.'),
    you('second'), says('Two, part a.'), says('Two, part b.'),
    you('third'), says('Checking.', 1), result(), // still going: no answer yet
  ]
  expect(answersIn(rows)).toEqual(['Two, part a.\n\nTwo, part b.', 'One.'])
  expect(answersIn(rows, 1)).toEqual(['Two, part a.\n\nTwo, part b.'])
  expect(lastAnswer(rows.slice(0, 4))).toBe('One.')
  // A prompt that is an image alone, with no words, still starts a turn.
  expect(answersIn([you('a'), says('A.'), you(''), says('B.')])).toEqual(['B.', 'A.'])
})

test('a turn with only the no-words placeholder is no answer: Latest stays the reply before it', () => {
  const rows = [
    you('first'), says('One.'),
    you('<task-notification>done</task-notification>'), says('No response requested.'),
    you('<task-notification>done</task-notification>'), says('  No response requested.\n'),
  ]
  expect(answersIn(rows)).toEqual(['One.'])
  expect(lastAnswer(rows)).toBe('One.')
  // A tool round that ends in the placeholder answers with the words before it, if any.
  expect(lastAnswer([you('go'), says('Checking.', 1), result(), says('Found it.'), says('No response requested.')])).toBe('Found it.')
  // Real short replies, and the words inside a longer one, are untouched.
  expect(answersIn([you('a'), says('No.'), you('b'), says('No response requested. Here is why.')])).toEqual(['No response requested. Here is why.', 'No.'])
})

test('a reply’s label is its first words as plain text', () => {
  expect(replyLabel('**Short** answer.')).toBe('Short answer.')
  expect(replyLabel('- [README](README.md) has `the` steps and much more besides this')).toBe('README has the steps and much…')
  expect(replyLabel('```ts\ncode\n```\nAfter the code.')).toBe('After the code.')
})

test('pieces leave in order until the rest fits; unknown room leaves none out', () => {
  const w = { report: 4, voice: 10, sayit: 4, panel: 4, speed: 6, bar: 9, time: 13 }
  expect([...leftOut(null, 30, w)]).toEqual([])
  expect([...leftOut(80, 30, w)]).toEqual([])
  expect([...leftOut(79, 30, w)]).toEqual(['report'])
  expect([...leftOut(61, 30, w)]).toEqual(['report', 'voice', 'sayit', 'panel'])
  expect([...leftOut(50, 30, w)]).toEqual(['report', 'voice', 'sayit', 'panel', 'speed', 'bar']) // the time outlasts the bar
  expect([...leftOut(10, 30, w)]).toEqual(['report', 'voice', 'sayit', 'panel', 'speed', 'bar', 'time'])
})
