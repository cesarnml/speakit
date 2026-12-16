import React from "react";
import { Logo } from "../parts";
import { C, mono, sans } from "../theme";

// The 0.2 band as mod/hooks/register.tsx draws it with the panel: paragraph skips, the bar, the
// time, the speed pill, SayIt's head, ▤ (teal while the pane is open), the voice, the faint flag.
const INK = "#A8AEB5";
const TEAL = "#13A08F";
const SAYIT_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACYAAAAmCAYAAACoPemuAAAAAXNSR0IArs4c6QAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAJqADAAQAAAABAAAAJgAAAACnOgJhAAAC9klEQVRYCe2XzW9MURiHZ6oWJDSkpZpiupAKscLKRypYUOGv6MZKIrqxwkKoSCQiIcTCRyTYWIlGJEKIDSFFLEi7kAgVRX1UGc/vuvfk3JlO7zkzZxKLeZOn5+P+3ve8854z53ZyuYY1KlDfCuRdwheLRenaYDOsgWXxWPM/YRxewXO4Dy/z+fxv2vqYEoJNcAMmwNWGEB6A1uCZEbQNrkItNobz7mDJEawbXteSUYlvP2OnY5N8iDIxARbw8BEsTUQB2m/E6ODcjbnGarKFJKXxaQiZlJaY7RszVTES6yHAHQhtRQK2ULEvroFTFcOpz9XRU6cCbPDxMYlRrWYct/k4e2p7fPQmMZy6YZ6Ps6d2sY/eTqzg41iF1vl8Kbad2KwqFvNx0avK2ezEvjp7VSfs4xzPdHW1Ext2dapStw6/gySXuqIqxTKi+Fv5AWFLJXGA+T/E6OU+u5kVy66Y/k25neVQ43OtN0AR7HVzjLsgtc1GwKfQ7XyhxoWz3N8iOMtaqpwSao4TOsfwEH2zg6aTCGmfwEqNA9tD4m0hqXEloEJgJ5nT8XkMl6CT+U+0qesix+Qkc/16UAdTtb7HcXeS1H76t2Av3AP957EdpjYcmuAUhLRjBCskK9LfCD+gFUZhB1yHo4nGnLFkgqpp//fAYDIXoO0lhv1KUoX0bi7ACCyC9zAfIitLTLMkN0GzC+5qHMCWE6PLiqMzrPOt7V0IH2EufIbIpkxMT0hO5+FwpKr9zyghrlhh9EvrIihZ/WB5AKthCLKNPW+HEDZIEFUoMvVBV8UZOA/r4Re0Jxrt83SmLQ1hI+yA7snI4v4kiexjQmtcg8vwDiLLSswcxsRhmlZbfwJ0ZpaAtkjn5g0cgTIjwejHCQke5+FTO/kysT2Bw1ZwtWcIddVom4T6EXZM135WxVa5BkKn6vKh/71u6Jut84hhpBW/lbFirVFmdzqQdGbL3BQVK8Y2zCDEHHhREsp8u+J5e7yCueESfWPYqMB/WYG/fsOIpl1sqJgAAAAASUVORK5CYII=";

const Icon: React.FC<{ size: number; children: React.ReactNode; vb?: string; ring?: boolean }> = ({ size, children, vb = "0 0 24 24", ring }) => (
  <svg viewBox={vb} width={size} height={size} style={{ flex: "none", outline: ring ? `2px solid ${C.tealText}` : undefined, outlineOffset: 6, borderRadius: 6 }}>
    {children}
  </svg>
);

