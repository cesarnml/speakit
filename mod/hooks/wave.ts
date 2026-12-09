// The chip's squiggle as SVG, for surfaces that draw `Svg` (the desktop app, the editor, phones).
// While a reply plays, three thin sine waves drift at different speeds and swell, animated by the
// surface's own renderer: the mod sends one drawing when playback starts and one when it ends,
// never a frame. A viewer whose system asks for less motion gets the still wave (the SVG sees the
// system preference, not the app's own motion setting, which hooks cannot read).

export type WaveLook = 'speaking' | 'idle' | 'off'

export const WAVE_WIDTH = 26
export const WAVE_HEIGHT = 14

const CLAY = '#D97757' // Claude's accent, readable on light and dark backgrounds
const GREY = '#9A9A9A' // a neutral that reads as quiet text on both

// One period is 13 units; the path runs from one period left of the view to three past it, so
// sliding it by one period loops without a seam.
const PERIOD = 13
const HALF = PERIOD / 2
const wavePath = (amplitude: number) =>
  `M${-PERIOD} 7 q${HALF / 2} ${-amplitude * 2} ${HALF} 0` + ` t${HALF} 0`.repeat(7)

const FADE = `
  <linearGradient id="f" x1="0" x2="1">
    <stop offset="0" stop-color="#fff" stop-opacity="0"/>
    <stop offset=".22" stop-color="#fff"/>
    <stop offset=".78" stop-color="#fff"/>
    <stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
  <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${WAVE_WIDTH}" height="${WAVE_HEIGHT}"><rect width="${WAVE_WIDTH}" height="${WAVE_HEIGHT}" fill="url(#f)"/></mask>`

function frame(defs: string, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}" ` +
    `width="${WAVE_WIDTH}" height="${WAVE_HEIGHT}"><defs>${FADE}${defs}</defs>${body}</svg>`
  )
}

const SPEAKING = frame(
  `<style>
    .slide { animation: slide 1.15s linear infinite; }
    .slide.fast { animation-duration: .72s; animation-direction: reverse; }
    .slide.slow { animation-duration: 1.9s; }
    .swell { transform-origin: ${WAVE_WIDTH / 2}px 7px; animation: swell 1.7s ease-in-out infinite; }
    .swell.late { animation-delay: -.55s; animation-duration: 1.3s; }
    .swell.later { animation-delay: -1.1s; animation-duration: 2.2s; }
    @keyframes slide { to { transform: translateX(-${PERIOD}px); } }
    @keyframes swell { 0%, 100% { transform: scaleY(.45); } 50% { transform: scaleY(1); } }
    @media (prefers-reduced-motion: reduce) { .slide, .swell { animation: none; } }
  </style>`,
  `<g mask="url(#m)" fill="none" stroke="${CLAY}" stroke-linecap="round">
    <g class="swell later" opacity=".35"><path class="slide slow" stroke-width="1" d="${wavePath(2.2)}"/></g>
    <g class="swell late" opacity=".6"><path class="slide fast" stroke-width="1.1" d="${wavePath(3)}"/></g>
    <g class="swell"><path class="slide" stroke-width="1.6" d="${wavePath(4)}"/></g>
  </g>`,
)

const still = (opacity: number) =>
  frame(
    '',
    `<g mask="url(#m)" fill="none" stroke="${GREY}" stroke-linecap="round" opacity="${opacity}">
      <path stroke-width="1.5" d="${wavePath(2.6)}"/>
    </g>`,
  )

const LOOKS: Record<WaveLook, string> = { speaking: SPEAKING, idle: still(1), off: still(0.45) }

export function waveSvg(look: WaveLook): string {
  return LOOKS[look]
}
