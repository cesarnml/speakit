# Launch plan — getting SpeakIt seen

Started 2026-12-10. This is the working handoff for promoting SpeakIt. Claude: read it first in any launch session, update the **Tracker** after each posting (date, link, status), and keep the copy below in step with what's actually built (check the README before reusing a claim).

Links to use everywhere:
- Repo: https://github.com/cesarnml/speakit
- Site: https://speakit-mod.vercel.app
- Demo video: https://www.youtube.com/watch?v=TgD_N07mnMo (file: `brand/social/speakit-demo.mp4`; upload the file natively on LinkedIn/X)
- Install: `/plugin install speakit --marketplace cesarnml/speakit` (or: Add marketplace `cesarnml/speakit` in the desktop app)
- SayIt (the voice it uses): https://github.com/callebtc/sayit

## Positioning (decide once, reuse everywhere)

There are already a dozen read-aloud tools for Claude Code (claude-voice, aloud, cc-vox, VoiceCode, herald, punt-tts…). Most speak a **summary** through a hook, or read only on request. SpeakIt's honest edge:

1. **It's a mod, not just a hook.** A real player above the prompt: ±10 s, pause, scrub bar, speed, and a key (⌃⌥P). Mods are new, so few tools do this yet.
2. **Developer pronunciation.** "kube control", "N gin X", "post gress Q L"; code blocks become "32 lines of Java"; camelCase is split; URLs read as their site. Open dictionary, your own fixes win, and you can say "you're pronouncing X wrong" and Claude fixes it.
3. **The whole reply, the moment it finishes**, with natural local voices (SayIt/Kokoro), nothing sent to a cloud TTS. Falls back to the Mac's own voices.

Lead with #2 (it's the memorable demo: hear kubectl said right) and show #1 in the video.

Don't claim: Windows/Linux support, "the first", accessibility certification, or install counts we don't have.

## Before posting anything (blockers)

- [x] **A 30–45 s demo video with sound.** Done 2026-12-12: `brand/social/speakit-demo.mp4` (43 s, 1080p), an animation built with Remotion from `video/` (`npx remotion render Demo`), with real SayIt clips from the site. You decided it's close enough to the real app, so there's no screen capture. It's an audio product, so a silent GIF undersells it. Show a reply finishing → it speaks → kubectl/nginx said right → scrub/pause in the player → ⌃⌥P. Put it on the site, the README top, and attach it natively to LinkedIn/X (native video beats links).
- [x] **GitHub repo polish** (done: topics and homepage 2026-12-10; the README shows the player and panel screenshots): add topics (`claude-code`, `claude-code-plugin`, `claude-code-mod`, `text-to-speech`, `macos`, `tts`, `developer-tools`), set the homepage URL to the site, and put a screenshot of the player at the top of the README. Aggregator sites index by these topics. *(Claude can do this with `gh` once you OK it.)*
- [x] **Add a description to `.claude-plugin/marketplace.json`'s plugin entry** (done) (directories show it).
- [ ] Run the pre-submission checklist for the official directory (below) and fix anything it flags.

## Venues, in order of payoff

