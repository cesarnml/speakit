# SpeakIt mod: handoff, 2026-12-09 evening

Read `notes/handoff-2026-12-09.md` first for the design rules, the checks and the background. This note says what changed since, and what's next.

Nothing is pushed since `8ba18e7`. Push only when the user says so.

## Done since c15caf8 (all local, on main)
- `27dd0ae` Every write to `player` goes through `showPlayer`, which re-anchors the clock. The `bar` atom carries the anchor, and the clock reads only from it.
- `79d3849` The terminal bar counts on from the anchor.
- `a3b5438` A speed or seek chosen while paused waits for ▶ (`rateOnResume`, `respeakOnResume`). ▶ falls back to `resume` when a re-speak can't start.
- `5d99a9e` Each band draw hands the Clients the anchor counted on to now, with a fresh seq, so a rebuilt band shows the real time. `countOn` ticks every 250 ms and redraws only on a visible change.
- `b85bcf7` Test typing.
- `80c15ad` A paused seek back holds through the follower's checks. ⏸ during a refused ▶ re-speak stays paused. ▶ within the 500 ms speed settle uses that speed. ■ while a re-speak starts stops it (`session.stops`).
- `a0810dd` Layout: the wordmark slot is 9 cells, so the bubble is centred over the prompt's +. The clock is 10 cells off the terminal, with no spacer before the pill; the pill is 5 cells. Hovers keep 17 and 6 spaces.

Checks: 119 tests pass, tsc is clean, validate passes with its usual warnings.

**The user confirmed in the app:** the hover flicker while playing is gone, and the band layout looks good.

**Why the band went missing early this session:** the mod loads through a symlink in each session's mods folder, `~/.claude/dev-mods/<session id>/make-it-known -> /Users/cesar/code/make-it-known/mod`. A new session starts with an empty folder. If the band is missing, load the `plugin-authoring` skill, then add that symlink for the current session; it loads when the turn ends.

## Next, in order

1. **Fix the round-two Claude review's findings** (Sonnet, both confirmed with failing scratch tests):
   - **Seek during an in-flight re-speak.** ±10 or a bar click while `respeakFrom` awaits `speak` uses the old `session.offset`, and the seek lands on the new job: you ask for 0:13 and get 0:17. Fix: hold or skip seeks while a re-speak is in flight (for example a `session.respeaking` flag), or apply them once the new follower sets `offset`. Test both the speed-click case and the ▶-with-chosen-speed case.
   - **Stale `pendingRate` label.** Paused, choose a speed (settled), then SayIt resumes from outside: the label shows 1.5× while the audio plays at 1×, and the next ⏸▶ re-speaks at 1.5. Fix: when `takeReport` sees `playing`, clear `rateOnResume`, `respeakOnResume` and `pendingRate`. Also clear `pendingRate` in `applyRate`'s paused branch.
   - Check while there:
     - A refused ▶ re-speak saves `RATE_KEY` and `idleShown` before the refusal, then plays at the old speed.
     - ■ between `respeakFrom`'s generation check and `followPlayback` can bring the player back briefly.
     - A refused ▶ after a seek back shows the sought time for up to 2 s.
2. **Fix the Codex review's findings** (report copied at the end of this note): a delayed re-speak's `speak` accepted after a newer reply cancels that reply (High; serialize SayIt starts); after a reload at a nonzero offset, `session.reply` is missing, so a seek before the offset moves the time but sends nothing (Medium). Its `tsc` run failed for lack of network, so it type-checked nothing.
3. **Design, Question 1 of ~2:** centre the progress bar between 10↻ and the time.
   - Today it's about 12 px from 10↻ and 21 px from the time: the 128 px drawn bar sits at the left of its 16-cell slot.
   - Recommendation: on desktop, centre the drawn bar in its slot and drop the spacer Text before it, for about 15 px / 13 px. Leave the terminal as is.
   - The user hasn't answered yet. Ask before changing it, in the "Question N of ~M" format.
