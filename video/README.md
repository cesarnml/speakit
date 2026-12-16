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
