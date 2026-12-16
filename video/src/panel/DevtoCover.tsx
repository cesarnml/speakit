import { AbsoluteFill, Img, staticFile } from "remotion";
import { Logo } from "../parts";
import { mono, sans } from "../theme";

// The dev.to cover for the SpeakIt Panel post (1000×420, rendered at 2×): art from ChatGPT on
// paper, with the real mark, wordmark and title set on top. Paper colours from brand/README.md.
const INK = "#14181A";
const TEAL_TEXT = "#0E7C6F";

export const DevtoCover: React.FC<{ art: string }> = ({ art }) => (
  <AbsoluteFill style={{ background: "#F5EFE7", fontFamily: sans }}>
    <Img
      src={staticFile(art)}
      style={{
        position: "absolute",
        right: -40,
        top: "50%",
        width: "96%",
        WebkitMaskImage: "linear-gradient(90deg, transparent 18%, #000 42%)",
        translate: "0 -50%",
        maskImage: "linear-gradient(90deg, transparent 18%, #000 42%)",
      }}
    />
    <div style={{ position: "absolute", left: 110, top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}>
      <div style={{ fontFamily: mono, fontSize: 30, letterSpacing: ".16em", color: TEAL_TEXT, fontWeight: 500 }}>NEW IN SPEAKIT 0.2</div>
      <div style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 26 }}>
        <Logo size={150} />
        <span style={{ fontSize: 138, fontWeight: 600, letterSpacing: "-.02em", color: INK, lineHeight: 1 }}>
          Speak<b style={{ color: TEAL_TEXT, fontWeight: 700 }}>It</b>
        </span>
      </div>
      <div style={{ marginTop: 14, fontSize: 128, fontWeight: 700, letterSpacing: "-.03em", color: INK, lineHeight: 1 }}>Panel</div>
      <div style={{ marginTop: 34, fontSize: 40, color: "#3E4649", maxWidth: 620, lineHeight: 1.3 }}>Claude Code replies, read aloud, the sentence highlighted.</div>
    </div>
  </AbsoluteFill>
);
