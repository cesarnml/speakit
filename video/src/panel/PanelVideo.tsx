import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Interactive, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Logo, Wordmark } from "../parts";
import { C, clamp, mono, out, sans } from "../theme";
import { BandV2 } from "./BandV2";
import { PanelPage, placeAt, SAMPLE } from "./PanelPage";

// SpeakIt Panel, the 0.2 feature: a silent tour for the site, the README and LinkedIn.
export const PANEL_SCENES = { intro: 80, desk: 560, modes: 200, outro: 130 };
const T = 12;
export const PANEL_LEN = Object.values(PANEL_SCENES).reduce((a, b) => a + b, 0) - T * 3;

// ▤ as the band draws it, inline with text.
const PanelIcon: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} style={{ verticalAlign: "-0.14em" }} fill="none" stroke={color} strokeLinecap="round">
    <rect x="3.5" y="5" width="17" height="14" rx="2.5" strokeWidth="1.8" />
    <path d="M14.5 5v14" strokeWidth="1.8" />
    <path d="M16.8 9.2h1.6M16.8 12h1.6M16.8 14.8h1.6" strokeWidth="1.5" />
  </svg>
);

const fadeIn = (f: number, start: number, len = 16) => interpolate(f, [start, start + len], [0, 1], { ...clamp, easing: out });
const rise = (f: number, start: number, len = 16) => interpolate(f, [start, start + len], ["0px 28px", "0px 0px"], { ...clamp, easing: out });

const Cursor: React.FC<{ x: number; y: number; down: boolean }> = ({ x, y, down }) => (
  <svg viewBox="0 0 16 20" width={34} height={42} style={{ position: "absolute", left: x, top: y, scale: down ? "0.88" : "1", transformOrigin: "0 0", filter: "drop-shadow(0 4px 10px rgba(0,0,0,.5))" }}>
    <path d="M1 1v15l4-4 3 7 3-1-3-7h6z" fill="#fff" stroke="#14181A" strokeWidth={1.2} strokeLinejoin="round" />
  </svg>
);

// ── Intro ──
const Intro = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, justifyContent: "center", alignItems: "center" }}>
      <Interactive.Div name="Eyebrow" style={{ fontFamily: mono, fontSize: 34, letterSpacing: ".14em", color: C.tealText, opacity: fadeIn(f, 4), translate: rise(f, 4) }}>
        NEW IN SPEAKIT 0.2
      </Interactive.Div>
      <Interactive.Div name="Title" style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 30, fontSize: 140, fontWeight: 700, letterSpacing: "-.03em", color: C.text, opacity: fadeIn(f, 14), translate: rise(f, 14) }}>
        <Logo size={136} />
        <span>
          SpeakIt <span style={{ color: C.tealText }}>Panel</span>
        </span>
      </Interactive.Div>
      <Interactive.Div name="Line" style={{ marginTop: 34, fontSize: 52, color: C.muted, opacity: fadeIn(f, 30), translate: rise(f, 30) }}>
        Claude's replies, read aloud, right beside your session.
      </Interactive.Div>
    </AbsoluteFill>
  );
};

// ── Desk: the session, the band, ▤, the pane, Start listening, the read-along ──
const WIN = { x: 110, y: 200, w: 1700, h: 820 };
const PANE_W = 760;
const BAR = 52;
const OPEN = 112; // ▤ clicked
const ARM = 196; // Start listening clicked
const READ = [212, 540]; // the reply read, start to end
const TOTAL_S = 42;

/** The sound cut: each sentence's clip and its frames, from panel-audio.json. */
export type Timeline = { para: number; sentence: number; clip: string; from: number; len: number }[];

