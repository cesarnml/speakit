# Dictionary

How SpeakIt pronounces developer terms, written as sound-alike spellings that every voice reads right.

```json
{ "kubectl": "kube control", "GitHub": { "say": "git hub" }, "lives next to": "livz next to" }
```

## Layers

- `base.json` is always on.
- `packs/<language>.json` turns on when a reply has a code block in that language (`typescript.json` for `ts`/`tsx` blocks, `python.json` for `py`, and so on).
- Your own dictionary, `~/.config/speakit/dictionary.json`, always wins.

## How entries match

- A word matches whole: `nginx` fixes "nginx", not "nginxes".
- An entry written all in lowercase matches any case (`nginx` also fixes "Nginx" and "NGINX"). One with capitals matches exactly as written (`JSON`).
- An all-caps entry also fixes its plural: `URL` → "U-R-L" reads "URLs" as "U-R-L's". An entry for the plural itself wins.
- Letters said one by one go with hyphens: `A-P-I`. With spaces, some voices read the A as the word "a".
- A phrase beats its own words, so context can pick the sound: `"lives next to": "livz next to"` next to `"lives": "lyves"`.
- Symbols match with no spaces around them: the Mac's key symbols (⌃ ⌥ ⌘ ⇧ …) read as their names, so `⌃⌥P` says "Control Option P".
- Emojis are read by name without an entry: 🍌 is "banana emoji". Yours wins: `"🍌": "potassium"`.
- Words inside identifiers are fixed too: `kubectl_apply` reads "kube control apply".
- `{ "phonemes": "…" }` (Kokoro/misaki notation) is kept for when SayIt can take phonemes; until then an entry needs a sound-alike (`"say"`) to take effect.

## Adding your own

In Claude Code, `/speakit say nginx N gin X`, or for a phrase `/speakit say lives next to = livz next to`. `/speakit forget nginx` takes one away, and `/speakit words` lists yours. Or tell Claude "you're pronouncing X wrong": it can add the fix for you.

## Sharing a fix

Your dictionary stays on your Mac. If a fix would help everyone, open an issue or a pull request here: one term per line, with a source for unusual pronunciations.
