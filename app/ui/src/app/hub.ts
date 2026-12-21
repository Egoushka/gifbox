import { Injectable, computed, inject, signal } from '@angular/core';
import { BRIDGE, Bridge } from './bridge/bridge';
import { Check, Gif, Hit, Made, SearchOut, Variant } from './bridge/types';

export type View = 'search' | 'library' | 'editor' | 'generate' | 'history' | 'taste' | 'remix' | 'settings';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'note';
}

export function message(e: unknown): string {
  return e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e);
}

/** App-wide state: what is on screen, the last search, the toast. Screens read signals and call methods. */
@Injectable({ providedIn: 'root' })
export class Hub {
  readonly bridge: Bridge = inject(BRIDGE);

  readonly view = signal<View>('search');
  readonly query = signal('');
  /** The query the shown results belong to. */
  readonly shown = signal('');
  readonly out = signal<SearchOut | null>(null);
  readonly sel = signal(0);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly ideas = signal<Variant[]>([]);
  /** The idea variant the shown results came from, so a pick credits it. */
  readonly via = signal<string | null>(null);
  readonly toast = signal<Toast | null>(null);
  readonly editing = signal<Gif | null>(null);
  readonly favs = signal<ReadonlySet<string>>(new Set());
  /** Notices dismissed forever, loaded from the backend and shared by the banner, pill and Settings. */
  readonly ignored = signal<ReadonlySet<string>>(new Set());
  /** Bumped when the library or favorites change, so open screens refresh their copy. */
  readonly libraryVersion = signal(0);
  /** Bumped when the search box should take focus (summon, nav to Search). */
  readonly focusSearch = signal(0);
  /** Last doctor report, shared by the top bar, Search and Settings. */
  readonly checks = signal<Check[] | null>(null);
  readonly pendingChecks = computed(() => (this.checks() ?? []).filter((c) => c.level !== 'ok'));

