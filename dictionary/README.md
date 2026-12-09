# Dictionary

Pronunciations for developer terms, written as sound-alike spellings.
An entry can also give exact phonemes (Kokoro/misaki notation) when a spelling is not enough.

```json
{ "kubectl": "kube control", "GitHub": { "say": "git hub" }, "Kokoro": { "phonemes": "kˈOkəɹO" } }
```

- `base.json` is always on.
- `packs/<language>.json` turns on when a reply contains code in that language.
- Your own dictionary (`~/.config/make-it-known/dictionary.json`, planned) always wins.

Pull requests welcome: one term per line, with a source for unusual pronunciations.

Symbols are terms too: the Mac's key symbols (⌃ ⌥ ⌘ ⇧ …) are read as their names, so `⌃⌥P` says "Control Option P". They match with no spaces around them.
