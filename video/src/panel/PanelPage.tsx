import { loadFont } from "@remotion/google-fonts/SchibstedGrotesk";
import React from "react";

// SpeakIt Panel as mod/panel/index.html draws it: its colours, header and highlight, redrawn so the
// video can move the highlight frame by frame.
export const panelSans = loadFont("normal", { weights: ["400", "600", "800"], subsets: ["latin"] }).fontFamily;
const SYS = "-apple-system, BlinkMacSystemFont, system-ui, sans-serif";

export type Theme = "light" | "dark";
export const P = {
  light: { bg: "#f4f7f6", ink: "#10201d", card: "#fff", line: "#d5e0dd", dim: "#4e625e", mark: "#d6efe9" },
  dark: { bg: "#0e1615", ink: "#e6efed", card: "#15211f", line: "#26403b", dim: "#9db3ae", mark: "#1d3a35" },
};
const TEAL = "#13a08f";

// The sample reply on every panel in the video and the site's screenshots.
export const SAMPLE: string[][] = [
  ["Found it. ", "The checkout test was racing the payment mock. ", "The mock answered before the cart finished saving, so about one run in ten read an empty cart."],
  ["I made the test wait for the cart's save event before it calls the mock, and took out the sleep(500) someone added last spring. ", "That sleep was hiding the race, not fixing it."],
  ["I ran the suite 50 times. ", "All green. ", "The change is in cart.test.ts, eleven lines."],
  ["One thing for you to decide: the staging seed data still has last year's tax rates. ", "Want me to update them in a separate PR?"],
];

/** Where the voice is: paragraph and sentence, or -1 for none. */
export type Place = { para: number; sentence: number };

/** The place at `t` (0..1 of the reply), each sentence's share of time by its length. */
export const placeAt = (t: number): Place => {
  if (t < 0 || t >= 1) return { para: -1, sentence: -1 };
  const all = SAMPLE.flatMap((p, i) => p.map((s, j) => ({ i, j, n: s.length })));
  const total = all.reduce((a, b) => a + b.n, 0);
  let at = t * total;
  for (const x of all) {
    if (at < x.n) return { para: x.i, sentence: x.j };
    at -= x.n;
  }
  return { para: -1, sentence: -1 };
};

export const Mark: React.FC<{ size: number; moving?: number }> = ({ size, moving }) => (
  <svg viewBox="0 0 64 64" width={size} height={size} style={{ flex: "none" }}>
    <defs>
      <clipPath id="panel-in">
        <rect x="12" y="18" width="40" height="20" />
      </clipPath>
    </defs>
    <path d="M12 9h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H29l-11 9v-9h-6a8 8 0 0 1-8-8V17a8 8 0 0 1 8-8z" fill={TEAL} />
    {moving === undefined ? (
      <path d="M15 28q4.25-8 8.5 0t8.5 0t8.5 0t8.5 0" fill="none" stroke="#fff" strokeWidth={5} strokeLinecap="round" />
    ) : (
      <g clipPath="url(#panel-in)">
        <path
          d="M-2 28q4.25-8 8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0"
          fill="none"
          stroke="#fff"
          strokeWidth={5}
          strokeLinecap="round"
          style={{ translate: `${-((moving * 17) % 17)}px 0px` }}
        />
      </g>
    )}
  </svg>
);

export const PanelPage: React.FC<{
  theme: Theme;
  scale?: number;
  status: string;
  reading: boolean;
  frame: number; // for the moving wave and the pulsing dot
  place: Place;
  shown: boolean; // the reply is on the page
  button?: "start" | "pressed" | null;
  hint?: string;
  style?: React.CSSProperties;
}> = ({ theme, scale = 1, status, reading, frame, place, shown, button = null, hint, style }) => {
  const c = P[theme];
  const s = (n: number) => n * scale;
  const pulse = reading ? 1 + 0.6 * Math.max(0, Math.sin((frame / 36) * Math.PI * 2)) : 1;
  return (
    <div style={{ background: c.bg, color: c.ink, fontFamily: panelSans, fontSize: s(17), lineHeight: 1.6, height: "100%", overflow: "hidden", ...style }}>
      <div style={{ background: c.card, borderBottom: `${s(3)}px solid ${TEAL}`, padding: `${s(16)}px ${s(20)}px ${s(14)}px`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: s(12) }}>
        <div style={{ display: "flex", alignItems: "center", gap: s(8), fontFamily: SYS, fontWeight: 300, fontSize: s(32), lineHeight: 1, letterSpacing: "-.01em" }}>
          <Mark size={s(46)} moving={reading ? frame / 36 : undefined} />
          <span>
            Speak<span style={{ fontWeight: 800, color: TEAL }}>It</span>
          </span>
          <span style={{ alignSelf: "flex-end", margin: `0 0 ${s(3)}px ${s(6)}px`, fontFamily: panelSans, fontWeight: 700, fontSize: s(13), letterSpacing: ".12em", color: c.dim }}>PANEL</span>
        </div>
        <span style={{ display: "flex", alignItems: "center", gap: s(8), fontWeight: 600, fontSize: s(15), color: reading ? c.ink : c.dim, whiteSpace: "nowrap" }}>
          <i style={{ width: s(10), height: s(10), borderRadius: "50%", background: TEAL, opacity: reading ? 1 : 0.45, scale: String(pulse) }} />
          {status}
        </span>
      </div>
      <div style={{ padding: `${s(20)}px ${s(16)}px` }}>
        {button && (
          <div style={{ marginBottom: s(16) }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                minHeight: s(44),
                padding: `0 ${s(18)}px`,
                borderRadius: s(10),
                background: TEAL,
                color: "#fff",
                fontWeight: 800,
                fontSize: s(16),
                filter: button === "pressed" ? "brightness(.85)" : undefined,
                scale: button === "pressed" ? "0.97" : "1",
              }}
            >
              Start listening
            </span>
          </div>
        )}
        <div style={{ background: c.card, border: `1px solid ${c.line}`, borderRadius: s(14), padding: `${s(8)}px ${s(22)}px`, minHeight: s(300) }}>
          {!shown ? (
            <p style={{ margin: `${s(14)}px 0`, padding: `${s(6)}px ${s(12)}px`, color: c.dim }}>{hint}</p>
          ) : (
            SAMPLE.map((para, i) => {
              const now = place.para === i;
              return (
                <p
                  key={i}
                  style={{
                    margin: `${s(14)}px 0`,
                    padding: `${s(6)}px ${s(12)}px`,
                    color: place.para >= 0 && !now ? c.dim : c.ink,
                    boxShadow: now ? `inset ${s(3)}px 0 0 ${TEAL}` : undefined,
                  }}
                >
                  {para.map((text, j) => {
                    const on = now && place.sentence === j;
                    return (
                      <span key={j} style={on ? { background: c.mark, boxShadow: `0 0 0 ${s(2)}px ${c.mark}`, borderRadius: s(3) } : undefined}>
                        {text}
                      </span>
                    );
                  })}
                </p>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
