import { useId } from "react";

/** Card designs members choose from. Codes match the pass_designs table. */
export const passDesignCodes = ["clifftop", "puffin_island", "beach_huts", "big_beak", "dark_skies", "cymraeg"] as const;
export type PassDesign = (typeof passDesignCodes)[number];

export function isPassDesign(code: string): code is PassDesign {
  return (passDesignCodes as readonly string[]).includes(code);
}

const display = { fontFamily: "var(--font-fredoka), Fredoka, system-ui, sans-serif" };
const body = { fontFamily: "var(--font-body), Nunito, system-ui, sans-serif" };

/** A puffin, drawn facing right, 100 × 130 units before scaling. */
export function Puffin({ x, y, scale, silhouette = false }: { x: number; y: number; scale: number; silhouette?: boolean }) {
  const dark = silhouette ? "#000" : "#14213d";
  const light = silhouette ? "#000" : "#ffffff";
  const face = silhouette ? "#000" : "#e8edf1";
  const beak = silhouette ? "#000" : "#ff6b5b";
  const feet = silhouette ? "#000" : "#ff8a3d";
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cx="40" cy="124" rx="10" ry="4" fill={feet} />
      <ellipse cx="60" cy="124" rx="10" ry="4" fill={feet} />
      <ellipse cx="50" cy="84" rx="34" ry="37" fill={dark} />
      <ellipse cx="54" cy="92" rx="22" ry="27" fill={light} />
      <circle cx="50" cy="38" r="26" fill={dark} />
      <ellipse cx="55" cy="41" rx="18" ry="16" fill={face} />
      <circle cx="60" cy="35" r="3.6" fill={dark} />
      {!silhouette && <path d="M57 30 L63 30" stroke="#ff6b5b" strokeWidth="1.6" strokeLinecap="round" />}
      <path d="M68 24 Q104 36 99 46 Q90 58 68 56 Z" fill={beak} />
      {!silhouette && (
        <>
          <path d="M77 27 Q81 40 77 55" stroke="#ffc93c" strokeWidth="4" fill="none" />
          <path d="M69 25 L69 55" stroke="#5b6b7a" strokeWidth="4" />
          <ellipse cx="44" cy="58" rx="4" ry="3" fill="#ff8a3d" />
        </>
      )}
    </g>
  );
}

interface Theme {
  title: string;
  subtitle: string;
  text: string;
  chipBg: string;
  chipText: string;
  welshFirst?: boolean;
}

const themes: Record<PassDesign, Theme> = {
  clifftop: { title: "#0b3954", subtitle: "#0b3954", text: "#ffffff", chipBg: "#ffffff", chipText: "#0b3954" },
  puffin_island: { title: "#0b3954", subtitle: "#00706d", text: "#ffffff", chipBg: "#ffc93c", chipText: "#0b3954" },
  beach_huts: { title: "#0b3954", subtitle: "#d64535", text: "#0b3954", chipBg: "#0b3954", chipText: "#ffffff" },
  big_beak: { title: "#ffffff", subtitle: "#ffc93c", text: "#ffffff", chipBg: "#ffc93c", chipText: "#14213d" },
  dark_skies: { title: "#ffd96b", subtitle: "#8fd5c3", text: "#e3f6f0", chipBg: "#8fd5c3", chipText: "#0b3954" },
  cymraeg: { title: "#0b3954", subtitle: "#0b3954", text: "#0b3954", chipBg: "#0b3954", chipText: "#ffc93c", welshFirst: true },
};