### 1. Official Claude plugin directory (highest leverage: people find it inside Claude)
- Submit at **claude.ai/directory/manage** → Submit new (the old Console form is retired). One plugin per submission.
- Read first: https://claude.com/docs/plugins/submit and https://claude.com/docs/plugins/pre-submission-checklist
- Approved community plugins install as `speakit@claude-community` (marketplace `anthropics/claude-plugins-community`). PRs to that repo are rejected; use the portal.
- Expect scrutiny on: the bundled, notarized Swift binary (`mod/helper/speakit-helper`), what it does, and that nothing leaves the Mac. Have the answer ready (copy below: "What runs on your Mac").
- **You** submit (it's your account). Claude drafts the answers.

### 2. Awesome lists (researched 2026-12-12; rules checked that day)
Wording follows the site as of 2026-12-12: "Stop reading Claude. Listen.", reads every reply aloud the moment it's done, .gitignore/SQLite/stderr said right, auto-read or quiet mode with ⌃⌥P, teach it a word. Drafts are under **Awesome-list submissions** in the copy section.

| # | List | Stars | How to submit | When | Notes |
|---|---|---|---|---|---|
| 1 | [wh000wh000/awesome-claude-mods](https://github.com/wh000wh000/awesome-claude-mods) | 428 | Issue: repo URL + a sentence. Naming the mod surface it uses gets it graded `observed` instead of `inferred` | Now | Mods only; already lists another TTS mod (kajidog/cc-mods-tts, Japanese). Easiest yes |
| 2 | [karanb192/awesome-claude-code-mods](https://github.com/karanb192/awesome-claude-code-mods) (site mods.aidojo.si) | 1.1k | (a) **Catalogue:** a scanner adds repos with the `claude-code-mod` topic after their next push; we have the topic but aren't listed yet. Seed PR = add `cesarnml/speakit` to `data/seeds.txt` (alphabetical), `npm test` + `npm run lint` pass. (b) **Featured:** separate issue form, needs a real recording/screenshot, install steps, CC version, platform, access notes, relationship | (a) Now (or just push to main and wait a day). (b) Ready now | Their scan records what the mod can access (it runs processes and writes files); our "no network" claim must match what the scan shows |
| 3 | [hesreallyhim/awesome-claude-code](https://github.com/hesreallyhim/awesome-claude-code) | 60k | **Web issue form only, filled by a human.** `gh` submissions are refused and can get you restricted. One resource at a time. Category: **Mods** | **Not before 2026-12-23**: needs 14 days since first commit (2026-12-09) plus continued commits, or 100 stars | Descriptive, not salesy; don't address the reader; one line; no emojis. Maintainer says getting users first matters more than the listing |
| 4 | [webfuse-com/awesome-claude](https://github.com/webfuse-com/awesome-claude) | 1.8k | PR, one per suggestion, format `- [Name](link) - Description.` at the bottom of the category | After some stars | Wants "community engagement for its age"; weak at 1 star |
| 5 | [jqueryscript/awesome-claude-code](https://github.com/jqueryscript/awesome-claude-code) | 569 | PR ("Add X to Claude Plugins"); guidelines "under construction" | Low priority | Long backlog of unmerged PRs; entries carry star counts, sorted high to low |
| – | [quemsah/awesome-claude-plugins](https://github.com/quemsah/awesome-claude-plugins) | 1.8k | Automated index by adoption | Nothing to do | Shows up on its own if installs grow |
| – | [composio-community/awesome-claude-plugins](https://github.com/composio-community/awesome-claude-plugins) | 2k | PR adds the plugin's **code folder** into their repo | Skip | Hosts copies, not links; a native binary doesn't fit. (Replaces the old ComposioHQ row) |

### 3. Directory / ranking sites
- [claudemarketplaces.com](https://claudemarketplaces.com) and [pluginmarketplace.ai](https://pluginmarketplace.ai): see whether they auto-index GitHub marketplaces (topics help) or take submissions.
- The "best Claude Code plugins 2026" listicles (bito.ai, fastero, simular, ayautomate…) mostly rank by official-marketplace installs. Getting into the official directory is what gets us into these; emailing authors after that is optional.

### 4. Posts (you post; Claude writes the copy)
| Where | Format | When |
|---|---|---|
| dev.to | Article: the story + how the pronunciation works | Day 1 |
| LinkedIn | Short post + native video | Day 1 |
| r/ClaudeAI, r/ClaudeCode | Text post + video, read each sub's self-promo rules first | Day 1–2, not the same hour |
| Hacker News | Show HN | A weekday morning US time, once the video and README are solid; be around to reply for 2 hours |
| X / Bluesky | Video + one line, tag SayIt's author | Day 1 |

### 5. Allies
- **SayIt's author (callebtc):** SpeakIt sends people to SayIt. Open a friendly issue or DM showing the integration; ask if they'd mention it in SayIt's README. Best single boost available.
- Anthropic's mods launch is recent: a polished mod is a candidate for their examples or a retweet. Tag @AnthropicAI / @claudeai in the X post. No asks beyond that.

## What Claude can automate (each public action still needs your OK at the time)
- Repo topics, homepage, README tweaks, marketplace description: `gh` + commits.
- Awesome-list PRs: fork, add the entry, open the PR with `gh` (shows you the diff and text first).
- The hesreallyhim issue form: fill the text; you click submit, or Claude opens it with `gh issue create` if the form allows.
- Drafting every post, and the directory-submission answers.
- Can't/shouldn't: log in to or post on dev.to, LinkedIn, Reddit, HN, X as you. You paste those.

## Tracker
| Date | Venue | Status | Link |
|---|---|---|---|
| 2026-12-12 | Demo video | done (animated, Remotion) | brand/social/speakit-demo.mp4 |
| 2026-12-17 | SpeakIt 1.0.0 | **released** | https://github.com/cesarnml/speakit/releases/tag/v1.0.0 |
| 2026-12-10 | Repo topics + homepage | done | topics: claude-code, claude-code-plugin, claude-code-mod, text-to-speech, tts, macos, developer-tools, accessibility |
| | Official directory | todo | |
| 2026-12-12 | wh000wh000/awesome-claude-mods | **issue opened** | https://github.com/wh000wh000/awesome-claude-mods/issues/36 |
| 2026-12-12 | karanb192/awesome-claude-code-mods (catalogue seed) | **merged 2026-12-12**; was PR opened (fork cesarnml/awesome-claude-code-mods, branch add-speakit); merges itself once checks pass, then a bot publishes it to mods.aidojo.si | https://github.com/karanb192/awesome-claude-code-mods/pull/655 |
| 2026-12-12 | karanb192/awesome-claude-code-mods (Featured) | **nominated** (issue form) | https://github.com/karanb192/awesome-claude-code-mods/issues/656 |
| | hesreallyhim/awesome-claude-code | user submits via web form, 2026-12-23 or later | |
| | webfuse-com/awesome-claude | later (needs stars) | |
| | jqueryscript/awesome-claude-code | low priority | |
| 2026-12-16 | dev.to | **posted**: "SpeakIt Panel: hear Claude Code's replies in Claude's own voice" (tags claude, ai, opensource, productivity; cover `brand/social/devto-panel-cover.png`; video unlisted on YouTube https://youtu.be/MW-eTx992wo) | https://dev.to/cesarnml/speakit-panel-hear-claude-codes-replies-in-claudes-own-voice-1oa1 |
| 2026-12-11 | dev.to | **posted**: "Stop reading Claude. Listen instead." (tags claude, ai, opensource, productivity; og.jpg cover, player-bar image) | https://dev.to/cesarnml/stop-reading-claude-listen-instead-39i1 |
| 2026-12-10 | LinkedIn | **posted** (link card shows the old title "SpeakIt: stop reading Claude. Listen."; 107 impressions at 3 h) | linkedin.com/in/cesarnml/recent-activity |
| | r/ClaudeAI | todo | |
| | r/ClaudeCode | todo | |
| | Show HN | todo | |
| | X / Bluesky | todo | |
| 2026-12-10 | SayIt author | **replied** 10:21 UTC: wants to add SpeakIt's pre-processing to SayIt; see `notes/sayit-upstream-followup.md` | https://github.com/callebtc/sayit/issues/73 |

---

# Copy, ready to paste

## One-liner
SpeakIt: Claude Code reads its replies aloud, and says kubectl, nginx and PostgreSQL the way developers do.

## Short description (lists, directory, ~200 chars)
A Claude Code mod that reads each reply aloud the moment it finishes, with a player above the prompt and an open dictionary that pronounces developer terms right. macOS, free, open source.

## Awesome-list entry (generic, for PR-style lists)
```
- [SpeakIt](https://github.com/cesarnml/speakit) - A Claude Code mod for macOS that reads each reply aloud the moment it finishes, with a player above the prompt and an open dictionary that pronounces developer terms such as SQLite, stderr and .gitignore.
```

## Awesome-list submissions

### wh000wh000/awesome-claude-mods (issue)
Title: **Suggest: cesarnml/speakit (reads each reply aloud; draws a player band above the prompt)**
> https://github.com/cesarnml/speakit
>
> SpeakIt is a Claude Code mod for macOS that reads each reply aloud the moment it finishes. It draws a player band above the prompt (back/ahead 10 s, pause, stop, a clickable progress bar, speed) and adds a global Control-Option-P shortcut, with an auto-read mode and a quiet mode where replies wait for ▶.
>
> Mod surface it uses, for grading: a band drawn above the prompt (`mod/hooks/register.tsx`, loaded from `mod/hooks/hooks.json`), `$.session.messages`, `$.prompt.read` / `$.prompt.fill`, `$.ui.toast`, `$.store`, `$.process.spawn` (the local speech CLI and a signed Swift helper), `$.tool.register`.
>
> Before speaking it rewrites the reply for listening: code blocks become "32 lines of TypeScript", identifiers are split, links read as words, and an open dictionary fixes terms like SQLite, stderr and .gitignore. Voices run locally through SayIt or the Mac's built-in voices; nothing is sent over the network. MIT. I'm the author.

### karanb192/awesome-claude-code-mods (seed PR)
Fork, add `cesarnml/speakit` to `data/seeds.txt` in alphabetical order (ignoring case), run `npm test` and `npm run lint`, open the PR. No README edit.
Title: **Add cesarnml/speakit seed**
> Seeds `cesarnml/speakit`, a Claude Code mod (macOS) that reads each reply aloud when it finishes and draws a player band above the prompt. The plugin is in `mod/` (`mod/hooks/hooks.json` lists `./register.tsx`); the repo has the `claude-code-mod` topic. Access: it runs SayIt's local CLI or its own signed Swift helper for speech and the Control-Option-P shortcut, and writes its settings and logs under `~/.claude/speakit/` and `~/.config/speakit/`. No network calls. I'm the author.

### karanb192/awesome-claude-code-mods (Featured nomination)
- Mod URL: https://github.com/cesarnml/speakit
- Task: hear each Claude Code reply while your eyes stay on the diff, instead of hovering for the speaker icon on every reply.
- Evidence: their form asks for "a real recording or screenshot", so lead with a real screenshot of the player (`brand/social/linkedin-player.png`) and link the demo video as an illustration, `/plugin install` steps from the README, Claude Code version, macOS version.
- Access: as in the seed PR.
- Relationship: author.

### hesreallyhim/awesome-claude-code (web form, 2026-12-23 or later, you submit)
- Display Name: `SpeakIt`
- Category: `Mods`
- Link: `https://github.com/cesarnml/speakit`
- Author Name: `CesarNML` · Author Link: `https://github.com/cesarnml`
- Description (≈420 chars):
> A Claude Code mod for macOS that reads each reply aloud as soon as it finishes, with a player above the prompt (skip, pause, scrub, speed) and a Control-Option-P shortcut. Replies are rewritten for listening first: code blocks are summarized, identifiers are split, and an open dictionary pronounces developer terms such as SQLite, stderr and .gitignore. Voices run locally through SayIt or the Mac's built-in voices.
- Checklist: tick the first five yourself after reading; leave the last box unchecked.

### webfuse-com/awesome-claude (PR, later)
Use the generic entry above, at the bottom of the closest category. PR title: **Add SpeakIt**.

## Official directory submission (drafted 2026-12-17)
**Blocked (seen in the portal 2026-12-17):** "Only Verified organizations can submit a plugin that includes a mod." SpeakIt is a mod, and the account isn't Verified. Verified is requested under Help and appeals; it needs a paid plan and a proven domain (speakit-mod.vercel.app is Vercel's, not ours), and Anthropic decides. Also: set Plugin path to `mod`, or validation counts the repo root's videos (over 5 MiB).
Portal validation of `mod` at 861f251 (2026-12-17): 7 blocking, 18 will be refused, 3 warnings.
- Verified-only, no way round them for a mod: the `modules` entry in hooks.json; the helper and build.sh (restricted files); running programs from hooks.
- Blocking, fixable in code if Verified ever comes: `$` calls the checker can't read as plain `$.noun.method(...)` (3), the room `Client` at register.tsx ~2346, `declare` in types/index.d.ts line 79.
- Refused, mostly fixed by saying it in mod/README.md: what it reads and sends (register.tsx 1037), the programs it starts (1253), the files it writes (1607), the permission-decision finding (1927), the SayIt icon as a base64 string (2311: ship it as a PNG), "credentials" (4 findings, unread), and the tests folder (move tests out of `mod/`).
Portal: claude.ai/directory/manage → Submit new → **Plugin bundle**.
- Repository `cesarnml/speakit` · Plugin path `mod` · Branch: empty (main). Validate.
- Data handling:
  - Reads or stores personal data? **Yes, locally.** It reads the session's finished replies to speak them (and, as a session opens, that session's recent replies from its transcript, for replay). It stores your pronunciation fixes in `~/.config/speakit/dictionary.json` and settings plus a log under `~/.claude/speakit/` (the log keeps a short hash and length of each reply, never its text).
  - Sends data to services other than its declared connectors? **No third-party service gets reply text.** With SpeakIt Panel, reply text goes to the panel's owner-only storage in the user's own Claude account via the Claude artifacts tools, deleted once read, and Claude's voice speaks it. The panel page loads a font from Google Fonts. SayIt and the Mac's voices run locally.
  - How long is data kept? Panel reply text: until it's read; one never read is deleted, unread, the next time the panel opens if it is over 10 minutes old. Pronunciation fixes: until the user removes them. Log: trimmed to a small size, local only.
  - Intended for people under 18? **No.**
- Compliance: contact email (yours), tick the four acknowledgements after reading them.
- Review and submit: GitHub push webhook; auto-publish passing versions on.
- Known flags: the TTS item in the Software Directory Policy (section 4B lists text-to-speech as unsupported without written permission; submitted anyway on 2026-12-17, user's call), and `mod/helper/speakit-helper` (compiled, 511 KiB) held for a reviewer. Source beside it; `helper/build.sh` builds it.

## What runs on your Mac (for the directory review and skeptical commenters)
SpeakIt is a Claude Code mod (TypeScript) plus one small signed and notarized Swift helper. The mod cleans each reply into speech (markdown, code blocks, links, identifiers) and applies the pronunciation dictionary, then hands the text to SayIt's local CLI, or, without SayIt, to the helper, which speaks with the Mac's built-in voices. The helper also listens for the ⌃⌥P shortcut. With SayIt or the Mac's voices no text leaves the Mac. With SpeakIt Panel the reply passes through the panel's owner-only storage in the user's Claude account and is deleted once read; the page loads a Google font. No telemetry. (`mod/README.md` has the full disclosure the directory scan reads.) Your own pronunciation fixes stay in `~/.config/speakit/dictionary.json`.

## LinkedIn
Updated 2026-12-10 for the redesign ("your agent talks back", sudo/npm/regex, quiet mode). Put the link in the post body so the og.jpg card shows; swap in native video once the demo exists.

> I talk to Claude Code all day. Now it talks back.
>
> My routine was always the same: dictate a prompt, look away while Claude works, then come back and hunt for the little speaker icon that only appears when you hover over a reply. Click. Next reply. Hover, click. Again.
>
> So I built SpeakIt, a free mod for Claude Code that reads every reply out loud the moment it finishes. My eyes stay on the diff while Claude tells me what it did, like a colleague reporting from across the desk.
>
> Most of the work went into making it sound like a developer. Speech engines mangle sudo, npm and regex. SpeakIt says them right, reads a code block as "32 lines of TypeScript" instead of every bracket, and when it gets a word wrong you tell Claude and it saves the fix.
>
> A small player sits above the prompt for pause, skip and speed. If you'd rather not hear every reply, switch to quiet mode and press Control-Option-P when you want the latest one.
>
> It's open source, runs locally on macOS, and sounds best with SayIt, a free local voice app for the Mac.
>
> 🔊 speakit-mod.vercel.app
>
> If it mispronounces something from your stack, tell me. That's how the dictionary grows.
>
> #ClaudeCode #DeveloperTools #OpenSource

## dev.to article
Rewritten 2026-12-10 after the redesign. Before posting: swap in the demo video (or a GIF), set `site/og.jpg` as the cover image, and check each tag exists on dev.to (`claudecode` may not; `claude` is the fallback). dev.to allows 4 tags.

Title: **I taught Claude Code to read its replies aloud (and say .gitignore right)**
Tags: `claudecode`, `ai`, `productivity`, `opensource`
Cover: `site/og.jpg`

> My routine with Claude Code is always the same. I dictate a prompt, look away while it works, then come back and hunt for the little speaker icon that only shows up when I hover over a reply. Click. Next reply. Hover, click.
>
> I wanted to hear each reply the way I'd hear a colleague across the desk: as soon as it's done, while my eyes stay on the diff. So I built **SpeakIt**, a free, open-source Claude Code mod that reads every reply aloud the moment it finishes.
>
> *[demo video]*
>
> ## Text-to-speech is easy. Developer text-to-speech isn't.
> Hand a Claude reply to a speech engine and you'll hear "dot git ignore" read as a word salad, SQLite as "S Q lite", kubectl as "kub-ect-ul", a URL spelled out letter by letter, and forty lines of code read one bracket at a time. So before anything is spoken, SpeakIt rewrites the reply for the ear:
>
> - A code block becomes "32 lines of TypeScript". Nobody wants to listen to code.
> - A link reads its words; a bare URL reads its site.
> - `camelCase` and `snake_case` names split into words.
> - An open dictionary fixes the terms engines get wrong: SQLite → "sequel lite", kubectl → "kube control", nginx → "N gin X", sudo → "sue doo", regex → "rej ex". Language packs load for whatever code is in the reply.
>
> When it still gets a word wrong, tell Claude "you're pronouncing X wrong". It saves the fix to your own dictionary (`~/.config/speakit/dictionary.json`), which always wins over the shared one.
>
> ## A player above the prompt
> Claude Code mods can draw their own UI, so SpeakIt puts a small player above the prompt: back and ahead 10 seconds, pause, a scrub bar and speed. Sending a new prompt stops it.
>
> If you'd rather not hear every reply, click the SpeakIt mark to switch to quiet mode. Replies then wait behind the play button, and **⌃⌥P** (Control-Option-P) plays the latest one when you want it. Claude has no keyboard shortcut for its own speaker; this adds one.
>
> ## How it works
> A reply goes through three steps:
>
> 1. **Cleanup.** When Claude finishes a reply, the mod turns its markdown into plain speech: code blocks summarized, links and URLs shortened, identifiers split.
> 2. **Dictionary.** It applies the shared dictionary, the packs for the reply's languages, then your own fixes on top.
> 3. **Speech.** It hands the text to [SayIt](https://sayit.sh/)'s command-line tool. `speak --detach --json` starts a job and returns at once, and `status --json` reports the chunks SayIt has spoken and their timings. That's what drives the progress bar and lets the player pause and seek.
>
> Without SayIt, a small signed Swift helper answers the same commands using the Mac's built-in voices, so the player works the same either way. The same helper listens for ⌃⌥P.
>
> Everything runs on your Mac. There are no network calls and no telemetry.
>
> ## About the voices
> SayIt runs natural voices locally and is what makes SpeakIt sound good. The Mac's built-in voices work, but a fresh Mac only has robotic ones. If you skip SayIt, download a Premium voice (System Settings › Accessibility › Read & Speak, then Zoe or Ava Premium) and SpeakIt will pick it up.
>
> ## Try it
> In Claude Code on macOS:
> ```
> /plugin marketplace add cesarnml/speakit
> /plugin install speakit@speakit
> ```
> Then start a new session. In the desktop app you can also click + next to the prompt box, then Plugins, and add the `cesarnml/speakit` marketplace.
>
> Site: [speakit-mod.vercel.app](https://speakit-mod.vercel.app) · Repo: [github.com/cesarnml/speakit](https://github.com/cesarnml/speakit)
>
> If it mispronounces something in your stack, tell me, or send a PR to the dictionary. That's how it gets better.

## Show HN (rewritten for 1.0, 2026-12-17)
**Posted 2026-12-17 (~11 AM PT)**, along with the X post (from @MediaClawApp, with the Panel tour video). Reddit still to post by hand.
Rules checked 2026-12-17 (news.ycombinator.com/showhn.html): title starts "Show HN", it must be your own work and you must be around to discuss it, people should be able to try it without a signup, no asking friends to upvote. A plain "1.0 is out" counts as too small, so post it as the project, not the release. Post on a weekday morning US time and stay for two hours.

Title: **Show HN: SpeakIt – Claude Code reads its replies aloud, and says kubectl right**
URL: https://github.com/cesarnml/speakit
> I spend my day dictating prompts to Claude Code and then looking away while it works. Coming back meant hovering over each reply to find the speaker icon. SpeakIt is a mod that reads every reply aloud the moment it finishes, so I can keep my eyes on the diff.
>
> The voice comes from one of three places. With nothing else to install, in the Claude desktop app, a SpeakIt Panel beside your session reads replies in Claude's own voice and highlights the paragraph; click a paragraph to hear it from there. With SayIt (a free local voice app) or the Mac's own voices, it runs entirely on your Mac.
>
> Most of the work went into making developer text listenable. A code block becomes "32 lines of TypeScript", links read as their words, camelCase is split, and an open dictionary says kubectl, nginx, PostgreSQL and .gitignore the way people do. When it gets a word wrong, you tell Claude, and it saves the fix.
>
> A small player sits above the prompt: skip by paragraph, pause, a progress bar, speed, a list of the session's last ten replies, and Control-Option-P from any app. If you'd rather not hear every reply, quiet mode waits for that key.
>
> macOS, MIT licensed. I'd like to hear which terms from your stack it still gets wrong.

## Reddit (r/ClaudeAI, r/ClaudeCode)
Reddit can't be read from here (fetcher and built-in browser both refused), so read each sub's sidebar rules yourself before posting: look for a self-promotion ratio, a required flair (likely something like "Built with Claude" or "Showcase"), and any weekly projects thread they want this in. Upload the video natively (`brand/social/speakit-panel-sound.mp4`, the Panel tour with sound, or `brand/social/speakit-demo.mp4`). Post the two a day apart, not the same hour.

r/ClaudeAI title: **I made Claude Code read its replies out loud, in Claude's own voice**
r/ClaudeCode title: **SpeakIt 1.0: hear each Claude Code reply the moment it finishes (and kubectl said right)**
Body (both):
> I dictate prompts and look away while Claude Code works, so I built a mod that reads each reply aloud the moment it's done.
>
> - **Nothing else to install for the voice:** in the Claude desktop app, a SpeakIt Panel beside your session reads replies in Claude's own voice and highlights the paragraph it's on. Click any paragraph to hear it from there.
> - **Developer terms said right:** kubectl, nginx, PostgreSQL, .gitignore. Code blocks are read as "32 lines of TypeScript", not symbol by symbol. Tell Claude a word is wrong and it saves the fix.
> - **A player above the prompt:** skip by paragraph, pause, speed, the session's last ten replies, and Control-Option-P from any app. Quiet mode if you only want to hear some replies.
> - Prefer a local voice? It also works with SayIt (free, on your Mac) or the Mac's own voices.
>
> Free and open source, macOS. Install:
> ```
> /plugin marketplace add cesarnml/speakit
> /plugin install speakit@speakit
> ```
> Repo: https://github.com/cesarnml/speakit
>
> I'm the author. Tell me what it mispronounces in your stack.

### r/ClaudeAI showcase version (2026-12-17)
Their mod bot rejected an earlier showcase (Media Claw) for "(b) no detail on how Claude was used to build it" and "(e) promotional tagline language", with a minimal description. Flood rule: one post per hour. So this version leads with what it does, plainly, and gives a real section on how it was built.

Title: **I built a Claude Code mod with Claude Code that reads each reply aloud as it finishes**
> **What it does.** SpeakIt is a Claude Code mod for macOS. When a reply finishes, it reads it aloud. A player above the prompt has pause, skip by paragraph, speed, the session's last ten replies, and Control-Option-P from any app. In the desktop app it can use Claude's own voice through a side panel that highlights the paragraph being read; click a paragraph to hear it from there. It also works with SayIt (a free local voice app) or the Mac's voices. Before speaking it rewrites the reply for listening: a code block is read as "32 lines of TypeScript", links as their words, and a dictionary fixes terms such as kubectl, nginx and .gitignore. If it says a word wrong, you tell Claude and it saves the fix.
>
> **How Claude built it.** I built it over about a week with Claude Code (Opus) in the desktop app, mostly by dictating. Claude wrote all of the code: the TypeScript mod (the player band, the voice choice, the text cleanup and dictionary), a small Swift helper for the Mac's voices and the global shortcut, and the HTML page for the panel, which talks to the mod through the artifact's private storage. The mod API was new, so a lot of the work was Claude reading the engine's type definitions to find what a band, a Client region or a Select could do. Each change came with tests (about 300 now), and after each chunk I had a second Claude and Codex review it in parallel and fixed what a person could plausibly hit. I tested it live by hot-reloading the mod into the session I was working in, which meant the replies about a bug were read aloud by the code being fixed. My part was the design calls: what the band hides first when the window is narrow, that a picked older reply gives way to a new one, and that nothing polls in the background.
>
> Free, MIT, macOS. Repo and install: https://github.com/cesarnml/speakit

## X / Bluesky
> Claude Code now reads its replies to me, in Claude's own voice, and finally says kubectl right.
>
> SpeakIt 1.0: a free mod with a player above the prompt, a reading panel you can click to jump around, and an open dictionary for dev terms. macOS.
>
> github.com/cesarnml/speakit
(attach the Panel tour video; tag @claudeai, and @callebtc when SayIt is shown)

## Thank-you note to SayIt's author (callebtc)
Contact: no public email (GitHub profile, sayit.sh and the README list none; Discussions are off). Send it as a GitHub issue on callebtc/sayit, or by DM if you find a channel they publish. Don't dig an address out of commit metadata.

Title: **Thank you, and a Claude Code mod built on SayIt**
> Hi @callebtc,
>
> I wanted to say thanks for SayIt. I've been using it daily, and it ended up becoming the voice of a small project of mine.
>
> I built **SpeakIt**, a free, open-source Claude Code mod that reads each of Claude's replies aloud the moment it finishes: https://github.com/cesarnml/speakit (site: https://speakit-mod.vercel.app). It cleans the reply up for listening (code blocks become "32 lines of TypeScript", links read as words) and runs it through a developer pronunciation dictionary, so kubectl, nginx and PostgreSQL come out right. Then it hands the text to SayIt's CLI.
>
> Your CLI is what made it work well. `speak --detach --json` gives me a job to track, and `status --json` with its spoken chunks and timings lets SpeakIt draw a small player above Claude's prompt, with pause, seek, a progress bar and speed, all driven by SayIt. Anyone who installs SpeakIt without SayIt gets pointed to your repo, since the local voices are the reason it sounds good.
>
> If you think it's a good fit, I'd be grateful for a short mention somewhere, like an "Integrations" or "Built with SayIt" line in the README. No pressure at all; mostly I wanted you to know it exists and say thank you.
>
> And if there's anything in how SpeakIt drives the CLI you'd rather it did differently, I'm happy to change it.
>
> Thanks again,
> Cesar