4. **Design, Question 2:** the stop square is a little light: 11 units in a 24 viewBox, about 9 px, against the pause bars' 14 units. Proposal: about 12 units (85% of the bar height). Ask first.
5. Then a review round (Claude Sonnet medium + Codex gpt-6-luna xhigh), patch, and repeat until clean.
6. Update the decisions doc artifact, which is out of date: https://claude.ai/artifact/3oaf3zkpg5fi5Jy4WKNfBB

## Measured layout (from the user's 2× screenshots; a desktop cell is about 9 px, a hover space about 5 px)
- The bubble's centre is within 1 px of the +'s.
- The bubble is inset about 11.5 px from the band's left edge and from its top.
- From the wordmark text to ↺10: about 18 px.
- The icons are about 26 px apart, centre to centre.
- From the time to the pill: about 22 px.

## Codex review report (gpt-6-luna, xhigh), copied verbatim from its output

## Confirmed bugs

1. **High — a delayed re-speak can cancel a newer reply** in [register.tsx](mod/hooks/register.tsx:458). If a speed change’s `speak()` is delayed before SayIt accepts it, a newer reply can start first. When the old re-speak is accepted later, its `--interrupt` cancels the newer job; the generation check then returns without stopping the stale job. The player follows the canceled job and disappears while stale audio continues.

   Serialize SayIt starts so an older request cannot be accepted after a newer one. A generation check after `speak()` returns cannot undo an interrupt that already happened.

   **Scratch repro:** add a gate before the fake SayIt creates a job (`speakBeforeGates`, awaited at the start of the fake `speak` handler, plus `holdSpeakBeforeStart()`), then run:

   ```ts
   test('a delayed re-speak cannot take over after a newer reply starts', async ($, on) => {
     const { clock, s, ui } = await playing($, on)
     s.audio.get('job-1')!.elapsed = 3
     await clock.advance(2_000)
     const held = s.holdSpeakBeforeStart()
     await press(ui, 'speed')
     await clock.advance(600)
     await $.turn.complete(reply('A newer reply.'))
     await clock.settle()
     held.open()
     await clock.settle()
     expect(s.jobs.find(j => j.id === 'job-2')?.state).toBe('playing')
     await ui.unmount()
   })
   ```

   It fails: job 2 is `canceled`.

2. **Medium — seeking before the current segment stops working after reload** in [register.tsx](mod/hooks/register.tsx:208), [register.tsx](mod/hooks/register.tsx:408), and [register.tsx](mod/hooks/register.tsx:520). Reload adoption restores the segment offset, but `session.reply` is only restored when the offset is zero. A seek before that offset makes `wordIn()` return `undefined`; `seekTo()` has already moved the displayed time, then silently sends nothing to SayIt.

   Preserve and restore the original reply mapping across reloads, or prevent the seek from appearing to succeed until that mapping is available.

   **Scratch repro:**

   ```ts
   test('after reload, seeking before a re-spoken segment replays earlier text', async ($, on) => {
     const { clock, s, ui } = await playing($, on)
     s.audio.get('job-1')!.elapsed = 3
     await clock.advance(2_000)
     await press(ui, 'speed')
     await clock.advance(600)
     await clock.settle()
     await $.session.start(start())
     await clock.settle()

     const before = s.speaks().length
     await scrub(ui, 1)
     await clock.settle()
     expect(s.speaks().length).toBe(before + 1)
     expect(speaksWith(s).at(-1)?.text).toBe(STORY)
     await ui.unmount()
   })
   ```

   It fails: no new `speak` is sent.

## Test gaps

- Cover reversed SayIt acceptance order for re-speaks versus new replies, and for two replies.
- Cover reload adoption at a nonzero offset, including seek-back and ±10 behavior.
- Specify what the player should do when SayIt refuses a paused seek-back.

The baseline suite passes **119 tests**. I found no confirmed bug in `clock.tsx` or `scrub.tsx`. The TypeScript check could not complete: `npx` hit npm registry DNS failure (`ENOTFOUND`), and the elevated retry was rejected. Scratch edits were removed; the working tree is clean.
