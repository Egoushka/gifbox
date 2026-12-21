// Shapes mirror gifbox-core's JSON (see crates/gifbox-cli/src/main.rs for each view).

export type MediaKind = 'gif' | 'image';

export interface Gif {
  id: string;
  source: string;
  title: string;
  url: string;
  preview: string;
  width: number;
  height: number;
  tags: string[];
  /** Local cached file once fetched. */
  path: string | null;
  /** The gif this one was made from (edit, meme). */
  parent: string | null;
  /** Animated GIF or still picture. */
  kind?: MediaKind;
}

export interface Collection {
  id: string;
  name: string;
  created_at: number;
  count: number;
}

export interface LibraryItem extends Gif {
  favorite: boolean;
  collections: string[];
  added_at: number;
}

export interface Hit extends Gif {
  score: number;
}

export interface Skipped {
  provider: string;
  reason: string;
}

export interface SearchOut {
  hits: Hit[];
  skipped: Skipped[];
}

export interface Variant {
  id: string;
  ts: number;
  parent_query: string;
  text: string;
  how: string;
}

export interface GifEvent {
  id: number;
  ts: number;
  kind: string;
  gif: string | null;
  query: string | null;
  via: string | null;
  reason: string;
  detail: unknown;
}

export interface LabRow {
  variant: string;
  text: string;
  how: string;
  parent_query: string;
  searched: number;
  picked: number;
}

export interface LedgerRow {
  ts: number;
  resource: string;
  provider: string;
  units: number;
  cost: number;
  note: string;
}

export interface Profile {
  likes: [string, number][];
  dislikes: [string, number][];
  half_life_hours: number | null;
  weights: Record<string, number>;
  events_seen: number;
}

export type Level = 'ok' | 'warn' | 'error';

export interface Check {
  level: Level;
  what: string;
  msg: string;
}

export interface Template {
  id: string;
  name?: string | null;
  query?: string | null;
  base?: string | null;
  top?: string | null;
  bottom?: string | null;
}

/** An edit step, as gifbox_core::edit::Op. */
export type Op =
  | { op: 'caption'; top?: string | null; bottom?: string | null }
  | { op: 'speed'; factor: number }
  | { op: 'reverse' }
  | { op: 'boomerang' }
  | { op: 'width'; px: number }
  | { op: 'loop'; times?: number | null }
  | { op: 'rotate'; degrees: number }
  | { op: 'flip'; horizontal?: boolean; vertical?: boolean }
  | { op: 'adjust'; brightness?: number; contrast?: number; saturation?: number }
  | { op: 'trim'; start?: number; end?: number };

/** The result of using a GIF: where it is, and whether it reached the clipboard. */
export interface Made {
  gif: Gif;
  path: string;
  copied: boolean;
  /** Why it was not copied (for example no clipboard tool); the file still exists. */
  note: string | null;
}

export interface PreviewOut {
  /** Something an <img> can load. */
  src: string;
  width: number;
  height: number;
}

export interface DefFolder {
  name: string;
  path: string;
}

export interface DefEntry {
  id: string;
  name?: string | null;
  free: boolean;
  enabled: boolean;
  cost_per_call?: number;
}

export interface Defs {
  config: string;
  data: string;
  folders: DefFolder[];
  providers: DefEntry[];
  ais: DefEntry[];
  generators: DefEntry[];
  templates: Template[];
  /** Editable env names and whether a value is stored. Values are never sent to the UI. */
  env: Record<string, boolean>;
}

export interface EnvEntry {
  name: string;
  value: string;
}

export interface SearchParams {
  /** Idea variant id this search runs; picks from it credit the variant in the lab. */
  via?: string;
  reason?: string;
}
