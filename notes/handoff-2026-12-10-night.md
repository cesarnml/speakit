# Handoff — 2026-12-10, night

SpeakIt reads Claude's replies aloud through SayIt (or the Mac's own voice) and draws a small player above the prompt. Read `notes/handoff-2026-12-10.md` for the working rules and the background; this note says what changed since and what's next.

**Renamed:** the folder is `/Users/cesar/code/speakit`, the GitHub repo `cesarnml/speakit` (GitHub redirects the old URL), and the plugin id `speakit`. Older notes keep the old name as history.

All work is committed on `main`; **nothing is pushed**. Don't push until the user says so.

## Done this session
1. **Review round** on the ⌃⌥P work. Fixed: `build.sh` said "notarized" even when Apple rejected the file; a retired key helper now gets 2 s, not 0.5 s, to let go of the key. Skipped as freak timing: a press in the few milliseconds between SayIt accepting a reply and the player appearing.
2. **▶ ready on open.** At `session.start`, with no reply in hand, the mod reads the transcript's last finished answer (text with no tool call after it) so ▶ and ⌃⌥P can play it. Never auto-plays; a reload keeps the reply it had.
3. **Step 7: cleanup and the dictionary.** `hooks/speech.ts` turns a reply into speech (markdown, code blocks → "N lines of X", links → their words, URLs → their site, identifiers split, inline code kept from the markdown rules). `hooks/dictionary.ts` reads `mod/dictionary/base.json` (moved inside the mod so it ships), `packs/<language>.json` for the reply's code languages, and `~/.config/speakit/dictionary.json`, which wins. `/speakit say|forget|list` and a deferred `pronounce` tool (`mcp__speakit__pronounce`) add fixes. The rewrite happens once, in `readAloud`; re-speaks slice SayIt's already-rewritten text.
4. **Step 8: the Mac-voice fallback.** One helper program, `mod/helper/speakit-helper` (`main.swift`, `keys.swift`, `voice.swift`): no arguments (or `--resume`) holds ⌃⌥P as before; `voice <command>` answers SayIt's own CLI commands from a background speaker (AVSpeechSynthesizer, socket `~/.claude/speakit/voice.sock`, quits after 5 idle minutes). The mod uses SayIt when installed, else the helper; the player works the same. Smoke-tested muted (`SPEAKIT_VOICE_MUTE=1`): speak, status, pause, seek, resume, stop, completion.
5. **Review round on 2–4** (Sonnet + Codex). Fixed: the space before `.gitignore`, tags and generics inside inline code, globs (`src/*.ts`), links with parentheses, `/speakit forget toString`, a failed write now reported, an unreadable dictionary never overwritten, saves written aside then moved into place, a Mac voice that cannot start now says so once.
6. **Rename** to SpeakIt: plugin id, marketplace, state keys, tool name, brand SVGs and wordmark, icon (`mod/.claude-plugin/icon.png`, from `brand/app-icon.svg`), manifest author/homepage, README rewritten to what's built.

## Decisions made while the user was away (easy to change)
- **Phonemes:** SayIt's CLI has no way to take phonemes, so `{ "phonemes": … }` entries are kept but only take effect with a `say` sound-alike.
- **Case:** an entry written all in lowercase matches any case; one with capitals matches exactly.
- **Both** a `/speakit` command and a `pronounce` tool (deferred behind ToolSearch, so it costs no prompt space). Sharing upstream: the reply mentions the issues page; nothing is sent.
- **Spoken language names** are one word each ("Typescript", "Javascript") so the identifier splitter leaves them whole.
- **Mac voice pace:** time is estimated at 15 characters a second at 1×; each check corrects the clock. Speeds map to Apple's rate: 1× is the voice's default, 3× its fastest.
- **Mac voice notice:** shown once ever (store key `toldMacVoice`), on the first reading with it.
- **Version** 0.1.0. The signed, notarized helper is committed at `mod/helper/speakit-helper`.

## For the user to check live
- ⌃⌥P after switching sessions A → B → back to A: does it act on A? (If the desktop app keeps A's band alive while hidden, A may not take the key back. Sonnet flagged it; the API docs don't say.)
- A reply with code, links and a `camelCase` name reads well; `/speakit say nginx engine x` then a reply with nginx.
- Mac voice: rename SayIt's app briefly (or test on a Mac without it) and play a reply.
- The band loads in a new session: the dev-mods links now point to `/Users/cesar/code/speakit/mod` as `speakit`.

## Next
1. ~~Sign and notarize the helper~~ Done 2026-12-10: signed with "Developer ID Application: Cesar Napoleon Mejia Leiva (928CA6F2BP)" and notarized (Accepted) with the `speakit` keychain profile (an App Store Connect API key). Rebuild with `SIGN_ID="Developer ID Application: Cesar Napoleon Mejia Leiva (928CA6F2BP)" NOTARY_PROFILE=speakit mod/helper/build.sh` after any helper change, and commit the binary.
2. Update the decisions doc artifact (https://claude.ai/artifact/3oaf3zkpg5fi5Jy4WKNfBB): still "Make It Known" and out of date.
3. Later: step 6 (session rules: only the session on screen, unread markers, split view), the landing page, the marketplace listing; outline the wordmark's letters before print.

## If the band is missing in a new session
Load the `plugin-authoring` skill and link the mod for the current session: `~/.claude/dev-mods/<session id>/speakit -> /Users/cesar/code/speakit/mod`. It loads when the turn ends.