const Desk: React.FC<{ timeline?: Timeline }> = ({ timeline }) => {
  const f = useCurrentFrame();
  const readEnd = timeline ? timeline[timeline.length - 1].from + timeline[timeline.length - 1].len : READ[1];
  const totalS = timeline ? Math.round((readEnd - READ[0]) / 30) : TOTAL_S;
  const paneX = interpolate(f, [OPEN, OPEN + 26], [PANE_W, 0], { ...clamp, easing: out });
  const paneOpen = f >= OPEN;
  const reading = f >= ARM + 8 && f < readEnd;
  const t = (f - READ[0]) / (readEnd - READ[0]);
  const hit = timeline?.find((x, i) => f >= x.from && f < (timeline[i + 1]?.from ?? readEnd));
  const place = timeline ? (hit ? { para: hit.para, sentence: hit.sentence } : { para: -1, sentence: -1 }) : placeAt(t);
  const progress = Math.max(0, Math.min(1, t));
  const secs = Math.round(progress * totalS);
  // The cursor: in from below, to ▤ on the band, then to Start listening in the pane.
  const cx = interpolate(f, [40, OPEN - 6, OPEN + 34, ARM - 6], [1150, 840, 840, 1172], { ...clamp, easing: out });
  const cy = interpolate(f, [40, OPEN - 6, OPEN + 34, ARM - 6], [1100, 876, 876, 404], { ...clamp, easing: out });
  const down = (f >= OPEN - 3 && f < OPEN + 3) || (f >= ARM - 3 && f < ARM + 3);
  const cursorOpacity = interpolate(f, [ARM + 20, ARM + 34], [1, 0], clamp);
  const cap = (a: number, b: number) => Math.min(fadeIn(f, a, 12), interpolate(f, [b - 12, b], [1, 0], clamp));
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans }}>
      <div style={{ position: "absolute", top: 70, width: "100%", textAlign: "center", fontSize: 60, fontWeight: 600, letterSpacing: "-.02em", color: C.text }}>
        <Interactive.Div name="Caption 1" style={{ position: "absolute", width: "100%", opacity: cap(0, OPEN + 8) }}>
          Claude's done. <span style={{ color: C.tealText }}>Click <PanelIcon size={64} color={C.tealText} /> on the player.</span>
        </Interactive.Div>
        <Interactive.Div name="Caption 2" style={{ position: "absolute", width: "100%", opacity: cap(OPEN + 8, ARM + 10) }}>
          SpeakIt Panel opens <span style={{ color: C.tealText }}>beside your session.</span>
        </Interactive.Div>
        <Interactive.Div name="Caption 3" style={{ position: "absolute", width: "100%", opacity: cap(ARM + 10, 380) }}>
          Press Start listening once. <span style={{ color: C.tealText }}>Replies read themselves.</span>
        </Interactive.Div>
        <Interactive.Div name="Caption 4" style={{ position: "absolute", width: "100%", opacity: cap(380, 99999) }}>
          Follow along, <span style={{ color: C.tealText }}>a sentence at a time.</span>
        </Interactive.Div>
      </div>

      <div
        style={{
          position: "absolute",
          left: WIN.x,
          top: WIN.y,
          width: WIN.w,
          height: WIN.h,
          background: C.surface,
          border: `1px solid ${C.line}`,
          borderRadius: 20,
          overflow: "hidden",
          boxShadow: "0 40px 120px rgba(0,0,0,.5)",
          opacity: fadeIn(f, 0, 12),
        }}
      >
        <div style={{ height: BAR, display: "flex", alignItems: "center", gap: 10, padding: "0 22px", background: C.shell, color: C.muted, fontSize: 20 }}>
          <i style={{ width: 14, height: 14, borderRadius: 7, background: "#3a4448" }} />
          <i style={{ width: 14, height: 14, borderRadius: 7, background: "#3a4448" }} />
          <i style={{ width: 14, height: 14, borderRadius: 7, background: "#3a4448" }} />
          <span style={{ marginLeft: 14 }}>Claude Code</span>
        </div>

        {/* The session */}
        <div style={{ position: "absolute", left: 0, top: BAR, bottom: 0, width: WIN.w - PANE_W, padding: "34px 48px", display: "flex", flexDirection: "column" }}>
          <div style={{ alignSelf: "flex-end", background: C.raised, borderRadius: 14, padding: "12px 18px", fontSize: 22, color: C.text }}>
            The checkout test is flaky again. Can you look?
          </div>
          <div style={{ marginTop: 22, fontFamily: mono, fontSize: 17, color: C.muted, lineHeight: 1.8 }}>
            <div><span style={{ color: C.tealText }}>●</span> Read cart.test.ts</div>
            <div><span style={{ color: C.tealText }}>●</span> Ran npm test 50 times</div>
          </div>
          <div style={{ marginTop: 14, fontSize: 21, lineHeight: 1.55, color: C.text }}>
            {SAMPLE.map((p, i) => (
              <p key={i} style={{ margin: "0 0 12px", opacity: fadeIn(f, 4 + i * 7, 10) }}>
                {p.join("")}
              </p>
            ))}
          </div>
          <div style={{ marginTop: "auto", opacity: fadeIn(f, 30, 12), translate: rise(f, 30, 12) }}>
            <BandV2 scale={1.05} progress={progress} time={`0:${String(secs).padStart(2, "0")} / 0:${totalS}`} playing={reading} paneOpen={paneOpen} ringPanel={f >= OPEN - 10 && f < OPEN + 14} voice={timeline ? "Russell" : undefined} />
          </div>
          <div style={{ marginTop: 12, border: `1px solid ${C.line}`, borderRadius: 14, padding: "16px 18px", fontSize: 20, color: C.muted }}>Reply to Claude…</div>
        </div>

        {/* The side pane */}
        <div style={{ position: "absolute", right: 0, top: BAR, bottom: 0, width: PANE_W, translate: `${paneX}px 0px`, borderLeft: `1px solid ${C.line}`, overflow: "hidden" }}>
          <PanelPage
            theme="dark"
            scale={1.22}
            frame={f}
            status={f < ARM + 8 ? "Press Start listening" : reading ? (timeline ? "Reading with SayIt" : "Reading") : "Listening"}
            reading={reading}
            place={reading ? place : { para: -1, sentence: -1 }}
            shown={f >= ARM + 8}
            button={f < ARM - 3 ? "start" : f < ARM + 8 ? "pressed" : null}
            hint="Keep this panel open beside your Claude Code session. Press Start listening and replies are read here in Claude's voice."
          />
        </div>
      </div>
      <div style={{ opacity: cursorOpacity }}>
        <Cursor x={cx} y={cy} down={down} />
      </div>
      {timeline && (
        <>
          <Sequence name="Click ▤" from={OPEN - 2} durationInFrames={10}>
            <Audio src={staticFile("audio/panel/click.m4a")} />
          </Sequence>
          <Sequence name="Click Start" from={ARM - 2} durationInFrames={10}>
            <Audio src={staticFile("audio/panel/click.m4a")} />
          </Sequence>
          {timeline.map((x) => (
            <Sequence key={x.clip} name={x.clip} from={x.from} durationInFrames={x.len}>
              <Audio src={staticFile(`audio/panel/${x.clip}.m4a`)} />
            </Sequence>
          ))}
        </>
      )}
    </AbsoluteFill>
  );
};

