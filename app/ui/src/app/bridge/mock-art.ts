// Animated SVG "GIFs" drawn from numbers, so the mock bridge shows moving pictures in any browser
// without shipping or fetching a single image.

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
@keyframes bounce{0%,100%{transform:translateY(14px)}50%{transform:translateY(-26px)}}
@keyframes wobble{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(12deg)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pulse{0%,100%{transform:scale(.86)}50%{transform:scale(1.12)}}
@keyframes slide{0%{transform:translateX(-70px)}100%{transform:translateX(70px)}}
@keyframes drift{0%{transform:translateY(0)}100%{transform:translateY(-60px)}}
`;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function mouth(m: Mouth): string {
  switch (m) {
    case 'o':
      return '<ellipse cx="160" cy="148" rx="11" ry="14" fill="#1e1a17"/>';
    case 'flat':
      return '<rect x="144" y="146" width="32" height="6" rx="3" fill="#1e1a17"/>';
    case 'grin':
      return '<path d="M134 136 Q160 172 186 136 Z" fill="#1e1a17"/><path d="M142 138 Q160 150 178 138 Z" fill="#fff"/>';
    default:
      return '<path d="M138 140 Q160 162 182 140" stroke="#1e1a17" stroke-width="6" fill="none" stroke-linecap="round"/>';
  }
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
  const bubbles = [40, 110, 220, 280]
    .map(
      (x, i) =>
        `<circle cx="${x}" cy="${230 + i * 14}" r="${6 + i * 3}" fill="hsla(${a.hue + 40},45%,82%,.28)"${still ? '' : ` style="animation:drift ${(3 + i) / (r.speed ?? 1)}s linear infinite ${dir}"`}/>`,
    )
    .join('');
  const motion = still ? '' : `animation:${a.move} ${dur}s ${timing} infinite ${dir}`;
  const body = `
<g style="transform-origin:160px 120px;${motion}">
  <circle cx="160" cy="120" r="66" fill="hsl(${(a.hue + 150) % 360},52%,64%)"/>
  <circle cx="160" cy="120" r="66" fill="none" stroke="hsla(${a.hue},30%,14%,.45)" stroke-width="4"/>
  <circle cx="136" cy="104" r="9" fill="#fff"/><circle cx="184" cy="104" r="9" fill="#fff"/>
  <circle cx="138" cy="106" r="4.5" fill="#1e1a17"/><circle cx="186" cy="106" r="4.5" fill="#1e1a17"/>
  ${mouth(a.mouth)}
</g>`;
  const sx = r.flipH ? -1 : 1;
  const sy = r.flipV ? -1 : 1;
  const look = `transform-origin:160px 120px;transform:rotate(${r.rotate ?? 0}deg) scale(${sx},${sy});filter:brightness(${r.brightness ?? 1}) contrast(${r.contrast ?? 1}) saturate(${r.saturation ?? 1})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" width="${r.w}" height="${r.h}">
${still ? '' : `<style>${KEYFRAMES}</style>`}
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${a.hue},42%,34%)"/><stop offset="1" stop-color="hsl(${(a.hue + 60) % 360},38%,18%)"/></linearGradient></defs>
<g style="${look}"><rect width="320" height="240" fill="url(#g)"/>${bubbles}${body}</g>
${caption(r.top, 38)}${caption(r.bottom, 224)}
</svg>`;
}

export function svgUri(a: Art, r: Render): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgSource(a, r));
}
