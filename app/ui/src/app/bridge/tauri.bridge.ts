import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Bridge } from './bridge';
import {
  Check, Collection, Defs, EnvEntry, Gif, GifEvent, LabRow, LedgerRow, LibraryItem, Made, Op, PreviewOut, Profile,
  SearchOut, SearchParams, Template, Variant,
} from './types';

/** Talks to the Rust commands in app/ui/src-tauri. Argument names are camelCase, as Tauri expects. */
export class TauriBridge implements Bridge {
  readonly kind = 'tauri' as const;

  search(query: string, p: SearchParams = {}) {
    return invoke<SearchOut>('search', { query, via: p.via ?? null, reason: p.reason ?? null });
  }
  fresh() {
    return invoke<SearchOut>('fresh');
  }
  surprise(query: string) {
    return invoke<Made | null>('surprise', { query });
  }
  pick(id: string, o: { copy: boolean; via?: string; reason?: string }) {
    return invoke<Made>('pick', { id, copy: o.copy, via: o.via ?? null, reason: o.reason ?? null });
  }
  async skip(id: string, reason?: string) {
    await invoke('skip', { id, reason: reason ?? null });
  }
  async favorite(id: string, on: boolean, reason?: string) {
    await invoke('favorite', { id, on, reason: reason ?? null });
  }
  favorites() {
    return invoke<Gif[]>('favorites');
  }
  library(find?: string) {
    return invoke<LibraryItem[]>('library', { find: find ?? null });
  }
  collections() {
    return invoke<Collection[]>('collections');
  }
  createCollection(name: string, reason?: string) {
    return invoke<Collection>('create_collection', { name, reason: reason ?? null });
  }
  renameCollection(id: string, name: string, reason?: string) {
    return invoke<Collection>('rename_collection', { id, name, reason: reason ?? null });
  }
  async deleteCollection(id: string, reason?: string) {
    await invoke('delete_collection', { id, reason: reason ?? null });
  }
  async setCollectionItem(collectionId: string, gifId: string, on: boolean, reason?: string) {
    await invoke('set_collection_item', { collection: collectionId, gif: gifId, on, reason: reason ?? null });
  }
  exportItem(id: string, reason?: string) {
    return invoke<Made>('export_item', { id, reason: reason ?? null });
  }
  ignoredNotices() {
    return invoke<string[]>('ignored_notices');
  }
  ignoreNotice(id: string, on: boolean, reason?: string) {
    return invoke<string[]>('ignore_notice', { id, on, reason: reason ?? null });
  }
  ideas(query: string) {
    return invoke<Variant[]>('ideas', { query, reason: null });
  }

  async preview(gif: string, ops: Op[]): Promise<PreviewOut> {
    const r = await invoke<{ path: string; width: number; height: number }>('edit', {
      gif, steps: ops, copy: false, preview: true, reason: null,
    });
    return { src: convertFileSrc(r.path), width: r.width, height: r.height };
  }
  edit(gif: string, ops: Op[], o: { copy: boolean; reason?: string }) {
    return invoke<Made>('edit', { gif, steps: ops, copy: o.copy, preview: false, reason: o.reason ?? null });
  }
  templates() {
    return invoke<Template[]>('templates');
  }
  meme(template: string, o: { top?: string; bottom?: string; copy: boolean; reason?: string }) {
    return invoke<Made>('meme', {
      template, top: o.top ?? null, bottom: o.bottom ?? null, copy: o.copy, reason: o.reason ?? null,
    });
  }
  generate(prompt: string, o: { generator?: string; enhance: boolean; copy: boolean; reason?: string }) {
    return invoke<Made>('generate', {
      prompt, generator: o.generator ?? null, enhance: o.enhance, copy: o.copy, reason: o.reason ?? null,
    });
  }

  history(kind?: string, find?: string) {
    return invoke<GifEvent[]>('history', { kind: kind ?? null, find: find ?? null });
  }
  undo(reason?: string) {
    return invoke<GifEvent | null>('undo', { reason: reason ?? null });
  }
  gifs(ids: string[]) {
    return invoke<Gif[]>('gifs', { ids });
  }
  taste() {
    return invoke<Profile>('taste');
  }
  lab() {
    return invoke<LabRow[]>('lab');
  }
  spend() {
    return invoke<LedgerRow[]>('spend');
  }
  doctor() {
    return invoke<Check[]>('doctor');
  }
  defs() {
    return invoke<Defs>('defs');
  }
  async saveEnv(entries: EnvEntry[]) {
    await invoke('save_env', { entries });
  }
  async clearEnv(names: string[]) {
    await invoke('clear_env', { names });
  }
  prepareFolder(path?: string) {
    return invoke<{ path: string }>('prepare_folder', { path: path ?? null });
  }
  reloadHotkey() {
    return invoke<string>('reload_hotkey');
  }

  src(g: Gif): string {
    return g.path ? convertFileSrc(g.path) : g.preview;
  }
  async openFolder(name: string) {
    await invoke('open_folder', { name });
  }
  async hide() {
    await invoke('hide_window');
  }
  onSummon(cb: () => void) {
    return listen('summon', () => cb());
  }
}
