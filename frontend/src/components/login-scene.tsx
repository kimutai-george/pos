"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import styles from "./login-scene.module.css";

// The scene is drawn in an 840×620 box with the pavement at y = 540. It is
// drawn with overflow visible: the street, the road and the sky run past the
// box, so a panel of any shape shows the whole street with no hard edges.
const GROUND = 540;

const SKY = {
  day: "linear-gradient(180deg, #4f9df0 0%, #9fd0fb 58%, #ffe3c2 100%)",
  night: "linear-gradient(180deg, #0f1436 0%, #262a63 58%, #5a3d7a 100%)",
} as const;

// Fixed, so the server and the browser draw the same sky.
const STARS = [
  [40, 60, 1.6], [130, 150, 1.1], [210, 30, 1.3], [300, 110, 1], [380, 40, 1.6], [470, 150, 1.1], [540, 70, 1.3],
  [700, 40, 1.2], [780, 140, 1.5], [90, -80, 1.2], [330, -140, 1.5], [600, -100, 1.1], [760, -200, 1.4],
  [-120, 90, 1.2], [960, 60, 1.3], [200, -260, 1.2], [520, -300, 1.5],
] as const;

const delay = (s: number) => ({ animationDelay: `${s}s` }) as CSSProperties;

const isNight = () => {
  const hour = new Date().getHours();
  return hour < 6 || hour >= 18;
};
const subscribe = (onChange: () => void) => {
  const timer = setInterval(onChange, 60_000);
  return () => clearInterval(timer);
};

/** Whether it is night where the viewer is; the street lights up after 18:00. */
export function useNight() {
  return useSyncExternalStore(subscribe, isNight, () => false);
}

export const skyFor = (night: boolean): CSSProperties => ({ background: night ? SKY.night : SKY.day });

function Cloud({ x, y, scale, d }: { x: number; y: number; scale: number; d: number }) {
  return (
    <g className={styles.cloud} style={delay(d)}>
      <g transform={`translate(${x} ${y}) scale(${scale})`} fill="#fff" fillOpacity="0.9">
        <ellipse rx="46" ry="14" />
        <ellipse cx="-16" cy="-10" rx="22" ry="16" />
        <ellipse cx="14" cy="-14" rx="26" ry="20" />
      </g>
    </g>
  );
}

/** A scalloped, striped awning hanging from `y`. */
function Awning({ x, y, width, stripes, color }: { x: number; y: number; width: number; stripes: number; color: string }) {
  const w = width / stripes;
  return (
    <g className={styles.awning}>
      {Array.from({ length: stripes }, (_, n) => {
        const sx = x + n * w;
        return (
          <path
            key={n}
            d={`M${sx} ${y} H${sx + w} V${y + 24} Q${sx + w / 2} ${y + 36} ${sx} ${y + 24} Z`}
            fill={n % 2 ? "#fff" : color}
          />
        );
      })}
      <rect x={x - 4} y={y - 6} width={width + 8} height="8" rx="3" fill={color} />
    </g>
  );
}

/** A dress on a hanger, swaying from the rail at (x, y). */
function Dress({ x, y, color, d }: { x: number; y: number; color: string; d: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={styles.sway} style={delay(d)}>
        <path d="M0 0 V8 M-11 16 L0 8 L11 16" stroke="#5b6078" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M-9 16 H9 L12 34 L22 78 H-22 L-12 34 Z" fill={color} />
        <path d="M-12 34 H12" stroke="#fff" strokeOpacity="0.6" strokeWidth="3" />
      </g>
    </g>
  );
}

function Lamp({ x, night }: { x: number; night: boolean }) {
  return (
    <g>
      <path d={`M${x} ${GROUND} V${GROUND - 170} q0 -16 16 -16`} stroke="#2c3350" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d={`M${x + 8} ${GROUND - 186} h22 l-5 14 h-12 Z`} fill="#2c3350" />
      {night && <circle cx={x + 19} cy={GROUND - 166} r="34" fill="#ffe08a" className={styles.glow} />}
      <circle cx={x + 19} cy={GROUND - 170} r="6" fill={night ? "#fff3c4" : "#e9eef7"} />
    </g>
  );
}

