import { memo, useMemo } from 'react';

/**
 * Original event artwork, drawn from the event's category and code. The backend has no image
 * field, so nothing is fetched: the same category and code always draw the same picture, and
 * different codes in one category vary in palette and geometry. No text is drawn, so artwork
 * never duplicates or competes with the event's real details.
 */

export type ArtworkKind = 'concert' | 'sports' | 'theatre' | 'conference' | 'comedy' | 'other';

const SYNONYMS: Record<Exclude<ArtworkKind, 'other'>, string[]> = {
  concert: ['concert', 'music', 'gig', 'live music', 'dj'],
  sports: ['sport', 'sports', 'match', 'cricket', 'football', 'kabaddi', 'marathon', 'tournament'],
  theatre: ['theatre', 'theater', 'play', 'drama', 'musical'],
  conference: ['conference', 'summit', 'talk', 'meetup', 'workshop', 'seminar'],
  comedy: ['comedy', 'stand-up', 'standup', 'stand up', 'improv', 'open mic'],
};

/** Categories are free text, so match case-insensitively, with common synonyms and plurals. */
export function artworkKind(category: string): ArtworkKind {
  const text = category.trim().toLowerCase();
  const singular = text.endsWith('s') && text !== 'sports' ? text.slice(0, -1) : text;
  for (const [kind, words] of Object.entries(SYNONYMS) as [ArtworkKind, string[]][]) {
    if (words.includes(text) || words.includes(singular)) return kind;
  }
  return 'other';
}

/** FNV-1a: a small, stable string hash. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (const char of text) {
    value ^= char.codePointAt(0)!;
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** mulberry32: a seeded pseudo-random sequence, so the drawing is the same on every render. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Palette = Record<string, string>;

const PALETTES: Record<ArtworkKind, Palette[]> = {
  concert: [
    { bg: '#231B5C', a: '#E8467C', b: '#F6A609', c: '#8F7CF7' },
    { bg: '#3A1050', a: '#FF6F91', b: '#FFC24B', c: '#5EC2F2' },
    { bg: '#0F2A5C', a: '#F25C9A', b: '#F6A609', c: '#7BE0D6' },
  ],
  sports: [
    { bg: '#0F6B4A', line: '#E9F5EE', a: '#F6A609', b: '#0B5038' },
    { bg: '#1B4D8F', line: '#EAF1FB', a: '#FF7A45', b: '#143D73' },
    { bg: '#B4471C', line: '#FFF1E6', a: '#1D1A3F', b: '#963A16' },
  ],
  theatre: [
    { bg: '#2A0D1C', curtain: '#9E1F45', fold: '#7A1736', light: '#F7D08A' },
    { bg: '#170F2E', curtain: '#6B2D8C', fold: '#52216D', light: '#FFE3A3' },
    { bg: '#220909', curtain: '#B23A2E', fold: '#8A2B22', light: '#F9C97C' },
  ],
  conference: [
    { bg: '#E8EEF9', a: '#1E4FA0', b: '#8FB1E8', c: '#F6A609' },
    { bg: '#1E3A6E', a: '#DCE7F8', b: '#5E86C9', c: '#F6A609' },
    { bg: '#EDEAF7', a: '#3B2F8F', b: '#A99BE6', c: '#E8467C' },
  ],
  comedy: [
    { bg: '#FF8A2A', a: '#1D1A3F', b: '#FFD1E3', c: '#FFF3C4' },
    { bg: '#FFCF3A', a: '#1D1A3F', b: '#FF6F91', c: '#FFFFFF' },
    { bg: '#FF6F91', a: '#1D1A3F', b: '#FFE07A', c: '#FFFFFF' },
  ],
  other: [
    { bg: '#1D1A3F', a: '#B9B4E3', b: '#F6A609' },
    { bg: '#2F2A5A', a: '#D3CFF0', b: '#E8467C' },
    { bg: '#E4E2EF', a: '#1D1A3F', b: '#F6A609' },
  ],
};

/** The same palette in greys, for events that can't be booked and bookings that are over. */
function greyed(palette: Palette): Palette {
  return Object.fromEntries(
    Object.entries(palette).map(([key, hex]) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
      const level = Math.round(70 + (0.2126 * r + 0.7152 * g + 0.0722 * b) * 0.62).toString(16).padStart(2, '0');
      return [key, `#${level}${level}${level}`];
    }),
  );
}

const W = 400;
const H = 240;
const n = (value: number) => Math.round(value * 10) / 10;

/**
 * One SVG element. Attributes are only numbers and colour strings, so the drawing never
 * contains event text; undefined attributes are left out. A group holds its children.
 */