// ── Modes: with SayIt the panel reads along; without, it is the voice ──
const Modes = () => {
  const f = useCurrentFrame();
  const side = (theme: "light" | "dark", label: React.ReactNode, sub: string, status: string, start: number, delay: number) => (
    <div style={{ width: 780, opacity: fadeIn(f, delay), translate: rise(f, delay) }}>
      <div style={{ fontSize: 48, fontWeight: 600, letterSpacing: "-.02em", color: C.text }}>{label}</div>
      <div style={{ marginTop: 8, marginBottom: 28, fontSize: 32, color: C.muted }}>{sub}</div>
      <div style={{ height: 520, borderRadius: 18, overflow: "hidden", border: `1px solid ${C.line}`, boxShadow: "0 30px 90px rgba(0,0,0,.45)" }}>
        <PanelPage theme={theme} scale={1.08} frame={f} status={status} reading place={placeAt((f - start) / 260)} shown />
      </div>
    </div>
  );
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, justifyContent: "center", alignItems: "center", flexDirection: "row", gap: 120 }}>
      {side("light", <>Have SayIt? <span style={{ color: C.tealText }}>It reads along.</span></>, "SayIt speaks. The panel marks the sentence.", "Reading with SayIt", -40, 0)}
      {side("dark", <>No SayIt? <span style={{ color: C.tealText }}>It's the voice.</span></>, "Replies are read in Claude's own voice.", "Reading", -120, 10)}
    </AbsoluteFill>
  );
};