function Artwork({ design, gid }: { design: PassDesign; gid: string }) {
  switch (design) {
    case "clifftop":
      return (
        <>
          <defs>
            <linearGradient id={`${gid}-sky`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ff9e7a" /><stop offset=".55" stopColor="#ffc93c" /><stop offset="1" stopColor="#ffd96b" />
            </linearGradient>
          </defs>
          <rect width="420" height="265" fill={`url(#${gid}-sky)`} />
          <circle cx="250" cy="118" r="44" fill="#fff3c4" />
          <path d="M0 190 Q120 170 210 186 T420 182 L420 265 L0 265 Z" fill="#00837f" />
          <path d="M240 265 L250 150 L300 136 L360 160 L420 150 L420 265 Z" fill="#0b3954" />
          <rect x="262" y="100" width="16" height="48" fill="#ffffff" />
          <rect x="258" y="94" width="24" height="8" rx="2" fill="#ff6b5b" />
          <rect x="264" y="86" width="12" height="9" fill="#fff3c4" />
          <path d="M0 220 Q60 210 120 222 T240 220 L240 265 L0 265 Z" fill="#0b3954" opacity=".5" />
          <Puffin x={330} y={82} scale={0.64} />
        </>
      );
    case "puffin_island":
      return (
        <>
          <rect width="420" height="265" fill="#e3f6f0" />
          <path d="M150 178 Q200 120 270 140 Q320 150 360 178 Z" fill="#8fd5c3" />
          <path d="M0 178 L420 178 L420 265 L0 265 Z" fill="#00837f" />
          <path d="M0 200 Q35 192 70 200 T140 200 T210 200 T280 200 T350 200 T420 200" stroke="#8fd5c3" strokeWidth="4" fill="none" />
          <path d="M190 72 q10 -10 20 0 q10 -10 20 0" stroke="#0b3954" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <path d="M250 50 q8 -8 16 0 q8 -8 16 0" stroke="#0b3954" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M300 86 q7 -7 14 0 q7 -7 14 0" stroke="#0b3954" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <Puffin x={328} y={70} scale={0.7} />
        </>
      );
    case "beach_huts":
      return (
        <>
          {["#ff6b5b", "#ffffff", "#ffc93c", "#ffffff", "#8fd5c3", "#ffffff", "#00837f"].map((c, i) => (
            <rect key={i} x={i * 60} y="0" width="60" height="265" fill={c} />
          ))}
          <rect x="14" y="14" width="392" height="237" rx="16" fill="#ffffff" />
          <Puffin x={310} y={34} scale={0.84} />
        </>
      );
    case "big_beak":
      return (
        <>
          <rect width="420" height="265" fill="#14213d" />
          <ellipse cx="305" cy="130" rx="100" ry="112" fill="#e8edf1" />
          <circle cx="322" cy="104" r="14" fill="#14213d" />
          <circle cx="327" cy="99" r="4" fill="#ffffff" />
          <path d="M308 82 L338 82" stroke="#ff6b5b" strokeWidth="5" strokeLinecap="round" />
          <path d="M372 64 Q470 110 462 150 Q445 196 372 200 Z" fill="#ff6b5b" />
          <path d="M396 72 Q412 132 396 196" stroke="#ffc93c" strokeWidth="10" fill="none" />
          <path d="M372 64 L372 200" stroke="#5b6b7a" strokeWidth="10" />
        </>
      );
    case "dark_skies":
      return (
        <>
          <defs>
            <linearGradient id={`${gid}-night`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#071f33" /><stop offset="1" stopColor="#0b3954" />
            </linearGradient>
          </defs>
          <rect width="420" height="265" fill={`url(#${gid}-night)`} />
          {[[40, 120, 1.5], [90, 150, 1], [150, 40, 1.6], [210, 90, 1.2], [260, 30, 1], [330, 120, 1.8], [380, 110, 1.2], [190, 140, 1], [120, 96, 1]].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill="#ffffff" />
          ))}
          <circle cx="340" cy="70" r="30" fill="#fff3c4" />
          <circle cx="352" cy="62" r="26" fill="#081f33" />
          <path d="M0 214 Q100 196 200 210 T420 206 L420 265 L0 265 Z" fill="#05182a" />
          <Puffin x={246} y={112} scale={0.66} silhouette />
        </>
      );
    case "cymraeg":
      return (
        <>
          <rect width="420" height="265" fill="#ffc93c" />
          <circle cx="350" cy="120" r="120" fill="#ffd96b" />
          <path d="M0 254 Q60 246 120 254 T240 254 T360 254 T480 254 L480 265 L0 265 Z" fill="#ff6b5b" />
          <Puffin x={282} y={40} scale={1.08} />
        </>
      );
  }
}

export interface PassCardProps {
  design: string;
  name: string;
  /** Text for the second footer line, already localised (e.g. "Valid to Dec 2027"). */
  detail: string;
  /** Card number shown in the chip; a placeholder when the card hasn't been issued. */
  chip: string;
  /** Accessible description of the whole card. */
  label: string;
  demo?: boolean;
  /** Marks a resident card on its face. */
  resident?: boolean;
  className?: string;
}

/** One Puffin Card face, drawn as a single SVG so it scales cleanly to print size. */
export function PassCard({ design, name, detail, chip, label, demo = false, resident = false, className }: PassCardProps) {
  const d: PassDesign = isPassDesign(design) ? design : "puffin_island";
  const theme = themes[d];
  const gid = useId().replace(/:/g, "");
  const first = theme.welshFirst ? "Cerdyn Pâl" : "Puffin Card";
  const second = theme.welshFirst ? "Puffin Card" : "Cerdyn Pâl";
  const chipWidth = Math.max(90, chip.length * 9.4 + 28);
  return (
    <svg viewBox="0 0 420 265" role="img" aria-label={label} className={className} data-pass-design={d}>
      <defs>
        <clipPath id={`${gid}-clip`}><rect width="420" height="265" rx="22" /></clipPath>
      </defs>
      <g clipPath={`url(#${gid}-clip)`}>
        <Artwork design={d} gid={gid} />
        <text x="26" y={theme.welshFirst ? 62 : 54} fill={theme.title} fontSize={theme.welshFirst ? 40 : 30} fontWeight="600" style={display}>{first}</text>
        <text x="26" y={theme.welshFirst ? 86 : 78} fill={theme.subtitle} fontSize="17" fontWeight="500" style={display}>{second}</text>
        {resident && (
          <g data-pass-resident>
            <rect x="26" y="96" width="150" height="22" rx="11" fill={theme.chipBg} />
            <text x="101" y="111.5" textAnchor="middle" fill={theme.chipText} fontSize="12" fontWeight="800" style={body}>
              {theme.welshFirst ? "Preswylydd · Resident" : "Resident · Preswylydd"}
            </text>
          </g>
        )}
        {demo && (
          <g transform={resident ? "translate(0 28)" : undefined}>
            <rect x="26" y="96" width="52" height="20" rx="10" fill="#7a3b00" />
            <text x="52" y="110" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="800" style={body}>DEMO</text>
          </g>
        )}
        <text x="26" y="222" fill={theme.text} fontSize="17" fontWeight="800" style={body}>{name}</text>
        <text x="26" y="242" fill={theme.text} fontSize="13" fontWeight="600" style={body}>{detail}</text>
        <rect x={398 - chipWidth} y="211" width={chipWidth} height="34" rx="17" fill={theme.chipBg} />
        <text x={398 - chipWidth / 2} y="233" textAnchor="middle" fill={theme.chipText} fontSize="15" fontWeight="800" letterSpacing="1" style={body}>{chip}</text>
      </g>
    </svg>
  );
}
