# Follow-up: SpeakIt's pre-processing in SayIt

Started 2026-12-10. Status: **not replied yet.**

## What happened
- 2026-12-10 06:32 UTC: the thank-you issue went up: https://github.com/callebtc/sayit/issues/73
- 2026-12-10 10:21 UTC: callebtc (SayIt's owner) replied: "love it and will check it out, maybe we can add your pre-processing to sayit directly"

## What it would mean
- SayIt is Swift (Apple-silicon Macs, ~240 stars). SpeakIt's cleanup is TypeScript, so "directly" means a Swift port or a shared format.
- **Easy to share as is:** the pronunciation dictionary, `mod/dictionary/` (`base.json` + `packs/`), plain JSON, MIT.
- **Needs porting:** `mod/hooks/speech.ts` (markdown → speech, code blocks → "N lines of X", links → their words, URLs → their site, camelCase/snake_case split). `mod/tests/speech.test.ts` doubles as a spec.
- **Stays in SpeakIt either way:** the player, ⌃⌥P, the Mac-voice fallback, Claude-specific handling. SpeakIt is still worth installing.
- **Watch:** if SayIt rewrites text itself, SpeakIt must not rewrite it twice (the reading model slices SayIt's `spokenText`). Agree on a flag or a version check.
- **Launch angle:** "SpeakIt's pronunciation work is going into SayIt" is a strong, true line once it is agreed.

## Draft reply (not posted; the user decides)
> Thanks, that would be great! The cleanup lives in two places you could pull from:
> - `mod/hooks/speech.ts`: markdown → speech (code blocks → "N lines of X", links → their words, URLs → their site, camelCase/snake_case split). `mod/tests/speech.test.ts` has the cases, which could double as a spec for a Swift port.
> - `mod/dictionary/`: a plain JSON pronunciation dictionary (base + language packs), MIT, so SayIt could ship it directly.
>
> Happy to help however suits you: open a PR, write it up as a spec, or keep the dictionary as a shared file we both pull from. Just let me know which you'd prefer.

## Next
1. The user OKs or edits the reply; post it on issue #73.
2. Agree on the route (PR to SayIt, spec, or shared dictionary), then plan the double-rewrite guard in SpeakIt.
