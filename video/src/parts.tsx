import React from "react";
import { C, mono, sans } from "./theme";

/** The brand mark as the player chip draws it (markSvg in mod/hooks/register.tsx): a white wave in a teal bubble. */
export const Logo: React.FC<{ size: number }> = ({ size }) => (
  <svg viewBox="0 0 64 64" width={size} height={size} style={{ flex: "none" }}>
    <path d="M12 9h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H29l-11 9v-9h-6a8 8 0 0 1-8-8V17a8 8 0 0 1 8-8z" fill={C.teal} />
    <path d="M15 28q4.25-8 8.5 0t8.5 0t8.5 0t8.5 0" fill="none" stroke="#fff" strokeWidth={5} strokeLinecap="round" />
  </svg>
);

export const Wordmark: React.FC<{ size: number }> = ({ size }) => (
  <span style={{ fontFamily: sans, fontWeight: 600, fontSize: size, color: C.text, letterSpacing: "-.01em" }}>
    Speak<b style={{ color: C.tealText, fontWeight: 700 }}>It</b>
  </span>
);

/** The player band SpeakIt draws above Claude's prompt. */
export const Band: React.FC<{
  progress: number; // 0..1
  time: string;
  playing: boolean;
  speed?: string;
  scale?: number;
  highlight?: "pause" | "bar" | "speed" | null;
}> = ({ progress, time, playing, speed = "1×", scale = 1, highlight = null }) => {
  const s = (n: number) => n * scale;
  const ring = (on: boolean): React.CSSProperties =>
    on ? { outline: `${s(2)}px solid ${C.tealText}`, outlineOffset: s(4), borderRadius: s(6) } : {};
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: s(18),
        padding: `${s(12)}px ${s(18)}px`,
        background: C.raised,
        border: `${s(1)}px solid ${C.line}`,
        borderRadius: s(12),
        fontFamily: sans,
        color: C.text,
        fontSize: s(20),
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: s(8) }}>
        <Logo size={s(26)} />
        <Wordmark size={s(19)} />
      </span>
      <span style={{ display: "flex", gap: s(14), color: C.text, fontSize: s(20) }}>
        <span>↺</span>
        <span style={{ width: s(20), textAlign: "center", ...ring(highlight === "pause") }}>{playing ? "⏸" : "▶"}</span>
        <span>■</span>
        <span>↻</span>
      </span>
      <span
        style={{
          flex: 1,
          height: s(6),
          borderRadius: s(3),
          background: C.line,
          position: "relative",
          ...ring(highlight === "bar"),
        }}
      >
        <i
          style={{
            position: "absolute",
            inset: 0,
            width: `${Math.min(100, progress * 100)}%`,
            background: C.teal,
            borderRadius: s(3),
          }}
        />
      </span>
      <span style={{ fontFamily: mono, fontSize: s(16), color: C.muted }}>{time}</span>
      <span style={{ fontFamily: mono, fontSize: s(16), color: C.muted, ...ring(highlight === "speed") }}>{speed}</span>
    </div>
  );
};

export const Kbd: React.FC<{ children: React.ReactNode; size: number; down?: boolean }> = ({ children, size, down }) => (
  <span
    style={{
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: size * 1.5,
      height: size * 1.5,
      padding: `0 ${size * 0.3}px`,
      fontFamily: mono,
      fontSize: size,
      color: down ? C.bg : C.text,
      background: down ? C.tealText : C.raised,
      border: `2px solid ${down ? C.tealText : C.line}`,
      borderBottomWidth: down ? 2 : 6,
      borderRadius: size * 0.25,
      translate: down ? `0px ${size * 0.08}px` : "0px 0px",
    }}
  >
    {children}
  </span>
);

export const Caption: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 64, color: C.text, letterSpacing: "-.02em", lineHeight: 1.1, ...style }}>
    {children}
  </div>
);