// ── Outro ──
const Outro = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, justifyContent: "center", alignItems: "center" }}>
      <Interactive.Div name="Brand" style={{ display: "flex", alignItems: "center", gap: 28, opacity: fadeIn(f, 0) }}>
        <Logo size={130} />
        <Wordmark size={110} />
      </Interactive.Div>
      <Interactive.Div name="How" style={{ marginTop: 50, fontSize: 52, color: C.text, opacity: fadeIn(f, 10), display: "flex", alignItems: "center", gap: 22 }}>
        Type
        <span style={{ fontFamily: mono, fontSize: 46, background: C.shell, border: `1px solid ${C.line}`, borderRadius: 12, padding: "8px 20px", color: C.tealText }}>/speakit panel</span>
        or click <PanelIcon size={56} color={C.text} /> on the player.
      </Interactive.Div>
      <Interactive.Div name="Tagline" style={{ marginTop: 40, fontSize: 40, color: C.muted, opacity: fadeIn(f, 20) }}>
        Free and open source. Claude Code on macOS.
      </Interactive.Div>
      <Interactive.Div name="URL" style={{ marginTop: 44, fontSize: 52, fontWeight: 600, color: C.tealText, opacity: fadeIn(f, 28) }}>
        speakit-mod.vercel.app
      </Interactive.Div>
    </AbsoluteFill>
  );
};

const xf = <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: T })} />;

export const PanelVideo = () => (
  <TransitionSeries>
    <TransitionSeries.Sequence name="Intro" durationInFrames={PANEL_SCENES.intro}>
      <Intro />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Desk" durationInFrames={PANEL_SCENES.desk}>
      <Desk />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Modes" durationInFrames={PANEL_SCENES.modes}>
      <Modes />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Outro" durationInFrames={PANEL_SCENES.outro}>
      <Outro />
    </TransitionSeries.Sequence>
  </TransitionSeries>
);

// The README's still: the title with a play button, so it reads as a video.
export const PanelPoster = () => (
  <AbsoluteFill style={{ background: C.bg, fontFamily: sans, justifyContent: "center", alignItems: "center" }}>
    <div style={{ fontFamily: mono, fontSize: 34, letterSpacing: ".14em", color: C.tealText }}>NEW IN SPEAKIT 0.2</div>
    <div style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 30, fontSize: 140, fontWeight: 700, letterSpacing: "-.03em", color: C.text }}>
      <Logo size={136} />
      <span>
        SpeakIt <span style={{ color: C.tealText }}>Panel</span>
      </span>
    </div>
    <div style={{ marginTop: 70, display: "flex", alignItems: "center", gap: 28, fontSize: 44, color: C.muted }}>
      <span style={{ width: 120, height: 120, borderRadius: 60, background: C.teal, display: "flex", justifyContent: "center", alignItems: "center" }}>
        <svg viewBox="0 0 24 24" width={52} height={52} style={{ marginLeft: 8 }}>
          <path d="M5 3l16 9-16 9z" fill="#fff" />
        </svg>
      </span>
      Watch the tour ({Math.floor(PANEL_LEN / 30 / 60)}:{String(Math.round(PANEL_LEN / 30) % 60).padStart(2, "0")})
    </div>
  </AbsoluteFill>
);

export const Scenes = { Intro, Desk, Modes, Outro };
export const DESK_READ_START = READ[0];
