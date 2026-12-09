# Make It Known

> Make it so. Make it known.

Claude Code reads its replies aloud the moment they finish, with developer terms said the way developers say them: *kube control*, *engine x*, *post gress Q L*.

Make It Known is a Claude Code mod plus an open pronunciation dictionary. Speech comes from [SayIt](https://github.com/callebtc/sayit), a native macOS text-to-speech app with Kokoro-quality local voices.

**Status:** early design and scaffolding. Nothing to install yet.

## What it will do

- **Auto-read:** with auto-read on, the reply that just finished in the session you're viewing is spoken. Replies in other sessions get an unread marker; nothing talks over anything else.
- **A player in the hint line:** play/pause, restart, previous/next sentence, speed and a clickable progress bar, all under the prompt box and out of the way of the chat.
- **Developer pronunciation:** markdown is stripped, code blocks become "32 lines of Java", URLs become the site name, `camelCase` splits into words, and a dictionary fixes terms like kubectl and nginx.
- **One shortcut** (⌥A proposed): play the latest reply, or stop.
- **Graceful fallback:** without SayIt, it uses the Mac's built-in voice and points you to SayIt.

## How it fits

```
Claude Code ──reply──▶ Make It Known mod ──cleaned text──▶ sayit CLI ──▶ SayIt (Kokoro voice)
                       (cleanup + dictionary)  ◀── progress and sentence timings ──┘
```

## Install (preview)

The current build only draws its chip on the hint line. In Claude Code:

```
/plugin install make-it-known --marketplace cesarnml/make-it-known
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `cesarnml/make-it-known`, then Add plugin.

## Repository layout

| Folder | What's in it |
| --- | --- |
| `mod/` | The Claude Code mod (hooks module, manifest) |
| `mod/dictionary/` | Pronunciation packs: `base.json` plus language packs (shipped inside the mod) |
| `site/` | Landing page (planned) |
| `.claude-plugin/marketplace.json` | Makes this repo installable as a plugin marketplace |

## Build order for v1

1. Confirm `sayit`, `sayit status --json` and `sayit seek` work from a mod.
2. Test whether the hint line draws only for the session on screen.
3. Test whether SayIt's Kokoro honours exact phonemes in SSML.
4. Mod core: speak each finished reply when auto-read is on; stop on a new prompt.
5. Hint-line player controls.
6. Session rules: viewed-session auto-read, unread marker, split-view toast.
7. Text cleanup, then the dictionary with the base pack and language packs.
8. Keyboard shortcut and the Mac-voice fallback.
9. Landing page and marketplace listing.

## Contributing pronunciations

Add a term to `mod/dictionary/base.json` or a language pack in `mod/dictionary/packs/`. See [mod/dictionary/README.md](mod/dictionary/README.md).

## License

MIT