interface Shape {
  type: 'rect' | 'circle' | 'ellipse' | 'path' | 'polygon' | 'line' | 'g';
  children?: Shape[];
  [attribute: string]: string | number | undefined | Shape[];
}

type Draw = (random: () => number, p: Palette) => Shape[];

const DRAW: Record<ArtworkKind, Draw> = {
  /** Sound waves and stage lighting. */
  concert(random, p) {
    const shapes: Shape[] = [];
    const beams = 2 + Math.floor(random() * 2);
    for (let i = 0; i < beams; i++) {
      const x = 40 + random() * 320;
      const spread = 50 + random() * 70;
      const lean = (random() - 0.5) * 180;
      shapes.push({ type: 'polygon', points: `${n(x - 4)},0 ${n(x + 4)},0 ${n(x + lean + spread)},${H} ${n(x + lean - spread)},${H}`, fill: p.c, opacity: 0.22 });
    }
    shapes.push({ type: 'rect', y: 196, width: W, height: 44, fill: '#000', opacity: 0.25 });
    const count = 26 + Math.floor(random() * 14);
    const gap = W / count;
    const width = gap * 0.56;
    const f = 0.22 + random() * 0.45;
    const f2 = 0.07 + random() * 0.18;
    const phase = random() * 6.28;
    const every = 3 + Math.floor(random() * 4);
    for (let i = 0; i < count; i++) {
      const height = 16 + 124 * Math.abs(Math.sin(i * f + phase)) * (0.5 + 0.5 * Math.abs(Math.sin(i * f2 + phase / 2)));
      const x = i * gap + (gap - width) / 2;
      const fill = i % every === 0 ? p.b : p.a;
      shapes.push({ type: 'rect', x: n(x), y: n(196 - height), width: n(width), height: n(height), rx: n(width / 2), fill });
      shapes.push({ type: 'rect', x: n(x), y: 200, width: n(width), height: n(height * 0.22), rx: n(width / 2), fill, opacity: 0.28 });
    }
    return shapes;
  },

  /** Court lines and motion. */
  sports(random, p) {
    const rotate = n((random() - 0.5) * 26);
    const scale = n(1.05 + random() * 0.4);
    const shapes: Shape[] = [
      {
        type: 'g',
        transform: `rotate(${rotate} 200 120) translate(200 120) scale(${scale}) translate(-200 -120)`,
        fill: 'none',
        stroke: p.line,
        strokeWidth: 3,
        opacity: 0.75,
        children: [
          { type: 'rect', x: 30, y: 34, width: 340, height: 172 },
          { type: 'line', x1: 200, y1: 34, x2: 200, y2: 206 },
          { type: 'circle', cx: 200, cy: 120, r: 34 },
          { type: 'rect', x: 30, y: 78, width: 54, height: 84 },
          { type: 'rect', x: 316, y: 78, width: 54, height: 84 },
        ],
      },
    ];
    const angle = 0.3 + random() * 0.35;
    const y0 = 120 + random() * 80;
    for (let i = 0; i < 3; i++) {
      const y = y0 + i * 26;
      shapes.push({ type: 'line', x1: -40, y1: n(y), x2: 440, y2: n(y - Math.tan(angle) * 480), stroke: p.b, strokeWidth: 12 - i * 3, strokeLinecap: 'round' });
    }
    const bx = 90 + random() * 220;
    const by = 60 + random() * 110;
    const br = 14 + random() * 7;
    shapes.push({ type: 'circle', cx: n(bx - br * 3.2), cy: n(by + br * 1.6), r: n(br * 0.55), fill: p.a, opacity: 0.35 });
    shapes.push({ type: 'circle', cx: n(bx - br * 1.7), cy: n(by + br * 0.85), r: n(br * 0.78), fill: p.a, opacity: 0.6 });
    shapes.push({ type: 'circle', cx: n(bx), cy: n(by), r: n(br), fill: p.a });
    return shapes;
  },

  /** Curtains, a spotlight and sometimes a silhouette. */
  theatre(random, p) {
    const cx = 140 + random() * 120;
    const rx = 64 + random() * 40;
    const shapes: Shape[] = [
      { type: 'polygon', points: `${n(cx - 10)},0 ${n(cx + 10)},0 ${n(cx + rx)},206 ${n(cx - rx)},206`, fill: p.light, opacity: 0.2 },
      { type: 'ellipse', cx: n(cx), cy: 206, rx: n(rx), ry: 13, fill: p.light, opacity: 0.9 },
    ];
    if (random() > 0.35) {
      shapes.push({ type: 'circle', cx: n(cx), cy: 146, r: 9, fill: p.bg });
      shapes.push({ type: 'polygon', points: `${n(cx - 15)},206 ${n(cx - 8)},160 ${n(cx + 8)},160 ${n(cx + 15)},206`, fill: p.bg });
    }
    const leftWidth = 86 + random() * 40;
    const rightWidth = 86 + random() * 40;
    const folds = 3 + Math.floor(random() * 3);
    const drape = (x0: number, width: number, dir: 1 | -1) => {
      const edge = x0 + dir * width;
      const tuck = x0 + dir * width * 0.55;
      shapes.push({ type: 'path', d: `M${x0},0 L${n(edge)},0 Q${n(tuck)},120 ${n(x0 + dir * width * 0.92)},${H} L${x0},${H} Z`, fill: p.curtain });
      for (let i = 1; i <= folds; i++) {
        const fx = x0 + (dir * (width * i)) / (folds + 1);
        shapes.push({ type: 'path', d: `M${n(fx)},0 Q${n(x0 + (dir * width * 0.5 * i) / folds)},120 ${n(fx + dir * 4)},${H}`, stroke: p.fold, strokeWidth: 5, fill: 'none' });
      }
    };
    drape(0, leftWidth, 1);
    drape(W, rightWidth, -1);
    const scallops = 7 + Math.floor(random() * 4);
    const scallopWidth = W / scallops;
    shapes.push({ type: 'rect', width: W, height: 24, fill: p.curtain });
    for (let i = 0; i < scallops; i++) {
      shapes.push({ type: 'circle', cx: n(i * scallopWidth + scallopWidth / 2), cy: 24, r: n(scallopWidth / 2), fill: p.curtain });
    }
    return shapes;
  },

  /** Architectural geometry: a colonnade on a blueprint grid. */
  conference(random, p) {
    const shapes: Shape[] = [];
    for (let x = 20; x < W; x += 20) shapes.push({ type: 'line', x1: x, y1: 0, x2: x, y2: H, stroke: p.a, strokeWidth: 1, opacity: 0.1 });
    for (let y = 20; y < H; y += 20) shapes.push({ type: 'line', x1: 0, y1: y, x2: W, y2: y, stroke: p.a, strokeWidth: 1, opacity: 0.1 });
    const sx = 80 + random() * 240;
    const sr = 38 + random() * 26;
    shapes.push({ type: 'circle', cx: n(sx), cy: n(70 + random() * 30), r: n(sr), fill: p.c });
    const arches = 4 + Math.floor(random() * 4);
    const margin = 24 + random() * 30;
    const span = W - margin * 2;
    const archWidth = span / arches;
    const top = 96 + random() * 34;
    const inner = archWidth * 0.62;
    shapes.push({ type: 'rect', x: n(margin - 8), y: n(top - 22), width: n(span + 16), height: 12, fill: p.a });
    if (random() > 0.4) shapes.push({ type: 'polygon', points: `${n(margin - 8)},${n(top - 22)} 200,${n(top - 58)} ${n(W - margin + 8)},${n(top - 22)}`, fill: p.a });
    for (let i = 0; i < arches; i++) {
      const x = margin + i * archWidth + (archWidth - inner) / 2;
      shapes.push({ type: 'rect', x: n(margin + i * archWidth), y: n(top - 10), width: n(archWidth), height: n(212 - top + 10), fill: p.b });
      shapes.push({ type: 'path', d: `M${n(x)},212 V${n(top + inner / 2)} A${n(inner / 2)},${n(inner / 2)} 0 0 1 ${n(x + inner)},${n(top + inner / 2)} V212 Z`, fill: p.bg });
    }
    shapes.push({ type: 'rect', x: n(margin - 16), y: 212, width: n(span + 32), height: 9, fill: p.a });
    shapes.push({ type: 'rect', x: n(margin - 30), y: 221, width: n(span + 60), height: 9, fill: p.a, opacity: 0.7 });
    return shapes;
  },

  /** Expressive, playful forms: a burst, a speech bubble and squiggles. */
  comedy(random, p) {
    const cx = 90 + random() * 220;
    const cy = 90 + random() * 60;
    const points = 11 + Math.floor(random() * 5);
    const outer = 74 + random() * 22;
    const inner = 46 + random() * 12;
    const burst: string[] = [];
    for (let i = 0; i < points * 2; i++) {
      const angle = (Math.PI * i) / points;
      const radius = i % 2 ? inner : outer;
      burst.push(`${n(cx + Math.cos(angle) * radius)},${n(cy + Math.sin(angle) * radius)}`);
    }
    const shapes: Shape[] = [{ type: 'polygon', points: burst.join(' '), fill: p.b }];
    const bx = cx - 58 + (random() - 0.5) * 30;
    const by = cy - 30;
    shapes.push({ type: 'rect', x: n(bx), y: n(by), width: 116, height: 62, rx: 31, fill: p.c });
    shapes.push({ type: 'polygon', points: `${n(bx + 26)},${n(by + 56)} ${n(bx + 18)},${n(by + 84)} ${n(bx + 48)},${n(by + 58)}`, fill: p.c });
    for (let i = 0; i < 3; i++) shapes.push({ type: 'circle', cx: n(bx + 34 + i * 24), cy: n(by + 31), r: 6, fill: p.a });
    const lines = 2 + Math.floor(random() * 2);
    for (let l = 0; l < lines; l++) {
      const sx = random() * 300;
      const sy = 30 + random() * 180;
      const step = 14 + random() * 8;
      const amp = 8 + random() * 8;
      let d = `M${n(sx)},${n(sy)}`;
      for (let i = 1; i <= 6; i++) d += ` L${n(sx + i * step)},${n(sy + (i % 2 ? -amp : amp))}`;
      shapes.push({ type: 'path', d, fill: 'none', stroke: p.a, strokeWidth: 6, strokeLinecap: 'round', strokeLinejoin: 'round' });
    }
    const dots = 6 + Math.floor(random() * 5);
    for (let i = 0; i < dots; i++) shapes.push({ type: 'circle', cx: n(random() * W), cy: n(random() * H), r: n(3 + random() * 5), fill: p.a });
    return shapes;
  },

  /** The neutral fallback: rows of the brand's window arches, one highlighted. */
  other(random, p) {
    const shapes: Shape[] = [];
    const cols = 6 + Math.floor(random() * 3);
    const archWidth = W / cols;
    const archHeight = archWidth * 1.35;
    const highlight = Math.floor(random() * cols * 3);
    for (let row = 0; row < 3; row++) {
      for (let c = -1; c < cols + 1; c++) {
        const x = c * archWidth + (row % 2 ? archWidth / 2 : 0) + archWidth * 0.15;
        const y = row * (archHeight + 12) + 6;
        const w = archWidth * 0.7;
        const lit = row * cols + c === highlight;
        shapes.push({ type: 'path', d: `M${n(x)},${n(y + archHeight)} V${n(y + w / 2)} A${n(w / 2)},${n(w / 2)} 0 0 1 ${n(x + w)},${n(y + w / 2)} V${n(y + archHeight)} Z`, fill: lit ? p.b : p.a, opacity: lit ? 1 : 0.28 });
      }
    }
    return shapes;
  },
};

