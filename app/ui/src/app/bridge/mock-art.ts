// Animated SVG "GIFs" drawn from numbers, so the mock bridge shows moving pictures in any browser
// without shipping or fetching a single image. They are film-poster scenes, not clip art.

export type Move = 'bounce' | 'wobble' | 'spin' | 'pulse' | 'slide';
export type Mouth = 'smile' | 'o' | 'flat' | 'grin';

export interface Art {
  hue: number;
  move: Move;
  mouth: Mouth;
}

export interface Render {
  w: number;
  h: number;
  top?: string;
  bottom?: string;
  /** 2 is twice as fast. */
  speed?: number;
  reverse?: boolean;
  boomerang?: boolean;
  /** Clockwise degrees: 0, 90, 180 or 270. */
  rotate?: number;
  flipH?: boolean;
  flipV?: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  /** A still picture rather than an animated GIF. */
  still?: boolean;
}

const PERIOD: Record<Move, number> = { bounce: 1.1, wobble: 1.4, spin: 2.4, pulse: 1.2, slide: 1.8 };

const KEYFRAMES = `
@keyframes bounce{0%,100%{transform:translateY(10px)}50%{transform:translateY(-18px)}}
@keyframes wobble{0%,100%{transform:rotate(-9deg)}50%{transform:rotate(9deg)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pulse{0%,100%{transform:scale(.9)}50%{transform:scale(1.08)}}
@keyframes slide{0%{transform:translateX(-46px)}100%{transform:translateX(46px)}}
@keyframes drift{0%{transform:translateY(0);opacity:.28}100%{transform:translateY(-42px);opacity:0}}
`;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function caption(text: string | undefined, y: number): string {
  if (!text) return '';
  const t = esc(text.toUpperCase());
  return `<text x="160" y="${y}" text-anchor="middle" font-family="Impact,Arial Black,sans-serif" font-size="30" fill="#fff" stroke="#000" stroke-width="6" paint-order="stroke" stroke-linejoin="round">${t}</text>`;
}

/** The SVG source for one GIF at a size, with the edit settings applied as animation settings. */
export function svgSource(a: Art, r: Render): string {
  const still = !!r.still;
  const dur = PERIOD[a.move] / Math.max(r.speed ?? 1, 0.05);
  const dir = r.boomerang ? 'alternate' : r.reverse ? 'reverse' : 'normal';
  const timing = a.move === 'spin' || a.move === 'slide' ? 'linear' : 'ease-in-out';
  const motion = still ? '' : `animation:${a.move} ${dur}s ${timing} infinite ${dir}`;
  const h = a.hue;
  const h2 = (h + 44) % 360;
  const accent = (h + 156) % 360;
  const sparks = [46, 92, 228, 272]
    .map((x, i) => {
      const y = 66 + i * 38;
      return `<circle cx="${x}" cy="${y}" r="${2 + (i % 2) * 1.5}" fill="hsl(${accent},58%,78%)" opacity=".45"${still ? '' : ` style="animation:drift ${2.6 + i * 0.4}s linear infinite ${dir}"`}/>`;
    })
    .join('');
  const motif: Record<Mouth, string> = {
    o: `<ellipse cx="160" cy="116" rx="84" ry="34" transform="rotate(-16 160 116)" fill="none" stroke="hsl(${accent},55%,72%)" stroke-opacity=".38" stroke-width="1.4"/><circle cx="238" cy="91" r="4" fill="hsl(${accent},60%,76%)" opacity=".8"/>`,
    flat: `<path d="M38 168h244M72 177h176" stroke="hsl(${accent},48%,80%)" stroke-opacity=".2" stroke-width="1.2"/><rect x="62" y="150" width="8" height="8" transform="rotate(-12 66 154)" fill="hsl(${accent},50%,76%)" opacity=".45"/>`,
    grin: `<g fill="hsl(${accent},58%,78%)" opacity=".55"><circle cx="64" cy="72" r="3"/><circle cx="252" cy="58" r="2.2"/><rect x="238" y="158" width="11" height="11" transform="rotate(18 243 163)"/><rect x="58" y="140" width="7" height="7" transform="rotate(-12 61 143)"/></g>`,
    smile: `<path d="M78 64q18-16 36 0" fill="none" stroke="hsl(${accent},55%,76%)" stroke-opacity=".42" stroke-width="2" stroke-linecap="round"/><circle cx="250" cy="72" r="3.2" fill="hsl(${accent},60%,78%)" opacity=".7"/><path d="M232 154l12-7" stroke="hsl(${accent},50%,78%)" stroke-opacity=".4" stroke-width="2" stroke-linecap="round"/>`,
  };
  const sx = r.flipH ? -1 : 1;
  const sy = r.flipV ? -1 : 1;
  const look = `transform-origin:160px 120px;transform:rotate(${r.rotate ?? 0}deg) scale(${sx},${sy});filter:brightness(${r.brightness ?? 1}) contrast(${r.contrast ?? 1}) saturate(${r.saturation ?? 1})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" width="${r.w}" height="${r.h}">
${still ? '' : `<style>${KEYFRAMES}</style>`}
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},34%,24%)"/><stop offset=".55" stop-color="hsl(${h2},30%,13%)"/><stop offset="1" stop-color="hsl(${h2},26%,8%)"/></linearGradient>
  <radialGradient id="glow" cx="50%" cy="46%" r="55%"><stop offset="0" stop-color="hsl(${accent},60%,60%)" stop-opacity=".32"/><stop offset="1" stop-color="hsl(${accent},60%,40%)" stop-opacity="0"/></radialGradient>
  <radialGradient id="orb" cx="35%" cy="28%" r="78%"><stop offset="0" stop-color="hsl(${accent},62%,86%)"/><stop offset=".45" stop-color="hsl(${accent},56%,64%)"/><stop offset="1" stop-color="hsl(${(accent + 18) % 360},48%,34%)"/></radialGradient>
  <radialGradient id="vig" cx="50%" cy="46%" r="72%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".56"/></radialGradient>
  <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
</defs>
<g style="${look}">
  <rect width="320" height="240" fill="url(#bg)"/>
  <path d="M0 178Q80 164 160 176T320 170V240H0Z" fill="hsl(${h2},28%,7%)" opacity=".82"/>
  ${motif[a.mouth]}
  <ellipse cx="160" cy="184" rx="54" ry="8" fill="#000" opacity=".34"/>
  <g style="transform-origin:160px 120px;${motion}">
    <circle cx="160" cy="112" r="78" fill="url(#glow)"/>
    <circle cx="160" cy="112" r="56" fill="url(#orb)"/>
    <path d="M108 101A56 56 0 0 1 197 77" fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="2" stroke-linecap="round"/>
    <circle cx="160" cy="112" r="56" fill="none" stroke="hsl(${h2},30%,10%)" stroke-opacity=".35" stroke-width="1.5"/>
    ${sparks}
  </g>
  <rect width="320" height="240" filter="url(#grain)" opacity=".13"/>
  <rect width="320" height="240" fill="url(#vig)"/>
</g>
${caption(r.top, 38)}${caption(r.bottom, 224)}
</svg>`;
}

export function svgUri(a: Art, r: Render): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgSource(a, r));
}
