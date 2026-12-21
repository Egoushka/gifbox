import { InjectionToken } from '@angular/core';
import {
  Check, Collection, Defs, EnvEntry, Gif, GifEvent, LabRow, LedgerRow, LibraryItem, Made, Op, PreviewOut, Profile,
  SearchOut, SearchParams, Template, Variant,
} from './types';

/** Everything the UI may ask of gifbox. One implementation talks to the Rust engine, one fakes it in memory. */
export interface Bridge {
  readonly kind: 'tauri' | 'mock';

  search(query: string, p?: SearchParams): Promise<SearchOut>;
  fresh(): Promise<SearchOut>;
  /** Weighted random pick, copied. `null` when there is nothing to pick from. */
  surprise(query: string): Promise<Made | null>;
  pick(id: string, o: { copy: boolean; via?: string; reason?: string }): Promise<Made>;
  skip(id: string, reason?: string): Promise<void>;
  favorite(id: string, on: boolean, reason?: string): Promise<void>;
  favorites(): Promise<Gif[]>;
  /** Saved favorites, things made here, and anything filed in a collection. */
  library(find?: string): Promise<LibraryItem[]>;
  collections(): Promise<Collection[]>;
  createCollection(name: string, reason?: string): Promise<Collection>;
  renameCollection(id: string, name: string, reason?: string): Promise<Collection>;
  deleteCollection(id: string, reason?: string): Promise<void>;
  setCollectionItem(collectionId: string, gifId: string, on: boolean, reason?: string): Promise<void>;
  /** Copy the file into Downloads; returns where it landed. */
  exportItem(id: string, reason?: string): Promise<Made>;
  /** Notices dismissed forever, persisted across restarts. */
  ignoredNotices(): Promise<string[]>;
  /** Dismiss (or restore) one notice id forever. Returns the full ignored list. */
  ignoreNotice(id: string, on: boolean, reason?: string): Promise<string[]>;
  ideas(query: string): Promise<Variant[]>;

  /** Render an edit without recording it (live preview). */
  preview(gif: string, ops: Op[]): Promise<PreviewOut>;
  edit(gif: string, ops: Op[], o: { copy: boolean; reason?: string }): Promise<Made>;
  templates(): Promise<Template[]>;
  meme(template: string, o: { top?: string; bottom?: string; copy: boolean; reason?: string }): Promise<Made>;
  generate(prompt: string, o: { generator?: string; enhance: boolean; copy: boolean; reason?: string }): Promise<Made>;

  history(kind?: string, find?: string): Promise<GifEvent[]>;
  /** Drop the newest recorded step; `null` when there is nothing to undo. */
  undo(reason?: string): Promise<GifEvent | null>;
  gifs(ids: string[]): Promise<Gif[]>;
  taste(): Promise<Profile>;
  lab(): Promise<LabRow[]>;
  spend(): Promise<LedgerRow[]>;
  doctor(): Promise<Check[]>;
  defs(): Promise<Defs>;
  /** Merge non-empty edits into `<config>/env` (0600). Values are write-only. */
  saveEnv(entries: EnvEntry[]): Promise<void>;
  /** Remove names from `<config>/env`; comments and other variables stay. */
  clearEnv(names: string[]): Promise<void>;
  /** Create the local GIF folder (default `~/Pictures/gifs`) and save GIFBOX_FOLDER. */
  prepareFolder(path?: string): Promise<{ path: string }>;
  /** Re-register the global hotkey from the saved config; returns the active combination. */
  reloadHotkey(): Promise<string>;

  /** Something an <img> can load for this GIF. */
  src(g: Gif): string;
  openFolder(name: string): Promise<void>;
  /** Hide the window (a no-op in a browser). */
  hide(): Promise<void>;
  /** Called when the global hotkey summons the window. Returns an unsubscribe function. */
  onSummon(cb: () => void): Promise<() => void>;
}

export const BRIDGE = new InjectionToken<Bridge>('gifbox.bridge');