export const BandV2: React.FC<{
  scale?: number;
  progress: number;
  time: string;
  playing: boolean;
  paneOpen: boolean;
  ringPanel?: boolean;
  voice?: string;
}> = ({ scale = 1, progress, time, playing, paneOpen, ringPanel, voice = "Claude" }) => {
  const s = (n: number) => n * scale;
  const i = s(22);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: s(14), padding: `${s(10)}px ${s(14)}px`, background: C.raised, border: `1px solid ${C.line}`, borderRadius: s(12), fontFamily: sans, color: C.text, fontSize: s(16) }}>
      <span style={{ display: "flex", alignItems: "center", gap: s(6), fontFamily: "-apple-system, system-ui, sans-serif", fontSize: s(19) }}>
        <Logo size={s(26)} />
        <span style={{ fontWeight: 300 }}>
          Speak<b style={{ fontWeight: 800, color: TEAL }}>It</b>
        </span>
      </span>
      <Icon size={i}>
        <rect x="5" y="6" width="2.4" height="12" rx="1" fill={INK} />
        <path d="M18.5 6.6v10.8a.7.7 0 0 1-1.1.6L10 12.6a.7.7 0 0 1 0-1.2l7.4-5.4a.7.7 0 0 1 1.1.6z" fill={INK} />
      </Icon>
      <Icon size={i}>
        {playing ? (
          <>
            <rect x="6.5" y="5" width="4" height="14" rx="1.2" fill={INK} />
            <rect x="13.5" y="5" width="4" height="14" rx="1.2" fill={INK} />
          </>
        ) : (
          <path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" fill={INK} />
        )}
      </Icon>
      <Icon size={i}>
        <rect x="6" y="6" width="12" height="12" rx="2.2" fill={INK} />
      </Icon>
      <Icon size={i}>
        <rect x="16.6" y="6" width="2.4" height="12" rx="1" fill={INK} />
        <path d="M5.5 6.6v10.8a.7.7 0 0 0 1.1.6l7.4-5.4a.7.7 0 0 0 0-1.2L6.6 6a.7.7 0 0 0-1.1.6z" fill={INK} />
      </Icon>
      <span style={{ flex: 1, minWidth: s(60), height: s(5), borderRadius: s(3), background: C.line, position: "relative" }}>
        <i style={{ position: "absolute", inset: 0, width: `${Math.min(100, progress * 100)}%`, background: TEAL, borderRadius: s(3) }} />
      </span>
      <span style={{ fontFamily: mono, fontSize: s(14), color: C.muted, whiteSpace: "nowrap" }}>{time}</span>
      <Icon size={s(34)} vb="0 0 34 20">
        <rect x="1.65" y="3.15" width="30.7" height="13.7" rx="3.2" fill="none" stroke={INK} strokeWidth="1.3" />
        <text x="17" y="13.9" textAnchor="middle" fontFamily="-apple-system, system-ui" fontSize="10.5" fontWeight="650" fill={INK}>
          1×
        </text>
      </Icon>
      <span style={{ width: i, height: i, flex: "none", background: INK, WebkitMaskImage: `url(${SAYIT_PNG})`, WebkitMaskSize: "100% 100%" }} />
      <Icon size={i} ring={ringPanel}>
        <rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke={paneOpen ? TEAL : INK} strokeWidth="1.8" fill="none" />
        <path d="M14.5 5v14" stroke={paneOpen ? TEAL : INK} strokeWidth="1.8" />
        <path d="M16.8 9.2h1.6M16.8 12h1.6M16.8 14.8h1.6" stroke={paneOpen ? TEAL : INK} strokeWidth="1.5" strokeLinecap="round" />
      </Icon>
      <span style={{ display: "flex", alignItems: "center", gap: s(4), color: C.muted, whiteSpace: "nowrap" }}>
        <Icon size={i}>
          <g fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z" />
            <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4" />
          </g>
        </Icon>
        {voice}
      </span>
      <Icon size={s(20)}>
        <path d="M6.5 3.5v17" stroke="#8A8F9866" strokeWidth="2" strokeLinecap="round" />
        <path d="M7.5 4.5h10.2l-2.6 4 2.6 4H7.5z" fill="#8A8F9866" />
      </Icon>
    </div>
  );
};
