# SpeakIt

Claude Code reads its replies aloud the moment they finish, with developer terms said the way developers say them: *kube control*, *engine x*, *post gress Q L*.

SpeakIt is a Claude Code mod plus an open pronunciation dictionary. Speech comes from [SayIt](https://github.com/callebtc/sayit), a native macOS text-to-speech app with natural local voices. Without SayIt, SpeakIt falls back to the Mac's own voices.

**Status:** preview. It works in the Claude desktop app and the terminal on macOS. The helper behind the shortcut and the Mac-voice fallback is not yet signed, so a marketplace install has neither until it is.

## What it does

- **Auto-read:** each finished reply is read aloud. A new prompt stops it. The `〰 SpeakIt` chip turns auto-read on and off.
- **A player above the prompt:** back and ahead 10 seconds, play and pause, stop, a progress bar you can click, the time, and the speed.
- **One shortcut, ⌃⌥P** (Control Option P, desktop app): plays the last reply, or pauses and resumes. Hover ▶ to see it.
- **Ready on open:** after a restart, ▶ and ⌃⌥P play the session's last reply. Nothing plays by itself.
- **Developer pronunciation:** markdown is read as speech, code blocks become "32 lines of Java", links read their words and URLs their site, `camelCase` and `snake_case` split into words, and a dictionary fixes terms like kubectl and nginx.
- **Your own fixes:** `/speakit say nginx engine x`, or tell Claude "you're pronouncing X wrong" and it adds the fix. Yours always win, and stay on your Mac.
- **Mac-voice fallback:** without SayIt, replies are read with the Mac's own voice, with the same player. SayIt sounds much better.

## How it fits

```
Claude Code ──reply──▶ SpeakIt mod ──cleaned text──▶ sayit CLI ──▶ SayIt
                       (cleanup + dictionary)    ◀── progress and timings ──┘
                                     └──▶ speakit-helper voice ──▶ the Mac's voice (no SayIt)
```

## Install (preview)

In Claude Code:

```
/plugin install speakit --marketplace cesarnml/speakit
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `cesarnml/speakit`, then Add plugin.

## Repository layout

| Folder | What's in it |
| --- | --- |
| `mod/` | The Claude Code mod: hooks, tests, types |
| `mod/dictionary/` | The pronunciation dictionary: `base.json` plus language packs (shipped inside the mod) |
| `mod/helper/` | `speakit-helper`, in Swift: the ⌃⌥P key and the Mac-voice fallback. `build.sh` builds, signs and notarizes it |
| `brand/` | The mark, icon and wordmark |
| `site/` | Landing page (planned) |
| `.claude-plugin/marketplace.json` | Makes this repo installable as a plugin marketplace |

## Still to come

- Sign and notarize the helper, and ship it.
- Session rules: read only the session on screen, unread markers, split view.
- A landing page and a marketplace listing.

## Contributing pronunciations

Add a term to `mod/dictionary/base.json` or a language pack in `mod/dictionary/packs/`. See [mod/dictionary/README.md](mod/dictionary/README.md).

## License

MIT
