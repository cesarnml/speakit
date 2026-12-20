# SpeakIt

The global default delivery workflow (`~/.claude/CLAUDE.md`) applies. What is specific here:

- **The plugin is `mod/`** (a Claude Code mod); `.claude-plugin/marketplace.json` at the root points at it. `site/` is the website, `video/` the Remotion promos, `notes/` launch copy and handoffs.
- **Not mission critical:** stop review rounds early, at bugs a person could plausibly hit.

## Gate

From `mod/`:

```bash
claude plugin test .
```

From the repo root:

```bash
claude plugin validate mod
```

There is no separate format or typecheck step.

## Release

Every change to `mod/` ships as a release (a patch for fixes, a minor for features). Changes to `site/`, `video/` or `notes/` alone don't.

1. Commit the change (`fix: …` / `feat: …`).
2. Bump `version` in `mod/.claude-plugin/plugin.json`, and commit it alone as `chore: X.Y.Z`.
3. `git tag -a vX.Y.Z -m "SpeakIt X.Y.Z"`, then `git push origin main vX.Y.Z`.
4. `gh release create vX.Y.Z --title "SpeakIt X.Y.Z" --notes-file -`. Write the notes for users: what they see or hear, with no internals. End them with:

   ````text
   Update:

   ```text
   claude plugin marketplace update speakit
   claude plugin update speakit@speakit
   ```

   Then start a new session.
   ````

   If the panel page changed, add: "Your SpeakIt Panel picks up its new page the next time a session starts with the panel closed."

**The Swift helper** (`mod/helper/*.swift`; it handles ⌃⌥P and the Mac-voice fallback): after changing it, rebuild the committed binary `mod/helper/speakit-helper`, signed and notarized, on the MBP16:

```bash
SIGN_ID="Developer ID Application: Cesar Napoleon Mejia Leiva (928CA6F2BP)" NOTARY_PROFILE=speakit mod/helper/build.sh
```

Commit the binary along with the source change.

**The site:** `site/` deploys to GitHub Pages on any push to `main` that touches it (`.github/workflows/pages.yml`). There's no release step for it.
