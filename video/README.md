# SpeakIt demo video

The 43-second demo in `brand/social/speakit-demo.mp4`, made with [Remotion](https://www.remotion.dev). The audio is real SpeakIt output: the SayIt (Phonon) clips from `site/audio/`, copied into `public/audio/`.

```bash
npm i
npx remotion studio                                   # preview and edit
npx remotion render Demo out/speakit-demo.mp4 --crf=18 # then copy to brand/social/
npx remotion still Poster ../brand/readme/demo-poster.png --scale=0.5
```

Scenes are in `src/scenes/`, one file each; `src/Demo.tsx` sets their order and length.

## SpeakIt Panel tour (0.2)

A silent 31-second tour of SpeakIt Panel, in `brand/social/speakit-panel.mp4`, with a smaller copy on the site (`site/panel.mp4`). Its code is in `src/panel/`: `PanelPage.tsx` redraws the panel page (`mod/panel/index.html`), `BandV2.tsx` the 0.2 player, and `PanelVideo.tsx` sets the scenes.

```bash
npx remotion render Panel out/speakit-panel.mp4 --crf=18     # then copy to brand/social/
npx remotion still PanelPoster ../brand/readme/panel-poster.png --scale=0.5
ffmpeg -i out/speakit-panel.mp4 -vf scale=1280:-2 -c:v libx264 -crf 26 -preset slow -pix_fmt yuv420p -movflags +faststart -an ../site/panel.mp4
```

## SpeakIt Panel tour with sound (dev.to, YouTube)

`PanelSound` is the tour with a voice: the reply read by SayIt (Phonon "Russell", one clip per sentence, so the panel marks the sentence being said), a narrator (Phonon "Harper") on the intro, the two modes and the outro, and a click on ▤ and Start listening. Its code is `src/panel/PanelSound.tsx`; the scene lengths follow the clips, listed in `src/panel/panel-audio.json`.

```bash
sh scripts/record-panel.sh    # from Terminal.app: records the clips with SayIt, converts them, writes panel-audio.json
npx remotion render PanelSound out/speakit-panel-sound.mp4 --crf=18   # then copy to brand/social/
```

The dev.to cover is a still: `npx remotion still DevtoCover out/devto-cover.png`, then `sips -Z 1000 out/devto-cover.png --out ../brand/social/devto-panel-cover.png`. Its art (`public/cover/art-1.png`) came from ChatGPT; the mark and words are set on top.