function Tree({ x, scale, d }: { x: number; scale: number; d: number }) {
  return (
    <g transform={`translate(${x} ${GROUND}) scale(${scale})`}>
      <rect x="-5" y="-70" width="10" height="70" rx="3" fill="#6b4a36" />
      <g className={styles.tree} style={delay(d)}>
        <circle cx="0" cy="-104" r="44" fill="#3f9b63" />
        <circle cx="-30" cy="-84" r="28" fill="#368a57" />
        <circle cx="30" cy="-86" r="30" fill="#48a86d" />
      </g>
    </g>
  );
}

/**
 * Sign-in illustration: the street a shop trades on. Clouds drift, awnings
 * and bunting move in the breeze, dresses sway in the boutique window, the
 * OPEN sign swings, card payments ping from the door, a delivery van does
 * its rounds and steam rises from the café. After 18:00 the sky turns to
 * night and the windows and street lamps light up. `band` crops it to the
 * strip shown above the form on a phone. Every movement stops for people
 * who ask for reduced motion (see the stylesheet).
 */
export function LoginScene({
  variant = "panel",
  night = false,
  className,
}: {
  variant?: "panel" | "band";
  night?: boolean;
  className?: string;
}) {
  const glass = night ? "#ffe7a3" : "#d6edff";
  const dim = night ? styles.dim : undefined;
  return (
    <svg
      viewBox={variant === "band" ? "0 250 840 370" : "0 0 840 620"}
      preserveAspectRatio={variant === "band" ? "xMidYMax slice" : "xMidYMax meet"}
      overflow="visible"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      {/* sky */}
      {night ? (
        <>
          {STARS.map(([x, y, r], n) => (
            <circle key={n} cx={x} cy={y} r={r} fill="#fff" className={styles.star} style={delay(-((n * 0.37) % 4))} />
          ))}
          <circle cx="650" cy="110" r="36" fill="#f4f1de" />
          <circle cx="664" cy="100" r="30" fill="#1a1f4d" />
        </>
      ) : (
        <>
          <circle cx="650" cy="110" r="84" fill="#fff6c9" className={styles.glow} />
          <circle cx="650" cy="110" r="38" fill="#ffd23f" />
          <g className={styles.birds}>
            {[[0, 0], [26, 14], [-20, 20]].map(([x, y], n) => (
              <path key={n} d={`M${x - 9} ${y} q5 -7 9 0 q4 -7 9 0`} stroke="#22305c" strokeWidth="2.4" strokeLinecap="round" className={styles.flap} style={delay(n * -0.2)} />
            ))}
          </g>
        </>
      )}
      <Cloud x={120} y={90} scale={1.1} d={0} />
      <Cloud x={420} y={170} scale={0.75} d={-30} />
      <Cloud x={-60} y={-120} scale={1} d={-52} />
      <Cloud x={300} y={-280} scale={0.85} d={-14} />

      {/* the town behind the street */}
      <g fill={night ? "#1b2050" : "#7fb2e6"} fillOpacity="0.7">
        <rect x="-420" y="250" width="150" height="300" />
        <rect x="-250" y="190" width="120" height="360" />
        <rect x="-40" y="230" width="120" height="320" />
        <rect x="170" y="150" width="90" height="400" />
        <rect x="560" y="200" width="110" height="350" />
        <rect x="760" y="170" width="120" height="380" />
        <rect x="900" y="240" width="170" height="310" />
        <rect x="1090" y="200" width="140" height="350" />
      </g>

      {/* the street: shop bodies, awnings, pavement and road */}
      <g className={dim}>
        <rect x="-330" y="350" width="360" height="190" fill="#d9c2f0" />
        <rect x="-330" y="342" width="360" height="12" fill="#bfa3de" />
        <rect x="810" y="336" width="420" height="204" fill="#f6c1c7" />
        <rect x="810" y="328" width="420" height="12" fill="#e59ca6" />

        {/* market, left */}
        <rect x="40" y="300" width="210" height="240" fill="#ffcf8a" />
        <rect x="32" y="292" width="226" height="12" rx="3" fill="#e8ab57" />
        <rect x="60" y="366" width="170" height="30" rx="5" fill="#2f7d4f" />
        <rect x="150" y="424" width="80" height="116" fill="#8a5a3c" />

        {/* boutique, centre */}
        <rect x="270" y="230" width="300" height="310" fill="#fff5ec" />
        <rect x="262" y="220" width="316" height="14" rx="3" fill="#e6cdb8" />
        <rect x="290" y="324" width="260" height="38" rx="6" fill="var(--color-brand)" />
        <rect x="474" y="404" width="72" height="136" rx="4" fill="#27325e" />

        {/* café, right */}
        <rect x="590" y="320" width="210" height="220" fill="#b9e3d8" />
        <rect x="582" y="312" width="226" height="12" rx="3" fill="#8cc9b9" />
        <rect x="640" y="286" width="26" height="30" fill="#8cc9b9" />
        <rect x="610" y="366" width="170" height="30" rx="5" fill="#b5483f" />
        <rect x="610" y="424" width="62" height="116" fill="#7a4a34" />

        <Awning x={52} y={402} width={186} stripes={6} color="#2f7d4f" />
        <Awning x={280} y={370} width={280} stripes={10} color="var(--color-brand)" />
        <Awning x={602} y={402} width={186} stripes={6} color="#b5483f" />

        <rect x="-700" y={GROUND} width="2300" height="18" fill="#e7e2da" />
        <rect x="-700" y={GROUND + 18} width="2300" height="400" fill="#3a4157" />
        <path d={`M-700 ${GROUND + 62} H1600`} stroke="#fff" strokeOpacity="0.55" strokeWidth="4" strokeDasharray="34 30" />
      </g>

      {/* glass, signs and everything that glows at night */}
      <g>
        {[-300, -220, -140, -60].map((x) => (
          <rect key={x} x={x} y="380" width="44" height="60" rx="3" fill={glass} className={night ? styles.window : undefined} style={delay(x * 0.01)} />
        ))}
        {[840, 920, 1000, 1080].map((x) => (
          <rect key={x} x={x} y="366" width="44" height="60" rx="3" fill={glass} className={night ? styles.window : undefined} style={delay(x * 0.004)} />
        ))}

        {/* market */}
        <rect x="64" y="318" width="50" height="38" rx="3" fill={glass} />
        <rect x="176" y="318" width="50" height="38" rx="3" fill={glass} />
        <text x="145" y="387" textAnchor="middle" fill="#fff" className={styles.sign}>MARKET</text>
        <rect x="60" y="440" width="76" height="76" rx="3" fill={glass} />
        <g>
          <rect x="64" y="492" width="68" height="24" fill="#b98253" />
          {[72, 86, 100, 114, 79, 93, 107].map((x, n) => (
            <circle key={n} cx={x + 4} cy={n < 4 ? 490 : 480} r="7" fill={["#f25c54", "#f7b32b", "#7bc950", "#f25c54", "#f7b32b", "#7bc950", "#f25c54"][n]} />
          ))}
        </g>
        <rect x="160" y="436" width="60" height="46" rx="3" fill={glass} />

        {/* boutique */}
        {[300, 395, 490].map((x) => (
          <rect key={x} x={x} y="250" width="50" height="56" rx="25" fill={glass} />
        ))}
        <text x="420" y="351" textAnchor="middle" fill="#fff" className={styles.signBig}>BOUTIQUE</text>
        {[[282, 300], [558, 300], [420, 204]].map(([x, y], n) => (
          <g key={n} transform={`translate(${x} ${y})`}>
            <path d="M0 -9 C1.4 -2.2 2.2 -1.4 9 0 C2.2 1.4 1.4 2.2 0 9 C-1.4 2.2 -2.2 1.4 -9 0 C-2.2 -1.4 -1.4 -2.2 0 -9Z" fill="#fff" className={styles.twinkle} style={delay(n * -1.1)} />
          </g>
        ))}
        <rect x="292" y="410" width="164" height="112" rx="4" fill={glass} />
        <path d="M300 420 H448" stroke="#5b6078" strokeWidth="3" strokeLinecap="round" />
        <Dress x={326} y={420} color="#e4572e" d={0} />
        <Dress x={374} y={420} color="var(--color-brand)" d={-1.3} />
        <Dress x={422} y={420} color="#f3a712" d={-2.4} />
        <rect x="484" y="414" width="52" height="70" rx="3" fill={glass} />
        <g transform="translate(510 428)">
          <g className={styles.swing}>
            <path d="M-12 0 L0 -10 L12 0" stroke="#5b6078" strokeWidth="1.6" />
            <rect x="-22" y="0" width="44" height="20" rx="4" fill="#fff" />
            <text x="0" y="14.5" textAnchor="middle" fill="#1f9d55" className={styles.open}>OPEN</text>
          </g>
        </g>
        <circle cx="538" cy="494" r="3.5" fill="#f3c969" />
        {/* a card payment going through */}
        {[12, 22, 32].map((r, n) => (
          <path key={r} d={`M${510 - r * 0.7} ${400 - r * 0.7} A${r} ${r} 0 0 1 ${510 + r * 0.7} ${400 - r * 0.7}`} stroke="#1f9d55" strokeWidth="3" strokeLinecap="round" className={styles.signal} style={delay(n * 0.35)} />
        ))}

        {/* café */}
        <rect x="614" y="334" width="50" height="24" rx="3" fill={glass} />
        <rect x="726" y="334" width="50" height="24" rx="3" fill={glass} />
        <text x="695" y="387" textAnchor="middle" fill="#fff" className={styles.sign}>CAFE</text>
        <rect x="690" y="436" width="92" height="76" rx="3" fill={glass} />
        <path d="M716 486 h34 v10 a12 12 0 0 1 -12 12 h-10 a12 12 0 0 1 -12 -12 Z M750 490 h6 a6 6 0 0 1 0 12 h-6" fill="#fff" stroke="#7a4a34" strokeWidth="2.4" />
        <rect x="618" y="434" width="46" height="52" rx="3" fill={glass} />
        {[0, -1.6, -3.2].map((d) => (
          <circle key={d} cx="653" cy="280" r="10" fill="#fff" className={styles.steam} style={delay(d)} />
        ))}

        {/* bunting across the street */}
        <path d="M250 296 Q420 322 590 316" stroke={night ? "#ffe7a3" : "#27325e"} strokeOpacity="0.6" strokeWidth="1.6" />
        {Array.from({ length: 13 }, (_, n) => {
          const t = (n + 0.5) / 13;
          const x = (1 - t) * (1 - t) * 250 + 2 * (1 - t) * t * 420 + t * t * 590;
          const y = (1 - t) * (1 - t) * 296 + 2 * (1 - t) * t * 322 + t * t * 316;
          const color = ["#e4572e", "#f3a712", "#3fa7d6", "#59cd90"][n % 4];
          return (
            <g key={n} transform={`translate(${x} ${y})`}>
              {night ? (
                <circle r="5" cy="4" fill={color} className={styles.bulb} style={delay(n * -0.45)} />
              ) : (
                <path d="M-7 0 H7 L0 13 Z" fill={color} className={styles.flag} style={delay(n * -0.3)} />
              )}
            </g>
          );
        })}

        <Lamp x={140} night={night} />
        <Lamp x={706} night={night} />
      </g>

      {/* balloons at the boutique door */}
      {[[562, "#e4572e", 0], [578, "#f3a712", -1.4], [548, "#3fa7d6", -2.6]].map(([x, color, d], n) => (
        <g key={n} transform={`translate(${x} ${GROUND})`}>
          <g className={styles.balloon} style={delay(d as number)}>
            <path d={`M0 0 Q${n % 2 ? 6 : -6} -40 0 -${86 + n * 14}`} stroke="#5b6078" strokeWidth="1.2" />
            <ellipse cx="0" cy={-(102 + n * 14)} rx="13" ry="16" fill={color as string} />
          </g>
        </g>
      ))}

      <g className={dim}>
        <Tree x={10} scale={1} d={0} />
        <Tree x={836} scale={0.9} d={-2} />
      </g>

      {/* the delivery van on its rounds */}
      <g className={styles.van}>
        <g transform={`translate(0 ${GROUND + 62})`}>
          {night && <path d="M150 -24 L250 -40 V0 L150 -14 Z" fill="#ffe7a3" fillOpacity="0.35" />}
          <rect x="0" y="-62" width="96" height="54" rx="7" fill="#fff" />
          <path d="M96 -46 h28 l22 20 v18 h-50 Z" fill="var(--color-brand)" />
          <path d="M104 -40 h17 l14 13 h-31 Z" fill={glass} />
          <path d="M48 -30 c-6 -9 -18 -2 -11 7 l11 10 l11 -10 c7 -9 -5 -16 -11 -7Z" fill="var(--color-brand)" />
          <rect x="142" y="-22" width="6" height="7" rx="2" fill="#ffe08a" />
          {[26, 116].map((x) => (
            <g key={x} transform={`translate(${x} -6)`}>
              <circle r="12" fill="#1c2033" />
              <g className={styles.wheel}>
                <path d="M-7 0 H7 M0 -7 V7" stroke="#aab2cf" strokeWidth="2.4" strokeLinecap="round" />
              </g>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