  private seq = 0;
  private running = false;
  private pending: string | null = null;
  private toastSeq = 0;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.bridge.favorites().then(
      (g) => this.favs.set(new Set(g.map((x) => x.id))),
      () => {},
    );
    this.bridge.ignoredNotices().then(
      (ids) => this.ignored.set(new Set(ids)),
      () => {},
    );
    this.bridge.onSummon(() => this.summon()).catch(() => {});
    void this.refreshChecks();
  }

  isIgnored(id: string): boolean {
    return this.ignored().has(id);
  }

  /** Hide a notice forever; the choice is stored by the engine and survives restarts. */
  async dismissNotice(id: string): Promise<void> {
    try {
      const ids = await this.bridge.ignoreNotice(id, true, 'dismissed forever');
      this.ignored.set(new Set(ids));
    } catch (e) {
      this.fail(e);
    }
  }

  async restoreNotice(id: string): Promise<void> {
    try {
      const ids = await this.bridge.ignoreNotice(id, false, 'showed a dismissed notice again');
      this.ignored.set(new Set(ids));
    } catch (e) {
      this.fail(e);
    }
  }

  async exportItem(g: Gif): Promise<void> {
    this.error.set(null);
    try {
      const m = await this.bridge.exportItem(g.id, 'exported from the library');
      this.say(`Exported "${g.title || g.id}" to ${m.path}`);
    } catch (e) {
      this.fail(e);
    }
  }

  go(v: View) {
    this.view.set(v);
    if (v === 'search') this.focusSearch.update((n) => n + 1);
    if (v === 'settings') void this.refreshChecks();
  }

  async refreshChecks(): Promise<Check[]> {
    try {
      const checks = await this.bridge.doctor();
      this.checks.set(checks);
      return checks;
    } catch {
      return this.checks() ?? [];
    }
  }

  summon() {
    this.go('search');
  }

  say(text: string, tone: Toast['tone'] = 'ok') {
    clearTimeout(this.toastTimer);
    this.toast.set({ id: ++this.toastSeq, text, tone });
    // Long enough to read: a beat plus time per character, then it leaves on its own.
    this.toastTimer = setTimeout(() => this.toast.set(null), 1800 + text.length * 45);
  }

  private fail(e: unknown) {
    this.error.set(message(e));
  }

  /** Run a search; the latest call wins if several overlap. `copyTop` is the summon, type, Enter path. */
  async search(q: string, o: { via?: string; copyTop?: boolean } = {}) {
    const text = q.trim();
    if (!text) return;
    const mine = ++this.seq;
    this.busy.set(true);
    this.error.set(null);
    try {
      const out = await this.bridge.search(text, {
        via: o.via,
        reason: o.via ? `tried idea "${text}"` : undefined,
      });
      if (mine !== this.seq) return;
      this.out.set(out);
      this.shown.set(o.via ? this.shown() : text);
      this.via.set(o.via ?? null);
      if (!o.via) this.ideas.set([]);
      this.sel.set(0);
      if (o.copyTop && out.hits.length) await this.copy(out.hits[0], 0);
    } catch (e) {
      if (mine === this.seq) this.fail(e);
    } finally {
      if (mine === this.seq) this.busy.set(false);
    }
  }

  async fresh() {
    const mine = ++this.seq;
    this.busy.set(true);
    this.error.set(null);
    try {
      const out = await this.bridge.fresh();
      if (mine !== this.seq) return;
      this.out.set(out);
      this.shown.set('');
      this.via.set(null);
      this.ideas.set([]);
      this.sel.set(0);
    } catch (e) {
      if (mine === this.seq) this.fail(e);
    } finally {
      if (mine === this.seq) this.busy.set(false);
    }
  }

  /**
   * Search as the user types. One search runs at a time; whatever was typed meanwhile runs when it
   * finishes, so the engine is asked as often as it can answer and no oftener.
   */
  async typed(q: string) {
    this.query.set(q);
    const text = q.trim();
    if (!text) {
      this.seq++;
      this.pending = null;
      this.out.set(null);
      this.shown.set('');
      this.ideas.set([]);
      this.via.set(null);
      this.busy.set(false);
      return;
    }
    if (this.running) {
      this.pending = text;
      return;
    }
    this.running = true;
    try {
      let next: string | null = text;
      while (next) {
        this.pending = null;
        await this.search(next);
        next = this.pending && this.pending !== this.shown() ? this.pending : null;
      }
    } finally {
      this.running = false;
    }
  }

  async favourites() {
    const mine = ++this.seq;
    this.error.set(null);
    try {
      const gifs = await this.bridge.favorites();
      if (mine !== this.seq) return;
      this.out.set({ hits: gifs.map((g) => ({ ...g, score: 0 })), skipped: [] });
      this.shown.set('');
      this.via.set(null);
      this.ideas.set([]);
      this.sel.set(0);
    } catch (e) {
      this.fail(e);
    }
  }

  async surprise() {
    this.busy.set(true);
    this.error.set(null);
    try {
      const m = await this.bridge.surprise(this.query().trim());
      if (!m) this.say('Nothing to pick from yet. Check Settings for sources that are skipped.', 'note');
      else this.announce(m);
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  /** Pick and copy a GIF again from history. */
  async reuse(g: Gif) {
    this.error.set(null);
    try {
      this.announce(await this.bridge.pick(g.id, { copy: true, reason: 'used again from history' }));
    } catch (e) {
      this.fail(e);
    }
  }

  /** Copy a result (it is picked, fetched into the cache and put on the clipboard). */
  async copy(g: Gif, index: number) {
    this.error.set(null);
    try {
      const via = this.via() ?? undefined;
      const reason = this.shown() ? `picked #${index + 1} for "${this.shown()}"` : 'picked from results';
      this.announce(await this.bridge.pick(g.id, { copy: true, via, reason }));
    } catch (e) {
      this.fail(e);
    }
  }

  /** Copy an item from the library or history without relying on the results grid. */
  async copyItem(g: Gif, reason = 'copied from the library') {
    this.error.set(null);
    try {
      this.announce(await this.bridge.pick(g.id, { copy: true, reason }));
    } catch (e) {
      this.fail(e);
    }
  }

  /** Tell the user what happened to a GIF they used, and keep the window open. */
  announce(m: Made) {
    if (m.copied) {
      this.say(`Copied "${m.gif.title || m.gif.id}". Paste it anywhere.`);
    } else {
      this.say(`Saved "${m.gif.title || m.gif.id}"${m.note ? `, not copied: ${m.note}` : ''}`, 'note');
    }
    if (['edit', 'meme', 'generated'].includes(m.gif.source) || m.gif.source.startsWith('gen:')) {
      this.libraryVersion.update((n) => n + 1);
    }
  }

  async skip(g: Gif) {
    try {
      await this.bridge.skip(g.id);
      this.out.update((o) => (o ? { ...o, hits: o.hits.filter((h) => h.id !== g.id) } : o));
      this.sel.update((s) => Math.max(0, Math.min(s, (this.out()?.hits.length ?? 1) - 1)));
    } catch (e) {
      this.fail(e);
    }
  }

  async toggleFav(g: Gif) {
    const on = !this.favs().has(g.id);
    try {
      await this.bridge.favorite(g.id, on);
      this.favs.update((s) => {
        const n = new Set(s);
        if (on) n.add(g.id);
        else n.delete(g.id);
        return n;
      });
      this.libraryVersion.update((n) => n + 1);
    } catch (e) {
      this.fail(e);
    }
  }

  async loadIdeas() {
    const q = this.shown() || this.query().trim();
    if (!q) return;
    this.error.set(null);
    try {
      this.ideas.set(await this.bridge.ideas(q));
    } catch (e) {
      this.fail(e);
    }
  }

  edit(g: Gif) {
    this.editing.set(g);
    this.go('editor');
  }

  hits(): Hit[] {
    return this.out()?.hits ?? [];
  }
}
