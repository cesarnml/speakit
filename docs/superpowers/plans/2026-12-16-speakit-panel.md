# SpeakIt Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When SayIt is not installed, SpeakIt reads replies in a Claude voice through the user's own SpeakIt Panel artifact, opened beside their session.

**Architecture:** A third voice, `panel`, beside SayIt and the Mac helper. It answers the same speak, status, jobs, stop and control calls `sayit.ts` already routes. Instead of running a process, it writes to the panel artifact's database through `$.mcp.call('claude-artifacts', …)`, and works out timing on its own estimate. The panel page (shipped in the mod and published into the user's account) listens to that database, speaks with the `tts` capability, highlights what it reads, and reports its state in one presence document.

**Tech Stack:** TypeScript Claude Code mod (`claude-code` hooks API, `claude-code/testing`), the `claude-artifacts` MCP server (`db_get`, `db_list`, `db_write`, `publish_version`, `declare_capabilities`, `get_artifact`, `list_artifacts`), a plain HTML artifact page using `claude.use('tts')` and `claude.use('db')`.

**Spec:** `docs/superpowers/specs/2026-12-16-speakit-panel-design.md` (read it first; this plan argues from it). Spike page for reference: `notes/spike-claude-voice/index.html`.

## Global Constraints

- Feature and artifact name: **SpeakIt Panel** (title exactly `SpeakIt Panel`).
- Voice order: SayIt → SpeakIt Panel (panel set up and `claude-artifacts` connected) → Mac voice only when neither can exist.
- Lean player with the panel: play/pause, stop, speed, skip by **paragraph**; no progress bar, no time.
- Panel speeds: **1×, 1.25×, 1.5×** (the voice accepts 0.7–1.5). SayIt and the Mac voice keep 1×, 1.5×, 2×.
- Panel not live → the reply waits: the band says "Reply waiting", and a notification says `Open SpeakIt Panel to hear it`. Arming the panel plays it.
- Setup ask text, exactly: `SayIt isn't installed. Hear replies in a Claude voice in a SpeakIt Panel?`. Options: `Set up`, `Get SayIt`, `Not now`, `Don’t ask again`. Same cadence as today's SayIt offer: once a session, at most once a day.
- Presence is live when `state !== 'closed'` and `now - seenAt <= 90_000` ms. The panel refreshes `seenAt` every 60 s while armed.
- Waiting watch: read presence every 5 s, for at most 10 minutes, only while a reply waits.
- Pickup check: about 6 s after writing a reply, read it back. If it's still there, hold it as waiting.
- Text per line sent to the voice: at most 1,800 characters (the voice's cap is 2,000).
- Database rules: `replies`, `commands` and `panel` are each `read: "owner", write: "owner"`.
- Network: nothing is read while idle. While playing, one presence read near the estimated end and one after each command.
- Work on a branch `speakit-panel`. Commit in small steps and never push. Bump the mod to `0.1.23` in the final task.
- Checks, run in `mod/`: `claude plugin test .`, `npx -y -p typescript tsc -p .`, `claude plugin validate .`.

## Review Focus

1. **The panel closes moments before a reply** (presence still looks live). The reply must end up "waiting", not lost. Test in Task 5.
2. **A new prompt while a reply waits.** The waiting label and the watch stop, and the stale reply is deleted, so arming later doesn't read an old answer. Test in Task 5.
3. **One very long paragraph, or one sentence over 1,800 characters** (a pasted log line). It's split into lines the voice accepts, and no text is dropped. Test in Task 3.
4. **The artifacts server is missing or errors mid-session.** No crash and no silent hang: that reply shows a toast, and the next reply re-picks the voice. Test in Task 5.
5. **The user deleted their panel, or has two named "SpeakIt Panel".** A deleted one is forgotten and the ask comes back. With two, the newest one the user owns is adopted. Test in Task 6.

---

### Task 1: Prove the artifact calls from a mod and record their answers

The spike proved only `db_write`. Everything later parses these answers, so record real ones first.

**Files:**
- Create (throwaway, outside the repo): `/Users/cesar/.claude/dev-mods/af3b054c-a77c-403f-97ee-7867061be093/panel-probe/` (manifest, `hooks/hooks.json`, `hooks/register.tsx`)
- Delete: the spike mod folder `…/af3b054c-a77c-403f-97ee-7867061be093/cv-bridge/`
- Create: `mod/tests/fixtures/artifacts/{publish,declare,get,list,db_get,db_get_missing,db_list,db_write,db_write_error}.json`

**Interfaces:**
- Produces: fixture files, each the exact `McpToolResult` (`{ content, isError }`) a call returned, as JSON.

- [ ] **Step 1:** Create branch `speakit-panel`. Delete the `cv-bridge` dev mod.
- [ ] **Step 2:** Write `panel-probe`, a mod with one command `/panelprobe`. Through `$.mcp.call('claude-artifacts', tool, args)` it runs, in order:
  1. `publish_version` with `title: 'SpeakIt Panel probe'`, `icon: 'speaker'` and a ~40 KB HTML page.
  2. `declare_capabilities` with `{tts:{}, db:{rules:[{path:'replies',read:'owner',write:'owner'}]}}` and the returned version.
  3. `get_artifact`.
  4. `list_artifacts` with `{query:'SpeakIt Panel'}`.
  5. `db_write` set `replies/a`.
  6. `db_get` on `replies/a` and on `replies/none`.
  7. `db_list` on `replies`.
  8. `db_write` set `replies/a` again with no `ifVersion` (the expected error).

  It writes each result to `/private/tmp/claude-501/s/949989738364/scratchpad/probe/<name>.json` with `$.process.run(['/bin/sh','-c','cat > …'], {stdin})`.
- [ ] **Step 3:** Ask the user to type `/panelprobe`. Then confirm that every file exists and none has `isError` except `db_write_error`. If `publish_version` or `declare_capabilities` was refused or prompted, **stop and report**: the spec's fallback (Claude publishes the page in the session) replaces Task 6's publish path.
- [ ] **Step 4:** Copy the files into `mod/tests/fixtures/artifacts/`, replacing the probe artifact's slug with `SLUG` and any user ids or emails with placeholders. Delete the probe mod. Ask the user to delete the probe artifact.
- [ ] **Step 5:** Commit: `test(panel): record claude-artifacts answers as fixtures`.

### Task 2: A typed client for the artifacts server

**Files:**
- Create: `mod/hooks/artifacts.ts`
- Test: `mod/tests/artifacts.test.ts`

**Interfaces:**
- Produces (all exported from `artifacts.ts`):
  - `const ARTIFACTS = 'claude-artifacts'`
  - `type McpHost = { mcp: { call: (server: string, tool: string, args?: Record<string, unknown>) => Promise<{ content?: readonly unknown[]; isError?: boolean }> } }`
  - `class ArtifactsError extends Error { code?: string }`, thrown when `isError` is true or an answer cannot be parsed.
  - `parseAnswer(r): { summary: Record<string, unknown>; docs: Record<string, unknown>[] }`: `summary` is the JSON before the `<untrusted-document-…>` tag, and `docs` is one parsed object per line inside it.
  - `dbGet(h: McpHost, slug: string, path: string): Promise<{ exists: boolean; version?: number; data?: Record<string, unknown> }>`
  - `dbList(h, slug, collection: string): Promise<{ id: string; version: number; data: Record<string, unknown> }[]>`
  - `dbCreate(h, slug, path: string, data: Record<string, unknown>): Promise<void>`: a `set` with no `ifVersion` (new documents only).
  - `dbDelete(h, slug, path: string, version: number): Promise<void>`
  - `findArtifacts(h, query: string): Promise<{ slug: string; title: string; mine: boolean; version?: string; updatedAt?: string }[]>`
  - `getArtifact(h, slug): Promise<{ version: string; title: string; url: string } | undefined>`: `undefined` when it's gone or soft-deleted.
  - `publishPage(h, page: { content: string; title?: string; icon?: string; slug?: string; baseVersion?: string }): Promise<{ slug: string; version: string; url: string }>`
  - `declarePanel(h, slug: string, baseVersion: string): Promise<{ version: string }>`: declares exactly `{tts:{}, db:{rules:[…the three owner-only rules…]}}`.

- [ ] **Step 1: Write failing tests.** Each test loads a Task 1 fixture and answers `mcp.call` with it through an `on('mcp.call', …)` fake, the way `auto-read.test.tsx` fakes `process.run`.
  - `'db_get reads exists, version and data'`: `dbGet` on `db_get.json` gives `exists: true`, a numeric `version`, and `data` equal to the fixture's document.
  - `'a missing document reads as not there'`: `db_get_missing.json` gives `{ exists: false }`.
  - `'db_list gives id, version and data per document'`
  - `'an error answer throws ArtifactsError'`: `db_write_error.json` rejects with `ArtifactsError`.
  - `'publish and declare return slug and version'`
  - `'find keeps the user’s own artifacts with their slugs'`
  - `'the panel declaration is owner-only on all three paths'`: asserts the exact `capabilities` argument `declarePanel` sends.
- [ ] **Step 2:** Run `claude plugin test .` and confirm the new tests fail (module missing).
- [ ] **Step 3:** Implement `artifacts.ts` to the signatures above. The answer text is in `content[].text` blocks: join them, then split on the first `<untrusted-document-` tag.
- [ ] **Step 4:** Run `claude plugin test .` and `npx -y -p typescript tsc -p .`. Both pass.
- [ ] **Step 5:** Commit: `feat(panel): claude-artifacts client`.

### Task 3: The panel voice's pure parts

**Files:**
- Create: `mod/hooks/panel.ts` (pure part in this task)
- Test: `mod/tests/panel.test.ts`

**Interfaces:**
- Produces:
  - `const PANEL = 'panel'`: the `useVoice` prefix that marks the panel voice.
  - `const PANEL_RATES = [1, 1.25, 1.5]`
  - `const PANEL_CPS = 15`: characters per second at 1×, the helper's `CHARS_PER_SECOND`.
  - `const LINE_MAX = 1800`, `LIVE_MS = 90_000`
  - `type Presence = { armedAt: number; seenAt: number; state: 'listening' | 'reading' | 'paused' | 'closed'; reply?: string; paragraph?: number; paragraphs?: number; error?: string }` (`error: 'rate_limited'` while the voice is refusing)
  - `toLines(text: string): string[]`: paragraphs (blank-line separated) up to `LINE_MAX`. A longer paragraph splits at sentence ends. A sentence longer than `LINE_MAX` splits at the last space before the cap, or hard at the cap. Empty pieces are dropped, and `toLines(t).join(' ')` keeps every word of `t`.
  - `isLive(p: Presence | undefined, now: number): boolean`
  - `estimate(lines: readonly string[], rate: number, playedMs: number): { elapsed: number; duration: number; line: number; chunks: Chunk[] }`: seconds at 1× (the `Playback` convention). One `Chunk` per line, with audio times at `PANEL_CPS`.

- [ ] **Step 1: Write failing tests:**
  - `'short paragraphs stay one line each'`: `toLines('A.\n\nB.')` → `['A.', 'B.']`
  - `'a long paragraph splits at sentence ends under the cap'`: every line is ≤ 1800 characters and the words are unchanged.
  - `'a 5,000-character sentence with no punctuation still splits, losing nothing'` (Review Focus 3)
  - `'presence is live only when fresh and not closed'`: 89 s fresh → true, 91 s → false, `closed` → false, `undefined` → false.
  - `'the estimate walks the lines at 15 characters a second, scaled by rate'`: two 150-character lines at rate 1 give duration 20 and line 1 at `playedMs` 12000. At rate 1.5 after 6,700 ms (10.05 s of 1× audio), it's line 1.
- [ ] **Step 2:** Run the tests and confirm they fail.
- [ ] **Step 3:** Implement the five exports.
- [ ] **Step 4:** Run the tests and confirm they pass.
- [ ] **Step 5:** Commit: `feat(panel): line splitting, liveness and timing estimate`.

### Task 4: The SpeakIt Panel page

**Files:**
- Create: `mod/panel/index.html` (rewritten from the spike; no `desktop` or `room`)
- Modify: `mod/hooks/panel.ts`: add `PANEL_PAGE_VERSION = 1`. The page carries the same number in `<meta name="speakit-panel-version" content="1">`.

**Interfaces:**
- Consumes the database layout from the spec:
  - `replies/<id>`: `{ id, at, lines: string[], rate? }`
  - `commands/<id>`: `{ id, at, op: 'pause'|'resume'|'stop'|'rate'|'skip', value? }`, where `skip` takes `value: +1 | -1` (paragraphs).
  - `panel/presence`: the `Presence` shape above, kept with `ifVersion`.
- Produces: a page that, once armed:
  - speaks the newest reply in `replies`, and deletes each reply document when it starts speaking it
  - acts on each `commands` document, then deletes it
  - writes `panel/presence` on arm, on each state or paragraph change, every 60 s, and `closed` on `pagehide`
  - deletes everything in `replies` but the newest when it arms

- [ ] **Step 1:** Write the page to the spec's "The panel page" section. Requirements:
  - A **Start listening** button arms the page: the voice needs one click per load.
  - Voice picker: My voice, buttery, airy, glassy or rounded, kept in `localStorage` with try/catch.
  - The reply's text, current paragraph highlighted (from `onLine`). A softer mark on the estimated sentence comes from `onPosition` ms × `15` chars/s × rate.
  - A status line: Listening, Reading, Paused, or `Claude's voice is busy; try again shortly` on `rate_limited`.
  - A link to SayIt for a local voice.
  - SpeakIt teal `#13A08F`, light and dark. Use the `<title>` `SpeakIt Panel` and a `claude:search` meta.
  - All database values are set with `textContent`.
- [ ] **Step 2:** Verify by hand. Publish it over the spike artifact (`cbc0bbcd-111d-4bb8-beaa-d6c1e733936a`) with `publish_files`, then `declare_capabilities` with `tts` and the owner-only `db` rules. Ask the user to open it beside the session and press Start listening. Then, with the session's `db_write`:
  - create `replies/t1` with two lines; it speaks, and `replies/t1` is gone
  - create `commands/c1 {op:'skip', value:1}`; it jumps a paragraph
  - create `{op:'rate', value:1.5}`; it speeds up
  - create `{op:'stop'}`; it stops

  `db_get panel/presence` shows `state` and `paragraph` changing. Closing the panel leaves `state: 'closed'`.
- [ ] **Step 3:** Commit: `feat(panel): the SpeakIt Panel page`.

### Task 5: The panel voice in the player, with waiting and pickup

**Files:**
- Modify: `mod/hooks/panel.ts`: the networked part
- Modify: `mod/hooks/sayit.ts`: route to the panel when `cli[0] === PANEL`
- Modify: `mod/hooks/register.tsx`: `findVoice`, `speakOrFallBack` and `startReading`'s catch; holding for the panel; the stop on prompt
- Test: `mod/tests/panel-voice.test.tsx`

**Interfaces:**
- Consumes: Task 2's client and Task 3's pure functions.
- Produces (in `panel.ts`):
  - `usePanel(slug: string | undefined): void`: the panel's slug, which `findVoice` sets
  - `class PanelNotArmed extends Error { job: Job }`: the reply was written but nobody is listening
  - `panelSpeak(h: McpHost, text: string, rate?: number): Promise<Job>`: writes `replies/<id>` with `toLines(text)`, reads presence, and throws `PanelNotArmed` when `!isLive`
  - `panelStatus(h: McpHost, now: number): Promise<Playback | undefined>`: local estimate. It reads presence only when `elapsed >= duration - 1` or after a command, and reports `idle` once presence shows the reply is over.
  - `panelJobs(h)`, `panelStop(h)`, `panelControl(h, op: 'pause' | 'resume' | 'rate' | 'skip', value?: number): Promise<boolean>`: each writes one `commands/<id>`
  - `pickedUp(h, id: string): Promise<boolean>`: true when `replies/<id>` is gone
  - `forgetReply(h, id: string): Promise<void>`
- `sayit.ts`: `speak`, `listJobs`, `stop`, `status` and `control` call the `panel*` functions when `cli[0] === PANEL`. `Host` becomes `Host & Partial<McpHost>`. `seek` is not used with the panel.
- `register.tsx`:
  - `findVoice` returns `'sayit' | 'panel' | 'mac' | undefined`. It returns `'panel'` when SayIt is absent, a panel slug is stored (Task 6's `panelSlug($)`), and `$.mcp.connect(ARTIFACTS)` reports connected.
  - On `PanelNotArmed`: call `holdForPanel($, job)`. It works like `holdForMic`, with the note `Open SpeakIt Panel to hear it`, and starts `watchPanel($, job)`.
  - `watchPanel` reads presence every 5 s for at most 10 minutes. When the panel is live, it clears waiting and calls `followPlayback($, job, rate)`.
  - After a reply is written, schedule a `pickedUp` check at 6 s. If it returns false, call `holdForPanel`.
  - On a person's prompt with a reply waiting: `forgetReply`, stop the watch, `clearWaiting`.
  - A presence read showing `error: 'rate_limited'` toasts `Claude's voice is busy; try again shortly` once per reply.

- [ ] **Step 1: Write failing tests** in a fake world: `mcp.call` answers from an in-memory database plus a scripted presence, and `process.run` has no SayIt CLI. Tests:
  - `'with no SayIt and a live panel, a finished reply is written as lines and the player plays'`
  - `'with the panel not live, the reply waits with "Open SpeakIt Panel to hear it" and plays once the panel arms'`
  - `'a reply the panel never picks up is held as waiting after the check'` (Review Focus 1)
  - `'a new prompt while waiting deletes the waiting reply and stops watching'` (Review Focus 2)
  - `'the watch gives up after 10 minutes without reading again'`: use the fake clock
  - `'nothing is read from the panel while idle'`: count `mcp.call` while no reply is playing; it must be 0
  - `'the artifacts server failing shows a toast and the next reply picks the voice again'` (Review Focus 4)
  - `'stop, pause and speed reach the panel as commands'`
  - `'a busy voice reported by the panel shows one toast'`
- [ ] **Step 2:** Run the tests and confirm they fail.
- [ ] **Step 3:** Implement the `panel.ts` additions, the routing in `sayit.ts`, and the `register.tsx` changes above. Keep SayIt and Mac paths unchanged: the existing tests must still pass.
- [ ] **Step 4:** Run `claude plugin test .` (all pass) and `tsc` (clean).
- [ ] **Step 5:** Commit: `feat(panel): read replies through SpeakIt Panel, waiting for it when closed`.

### Task 6: Setup, updates and `/speakit panel`

**Files:**
- Create: `mod/hooks/panel-setup.ts`
- Modify: `mod/hooks/register.tsx`: replace `offerSayIt`'s question when there's no panel, add `/speakit panel`, and update `HELP`
- Test: `mod/tests/panel-setup.test.ts`

**Interfaces:**
- Consumes: Task 2's `findArtifacts`, `getArtifact`, `publishPage`, `declarePanel`, and Task 4's page file and `PANEL_PAGE_VERSION`.
- Produces:
  - `PANEL_KEY = 'panel'` in `$.store` (shared): `{ slug: string; pageVersion: number; url: string }`
  - `panelSlug($): Promise<string | undefined>`
  - `findPanel($): Promise<{ slug: string; url: string } | undefined>`: checks the stored slug with `getArtifact`, and forgets it if gone. If none is stored, it uses `findArtifacts('SpeakIt Panel')` and adopts the newest one the user owns.
  - `createPanel($): Promise<{ slug: string; url: string }>`: reads `${$.plugin.root}/panel/index.html`, then `publishPage` with title `SpeakIt Panel` and icon `speaker`, then `declarePanel`, then stores it.
  - `ensurePanelCurrent($): Promise<void>`: when the stored `pageVersion < PANEL_PAGE_VERSION`, it republishes with `baseVersion` from `getArtifact` and declares again.
  - `offerPanel($)`: the ask in Global Constraints. `Set up` → `createPanel`, then a toast with the link: `Open SpeakIt Panel beside your session and press Start listening: <url>`. `Get SayIt` → today's behaviour. `Don’t ask again` → stored as today.
  - `/speakit panel` → `findPanel`, or `createPanel` when there's none; the answer gives the link.

- [ ] **Step 1: Write failing tests:**
  - `'no SayIt and no panel: the first reply asks once with Set up, Get SayIt, Not now'`
  - `'Set up publishes the page as SpeakIt Panel, declares tts and owner-only db, and stores it'`
  - `'a deleted panel is forgotten and the ask returns'` (Review Focus 5)
  - `'with two SpeakIt Panels the newest one owned is adopted'` (Review Focus 5)
  - `'a newer page version republishes over the stored panel'`
  - `'/speakit panel answers the link, creating the panel when there is none'`
- [ ] **Step 2:** Run the tests and confirm they fail.
- [ ] **Step 3:** Implement the functions above. Call `ensurePanelCurrent` at `session.start` when a panel is stored, without waiting for it.
- [ ] **Step 4:** Run `claude plugin test .` and `tsc`.
- [ ] **Step 5:** Commit: `feat(panel): set up and update SpeakIt Panel, /speakit panel`.

### Task 7: The lean player with the panel

**Files:**
- Modify: `mod/hooks/player.ts`: `nextRate(rate, rates = RATES)`
- Modify: `mod/hooks/register.tsx`: when `voice === 'panel'`, the band hides the bar and the time; ±10 becomes paragraph back and ahead (`panelControl('skip', ∓1)`); speed cycles `PANEL_RATES`
- Test: `mod/tests/player.test.ts`, `mod/tests/panel-voice.test.tsx`

- [ ] **Step 1: Write failing tests:**
  - `'nextRate cycles the rates it is given'`: `nextRate(1.5, PANEL_RATES)` → 1, `nextRate(1, PANEL_RATES)` → 1.25
  - `'with the panel the band has no bar or time, and the skip buttons move by paragraph'`: render the band, assert no `Progress` element and no time text. Press ahead and assert a `commands` document `{op:'skip', value:1}`.
- [ ] **Step 2:** Run the tests and confirm they fail.
- [ ] **Step 3:** Implement the changes. Label the skip buttons "Previous paragraph" and "Next paragraph" for accessibility when the voice is the panel.
- [ ] **Step 4:** Run `claude plugin test .`, `tsc` and `claude plugin validate .`.
- [ ] **Step 5:** Commit: `feat(panel): lean player for the Claude voice`.

### Task 8: Docs, version and a run in the app

**Files:**
- Modify: `README.md` ("It sounds good": SayIt first, then **SpeakIt Panel**; how to set it up; that replies pass briefly through the panel's database and are deleted once read; desktop app only), `mod/.claude-plugin/plugin.json` (version `0.1.23`; mention SpeakIt Panel in the description)
- Modify: `notes/`: add `handoff-2026-12-16.md` with what shipped and what's left

- [ ] **Step 1:** Write the README section and bump the version.
- [ ] **Step 2: Run it in the app.** Load the mod from this checkout (`--plugin-dir mod` in a fresh session, or the dev mods folder) with SayIt hidden, by temporarily pointing `SAYIT_CLI` at a missing path behind a test-only environment flag. Then check, with the user:
  - the ask appears and Set up gives a link
  - a reply waits until Start listening, then plays
  - the panel highlights as it reads
  - ⏸, ■, paragraph skip and speed work from the band
  - a new prompt stops it
- [ ] **Step 3:** Run the reviews (memory: one Sonnet-medium reviewer and one Codex reviewer in parallel). Fix what a person could plausibly hit, then stop.
- [ ] **Step 4:** Ask the user to delete the spike artifact "SpeakIt Voice" (`cbc0bbcd-…`), now replaced by their own SpeakIt Panel.
- [ ] **Step 5:** Commit: `feat(voice): SpeakIt Panel, Claude's voice when SayIt is missing; 0.1.23`. Don't push until the user says so.

---

## Addendum: tasks 9 to 11 (spec addendum, 2026-12-16)

### Task 9: The panel keeps the paragraph in view; the band gets its bar and time back
- Page: scroll the paragraph being read into view as it changes (smooth, or instant with reduced motion).
- Band with the Claude voice: bar and time are shown again (from the estimate). A click on the bar jumps to the paragraph at that point: a `goto` command with the paragraph index. The page reads from there. Previous/next paragraph stay.
- Tests: `'with the panel the band shows the bar and time, and the skip buttons move by paragraph'` (replaces Task 7's lean test), `'a click on the bar goes to the paragraph at that point'`.

### Task 10: The panel follows SayIt
- `findVoice` also finds the panel when SayIt is installed (voice stays SayIt). Page version 3. `declarePanel` adds `reading` (owner-only), and the republish declares it again.
- Mod: on each re-anchor while SayIt reads and a panel is set, write `reading/m<at>-<seq>` `{ reply, state, elapsed, duration, rate, at, text?, chunks? }` (text and chunks only when new for that reply). A stop writes `state: 'stopped'`. Writes go in order, one at a time. Nothing is written in steady play.
- Page: listen to `reading`, render the newest reply's text with each chunk as a span, count on from the anchor, and mark the chunk and its paragraph. Hide Start listening while following. Delete older replies' documents.
- Tests: `'with SayIt and a panel, a reading writes its text once and then only its changes'`, `'a stop under SayIt tells the panel'`, `'without a panel, SayIt readings write nothing'`.

### Task 11: Ask SayIt users once; docs
- `offerReadAlong`: SayIt voice, no panel, artifacts connected, store key `askedPanel`, once a session, at most once a day. `Set up` → `createPanel`, then toast `Open SpeakIt Panel beside your session to read along: <url>`.
- README: the panel for everyone. Footer and hint text on the page.
- Tests: `'with SayIt and no panel, the first reply asks once to read along'`, `'Set up under SayIt makes the panel and the next reading follows in it'`.