export interface ArtworkOptions {
  /** Draw in greys: sold out, started, or cancelled. */
  muted?: boolean;
  /** Pick a palette instead of deriving it from the seed (My Bookings uses the brand's ink palette). */
  palette?: number;
}

/** The background colour and shapes for one artwork. Pure, so the same input always gives the same output. */
export function artworkShapes(category: string, seed: string, { muted = false, palette }: ArtworkOptions = {}) {
  const kind = artworkKind(category);
  const value = hash(seed.trim().toUpperCase());
  const palettes = PALETTES[kind];
  const chosen = palettes[palette ?? value % palettes.length]!;
  const colours = muted ? greyed(chosen) : chosen;
  return { kind, background: colours.bg!, shapes: DRAW[kind](sequence(value), colours) };
}

/** strokeWidth -> stroke-width, as SVG markup spells it. */
const attributeName = (key: string) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function markup(shape: Shape): string {
  const { type, children, ...attributes } = shape;
  const attrs = Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${attributeName(key)}="${value}"`)
    .join('');
  return children ? `<${type}${attrs}>${children.map(markup).join('')}</${type}>` : `<${type}${attrs}/>`;
}

/** The artwork as a standalone SVG document. */
export function artworkSvg(category: string, seed: string, options: ArtworkOptions = {}): string {
  const { background, shapes } = artworkShapes(category, seed, options);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"><rect width="${W}" height="${H}" fill="${background}"/>${shapes.map(markup).join('')}</svg>`;
}

/**
 * Decorative artwork, hidden from assistive technology. It is one <img> rather than dozens of
 * SVG elements, which keeps the page's DOM small; memoised because the events page re-renders
 * on every keystroke in the filter form, and the picture only depends on these props.
 */
export const EventArtwork = memo(function EventArtwork({
  category,
  seed,
  muted = false,
  palette,
  className = '',
}: { category: string; seed: string; className?: string } & ArtworkOptions) {
  const src = useMemo(
    () => `data:image/svg+xml,${encodeURIComponent(artworkSvg(category, seed, { muted, palette }))}`,
    [category, seed, muted, palette],
  );
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={W}
      height={H}
      decoding="async"
      draggable={false}
      className={`block size-full object-cover ${className}`}
    />
  );
});
