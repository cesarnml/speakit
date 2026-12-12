import { AbsoluteFill } from "remotion";
import { Logo, Wordmark } from "./parts";
import { C, sans } from "./theme";

// The README's still for the demo: the title card with a play button, so it reads as a video.
export const Poster = () => (
  <AbsoluteFill style={{ background: C.bg, justifyContent: "center", alignItems: "center", fontFamily: sans }}>
    <div style={{ fontSize: 120, fontWeight: 700, color: C.text, letterSpacing: "-.03em" }}>Stop reading Claude.</div>
    <div
      style={{
        fontSize: 120,
        fontWeight: 700,
        color: C.tealText,
        letterSpacing: "-.03em",
        display: "flex",
        alignItems: "center",
        gap: 30,
      }}
    >
      <span>Listen with</span>
      <span style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <Logo size={118} />
        <Wordmark size={120} />
      </span>
    </div>
    <div style={{ marginTop: 80, display: "flex", alignItems: "center", gap: 28, fontSize: 44, color: C.muted }}>
      <span
        style={{
          width: 120,
          height: 120,
          borderRadius: 60,
          background: C.teal,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <svg viewBox="0 0 24 24" width={52} height={52} style={{ marginLeft: 8 }}>
          <path d="M5 3l16 9-16 9z" fill="#fff" />
        </svg>
      </span>
      Watch the demo, sound on (0:43)
    </div>
  </AbsoluteFill>
);
