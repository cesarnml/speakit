import { AbsoluteFill, Interactive, interpolate, useCurrentFrame } from "remotion";
import { Logo, Wordmark } from "../parts";
import { C, clamp, mono, out, sans } from "../theme";

export const End = () => {
  const f = useCurrentFrame();
  const a = (start: number) => interpolate(f, [start, start + 14], [0, 1], { ...clamp, easing: out });
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, justifyContent: "center", alignItems: "center" }}>
      <Interactive.Div name="Brand" style={{ display: "flex", alignItems: "center", gap: 28, opacity: a(0) }}>
        <Logo size={130} />
        <Wordmark size={110} />
      </Interactive.Div>
      <Interactive.Div name="Tagline" style={{ marginTop: 30, fontSize: 48, color: C.muted, opacity: a(8) }}>
        Free and open source. Claude Code on macOS.
      </Interactive.Div>
      <Interactive.Div
        name="Install"
        style={{
          marginTop: 60,
          padding: "26px 40px",
          background: C.shell,
          border: `1px solid ${C.line}`,
          borderRadius: 16,
          fontFamily: mono,
          fontSize: 34,
          lineHeight: 1.7,
          color: C.text,
          opacity: a(16),
        }}
      >
        <div><span style={{ color: C.muted }}>$</span> claude plugin marketplace add cesarnml/speakit</div>
        <div><span style={{ color: C.muted }}>$</span> claude plugin install speakit@speakit</div>
      </Interactive.Div>
      <Interactive.Div name="URL" style={{ marginTop: 50, fontSize: 52, fontWeight: 600, color: C.tealText, opacity: a(24) }}>
        speakit-mod.vercel.app
      </Interactive.Div>
    </AbsoluteFill>
  );
};
