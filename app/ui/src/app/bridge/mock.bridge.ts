import { Bridge } from './bridge';
import { Art, svgUri } from './mock-art';
import {
  Check, Collection, Defs, EnvEntry, Gif, GifEvent, Hit, LabRow, LedgerRow, LibraryItem, Made, MediaKind, Op,
  PreviewOut, Profile, SearchOut, SearchParams, Template, Variant,
} from './types';

interface Seed {
  id: string;
  title: string;
  tags: string[];
  source: string;
  art: Art;
  kind?: MediaKind;
}

const SEEDS: Seed[] = [
  { id: 'a1', title: 'Facepalm, slow and deep', tags: ['facepalm', 'disappointed', 'ugh', 'reaction'], source: 'giphy', art: { hue: 280, move: 'wobble', mouth: 'flat' } },
  { id: 'a2', title: 'Mind blown', tags: ['mind', 'blown', 'explosion', 'wow', 'shocked'], source: 'giphy', art: { hue: 18, move: 'pulse', mouth: 'o' } },
  { id: 'a3', title: 'This is fine', tags: ['fine', 'fire', 'calm', 'dog', 'chaos'], source: 'giphy', art: { hue: 8, move: 'wobble', mouth: 'smile' } },
  { id: 'a4', title: 'Happy dance', tags: ['dance', 'happy', 'party', 'celebrate'], source: 'giphy', art: { hue: 150, move: 'bounce', mouth: 'grin' } },
  { id: 'a5', title: 'Slow clap', tags: ['clap', 'applause', 'bravo', 'sarcastic'], source: 'local', art: { hue: 200, move: 'pulse', mouth: 'smile' } },
  { id: 'a6', title: 'Shrug it off', tags: ['shrug', 'whatever', 'idk', 'meh'], source: 'giphy', art: { hue: 50, move: 'wobble', mouth: 'flat' } },
  { id: 'a7', title: 'Cat typing furiously', tags: ['cat', 'typing', 'work', 'keyboard', 'busy'], source: 'giphy', art: { hue: 320, move: 'bounce', mouth: 'o' } },
  { id: 'a8', title: 'Ship it', tags: ['ship', 'release', 'deploy', 'launch', 'rocket'], source: 'local', art: { hue: 175, move: 'slide', mouth: 'grin' } },
  { id: 'a9', title: 'Deal with it', tags: ['deal', 'sunglasses', 'cool', 'boss'], source: 'giphy', art: { hue: 240, move: 'slide', mouth: 'smile' } },
  { id: 'b1', title: 'Spinning in disbelief', tags: ['disbelief', 'spin', 'dizzy', 'wow', 'no way'], source: 'giphy', art: { hue: 100, move: 'spin', mouth: 'o' } },
  { id: 'b2', title: 'Nothing to see here', tags: ['nothing', 'see', 'walk', 'away', 'awkward'], source: 'local', art: { hue: 220, move: 'slide', mouth: 'flat' } },
  { id: 'b3', title: 'Victory bounce', tags: ['win', 'victory', 'yes', 'celebrate', 'happy'], source: 'giphy', art: { hue: 40, move: 'bounce', mouth: 'grin' } },
  { id: 'b4', title: 'Monday morning', tags: ['monday', 'tired', 'coffee', 'sleepy', 'ugh'], source: 'giphy', art: { hue: 260, move: 'pulse', mouth: 'flat' } },
  { id: 'b5', title: 'Thumbs up, sort of', tags: ['ok', 'thumbs', 'approve', 'fine'], source: 'giphy', art: { hue: 130, move: 'bounce', mouth: 'smile' } },
  { id: 'b6', title: 'Nervous laughter', tags: ['nervous', 'laugh', 'awkward', 'sweat'], source: 'giphy', art: { hue: 340, move: 'wobble', mouth: 'grin' } },
  { id: 'b7', title: 'Confetti time', tags: ['confetti', 'party', 'celebrate', 'birthday'], source: 'local', art: { hue: 300, move: 'spin', mouth: 'grin' } },
  { id: 'p1', title: 'Cat staring into the camera', tags: ['cat', 'staring', 'photo', 'judging', 'reaction'], source: 'openverse', kind: 'image', art: { hue: 35, move: 'pulse', mouth: 'flat' } },
  { id: 'p2', title: 'Confused dog with sunglasses', tags: ['dog', 'confused', 'sunglasses', 'photo', 'meme'], source: 'openverse', kind: 'image', art: { hue: 210, move: 'wobble', mouth: 'o' } },
  { id: 'p3', title: 'Burning room illustration', tags: ['fire', 'room', 'illustration', 'chaos', 'calm'], source: 'openverse', kind: 'image', art: { hue: 4, move: 'pulse', mouth: 'smile' } },
];

const SYNONYMS: Record<string, string[]> = {
  facepalm: ['disappointed reaction', 'ugh seriously', 'cringe'],
  dance: ['happy celebrate', 'party time', 'victory'],
  fine: ['calm chaos fire', 'everything is okay', 'sweat nervous'],
};

const TEMPLATES: Template[] = [
  { id: 'deal-with-it', name: 'Deal with it', query: 'deal with it sunglasses', top: 'DEAL WITH IT' },
  { id: 'facepalm', name: 'Facepalm', query: 'facepalm', bottom: 'WHY' },
  { id: 'mind-blown', name: 'Mind blown', query: 'mind blown explosion', bottom: 'MIND = BLOWN' },
  { id: 'nothing-to-see', name: 'Nothing to see here', query: 'nothing to see here', top: 'NOTHING TO SEE HERE' },
  { id: 'shipit', name: 'Ship it', query: 'ship it', top: 'SHIP IT' },
  { id: 'this-is-fine', name: 'This is fine', query: 'this is fine dog fire', bottom: 'THIS IS FINE' },
];

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'to', 'in', 'on', 'for', 'with', 'is', 'it', 'gif', 'gifs']);

function terms(text: string): string[] {
  return [...new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !STOP.has(w)))];
}

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const MOVES = ['bounce', 'wobble', 'spin', 'pulse', 'slide'] as const;
const MOUTHS = ['smile', 'o', 'flat', 'grin'] as const;

function artFor(text: string): Art {
  const h = hash(text);
  return { hue: h % 360, move: MOVES[(h >> 3) % MOVES.length], mouth: MOUTHS[(h >> 5) % MOUTHS.length] };
}

const delay = (ms: number) => new Promise<void>((r) => (ms > 0 ? setTimeout(r, ms) : queueMicrotask(r)));

export interface MockOptions {
  /** Start with no history, to show the first-run states. */
  empty?: boolean;
  /** Pretend each call takes this long (ms). */
  latency?: number;
}

export class MockBridge implements Bridge {
  readonly kind = 'mock' as const;

  private gifs_ = new Map<string, Gif>();
  private arts = new Map<string, Art>();
  private events: GifEvent[] = [];
  private variants = new Map<string, Variant>();
  private favs = new Set<string>();
  private collections_: Collection[] = [];
  private collectionItems = new Map<string, Set<string>>();
  private addedAt = new Map<string, number>();
  private ignored = new Set<string>();
  /** Exports performed in the mock, for tests. */
  readonly exported: { id: string; path: string }[] = [];
  private ledger: LedgerRow[] = [];
  private nextEvent = 1;
  private nextMade = 1;
  /** What the pretend clipboard holds, for tests. */
  clipboard: string | null = null;
  private env: Record<string, boolean> = {
    GIPHY_API_KEY: false, TENOR_API_KEY: false, OPENAI_API_KEY: false, ANTHROPIC_API_KEY: false, GIFBOX_AI_KEY: false,
    GIFBOX_AI_URL: false, GIFBOX_AI_MODEL: false, GIFBOX_ANTHROPIC_MODEL: false, GIFBOX_IMAGE_MODEL: false,
    GIFBOX_FOLDER: false, GIFBOX_HOTKEY: false,
  };
  private folderPath: string | null = null;
  private hotkey = 'CommandOrControl+Shift+G';
  private latency: number;

  constructor(o: MockOptions = {}) {
    this.latency = o.latency ?? 90;
    for (const s of SEEDS) {
      const g: Gif = {
        id: s.id, source: s.source, title: s.title, url: `mock://${s.id}`,
        preview: svgUri(s.art, { w: 320, h: 240, still: s.kind === 'image' }), width: 320, height: 240, tags: s.tags, path: null, parent: null,
        kind: s.kind ?? 'gif',
      };
      this.gifs_.set(g.id, g);
      this.arts.set(g.id, s.art);
    }
    if (!o.empty) this.seedHistory();
  }

  private seedHistory() {
    const now = Date.now();
    const day = 86_400_000;
    const rows: [number, string, string | null, string | null, string, string | null][] = [
      [3.1, 'search', null, 'facepalm', 'searched', null],
      [3.1, 'pick', 'a1', null, 'picked #1 for "facepalm"', null],
      [3.1, 'copy', 'a1', null, 'picked #1 for "facepalm"', null],
      [2.4, 'search', null, 'happy dance', 'searched', null],
      [2.4, 'pick', 'a4', null, 'picked #2 for "happy dance"', null],
      [1.8, 'search', null, 'this is fine', 'searched', null],
      [1.8, 'skip', 'b4', null, 'not what I meant', null],
      [1.2, 'favorite', 'a3', null, 'kept for later', null],
      [0.8, 'search', null, 'celebrate', 'tried idea "happy celebrate"', 'v-demo1'],
      [0.8, 'pick', 'b3', null, 'picked from results', 'v-demo1'],
      [0.6, 'search', null, 'celebrate', 'tried idea "party time"', 'v-demo2'],
      [0.3, 'edit', 'a2', null, 'edited', null],
    ];
    this.variants.set('v-demo1', { id: 'v-demo1', ts: now - 0.8 * day, parent_query: 'happy dance', text: 'happy celebrate', how: 'taste' });
    this.variants.set('v-demo2', { id: 'v-demo2', ts: now - 0.8 * day, parent_query: 'happy dance', text: 'party time', how: 'taste' });
    for (const [ago, kind, gif, query, reason, via] of rows) {
      this.record(kind, gif, query, via, reason, {}, now - ago * day);
    }
    this.favs.add('a3');
    this.addedAt.set('a3', now - 1.2 * day);
  }

  private record(kind: string, gif: string | null, query: string | null, via: string | null, reason: string, detail: unknown = {}, ts = Date.now()) {
    this.events.push({ id: this.nextEvent++, ts, kind, gif, query, via, reason, detail });
  }

  private async tick<T>(v: T): Promise<T> {
    await delay(this.latency);
    return structuredClone(v);
  }

  private known(id: string): Gif {
    const g = this.gifs_.get(id);
    if (!g) throw new Error(`no GIF ${id}`);
    return g;
  }

  // ---- taste, from the events, the same way the engine does it ----------------------------------------------------

  private polarity(kind: string): number {
    if (['pick', 'copy', 'save', 'favorite', 'edit', 'meme', 'surprise'].includes(kind)) return 1;
    if (['skip', 'unfavorite', 'dislike'].includes(kind)) return -1;
    return 0;
  }

  private profile(): Profile {
    const ev = this.events;
    const counts = new Map<string, number>();
    for (const e of ev) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
    const weights: Record<string, number> = {};
    for (const [k, n] of counts) weights[k] = Math.log(1 + ev.length / n);
    const aff = new Map<string, number>();
    for (const e of ev) {
      const p = this.polarity(e.kind);
      const g = e.gif ? this.gifs_.get(e.gif) : undefined;
      if (!p || !g) continue;
      for (const t of new Set([...terms(g.title), ...g.tags.flatMap(terms)])) {
        aff.set(t, (aff.get(t) ?? 0) + p * weights[e.kind]);
      }
    }
    const all = [...aff].sort((a, b) => b[1] - a[1]);
    const span = ev.length ? Math.max(...ev.map((e) => e.ts)) - Math.min(...ev.map((e) => e.ts)) : 0;
    return {
      likes: all.filter((x) => x[1] > 0),
      dislikes: all.filter((x) => x[1] < 0).reverse(),
      half_life_hours: ev.length > 1 && span > 0 ? span / 2 / 3_600_000 : null,
      weights,
      events_seen: ev.length,
    };
  }

  private rank(query: string): Hit[] {
    const q = terms(query);
    const aff = new Map(this.profile().likes.concat(this.profile().dislikes));
    const hits: Hit[] = [];
    for (const g of this.gifs_.values()) {
      if (g.source === 'edit' || g.source === 'meme' || g.source === 'generated') continue;
      const words = new Set([...terms(g.title), ...g.tags.flatMap(terms)]);
      let match = 0;
      for (const t of q) {
        for (const w of words) if (w === t || (t.length >= 3 && (w.startsWith(t) || t.startsWith(w)) && w.length >= 3)) match += w === t ? 1 : 0.5;
      }
      if (q.length && match === 0) continue;
      let taste = 0;
      for (const w of words) taste += aff.get(w) ?? 0;
      hits.push({ ...g, score: match + taste * 0.05 });
    }
    return hits.sort((a, b) => b.score - a.score);
  }

  private skipped() {
    return [{ provider: 'tenor', reason: 'needs TENOR_API_KEY' }];
  }

  // ---- Bridge ---------------------------------------------------------------------------------------------------

  async search(query: string, p: SearchParams = {}): Promise<SearchOut> {
    this.record('search', null, query, p.via ?? null, p.reason ?? 'searched');
    return this.tick({ hits: this.rank(query), skipped: this.skipped() });
  }

  async fresh(): Promise<SearchOut> {
    this.record('fresh', null, null, null, 'looked at what is new');
    const hits = [...this.gifs_.values()].filter((g) => g.source === 'giphy' || g.source === 'local').reverse().map((g) => ({ ...g, score: 0 }));
    return this.tick({ hits, skipped: this.skipped() });
  }

  async surprise(query: string): Promise<Made | null> {
    const pool = query.trim() ? this.rank(query) : (await this.fresh()).hits;
    if (!pool.length) return this.tick(null);
    const g = pool[Math.floor(Math.random() * pool.length)];
    return this.pick(g.id, { copy: true, reason: 'surprise pick' });
  }

  async pick(id: string, o: { copy: boolean; via?: string; reason?: string }): Promise<Made> {
    const g = this.known(id);
    const reason = o.reason ?? 'picked from results';
    this.record('pick', id, null, o.via ?? null, reason);
    if (o.copy) {
      this.record('copy', id, null, o.via ?? null, reason, { tool: 'mock' });
      this.clipboard = id;
    }
    return this.tick({ gif: g, path: `/mock/cache/${id}.${g.kind === 'image' ? 'png' : 'gif'}`, copied: o.copy, note: null });
  }

  async skip(id: string, reason = 'not what I meant'): Promise<void> {
    this.known(id);
    this.record('skip', id, null, null, reason);
    return this.tick(undefined);
  }

  async favorite(id: string, on: boolean, reason?: string): Promise<void> {
    this.known(id);
    if (on) {
      this.favs.add(id);
      this.addedAt.set(id, Date.now());
    } else {
      this.favs.delete(id);
    }
    this.record(on ? 'favorite' : 'unfavorite', id, null, null, reason ?? (on ? 'kept for later' : 'no longer needed'));
    return this.tick(undefined);
  }

  async favorites(): Promise<Gif[]> {
    return this.tick([...this.favs].map((id) => this.known(id)));
  }

  async library(find?: string): Promise<LibraryItem[]> {
    const words = (find ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const items: LibraryItem[] = [];
    for (const g of this.gifs_.values()) {
      const cols = this.collections_.filter((c) => this.collectionItems.get(c.id)?.has(g.id)).map((c) => c.id);
      const fav = this.favs.has(g.id);
      const made = g.source === 'edit' || g.source === 'meme' || g.source === 'generated';
      if (!fav && !made && !cols.length) continue;
      if (words.length) {
        const colNames = cols.map((id) => this.collections_.find((c) => c.id === id)?.name ?? '').join(' ');
        const hay = `${g.title} ${g.source} ${g.tags.join(' ')} ${colNames}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) continue;
      }
      items.push({ ...g, favorite: fav, collections: cols, added_at: this.addedAt.get(g.id) ?? 0 });
    }
    return this.tick(items.sort((a, b) => b.added_at - a.added_at));
  }

  async collections(): Promise<Collection[]> {
    return this.tick(this.collections_.map((c) => ({ ...c, count: this.collectionItems.get(c.id)?.size ?? 0 })));
  }

  async createCollection(name: string, reason?: string): Promise<Collection> {
    const clean = name.trim();
    if (!clean) throw new Error('a collection needs a name');
    const existing = this.collections_.find((c) => c.name.toLowerCase() === clean.toLowerCase());
    if (existing) return this.tick({ ...existing, count: this.collectionItems.get(existing.id)?.size ?? 0 });
    const c: Collection = { id: `col-${this.collections_.length + 1}`, name: clean, created_at: Date.now(), count: 0 };
    this.collections_.push(c);
    this.collectionItems.set(c.id, new Set());
    this.record('collection-new', null, null, null, reason ?? `created collection "${clean}"`, { collection: c.id });
    return this.tick(c);
  }

  async renameCollection(id: string, name: string, reason?: string): Promise<Collection> {
    const c = this.collections_.find((x) => x.id === id);
    if (!c) throw new Error(`no collection ${id}`);
    const clean = name.trim();
    if (!clean) throw new Error('a collection needs a name');
    c.name = clean;
    this.record('collection-rename', null, null, null, reason ?? `renamed collection to "${clean}"`, { collection: id });
    return this.tick({ ...c, count: this.collectionItems.get(id)?.size ?? 0 });
  }

  async deleteCollection(id: string, reason?: string): Promise<void> {
    this.collections_ = this.collections_.filter((c) => c.id !== id);
    this.collectionItems.delete(id);
    this.record('collection-delete', null, null, null, reason ?? `deleted collection ${id}`, { collection: id });
    return this.tick(undefined);
  }

  async setCollectionItem(collectionId: string, gifId: string, on: boolean, reason?: string): Promise<void> {
    this.known(gifId);
    if (!this.collections_.some((c) => c.id === collectionId)) throw new Error(`no collection ${collectionId}`);
    const set = this.collectionItems.get(collectionId)!;
    if (on) {
      set.add(gifId);
      this.addedAt.set(gifId, Date.now());
    } else {
      set.delete(gifId);
    }
    this.record(on ? 'collection-add' : 'collection-remove', gifId, null, null, reason ?? (on ? 'filed into a collection' : 'removed from a collection'), { collection: collectionId });
    return this.tick(undefined);
  }

  async exportItem(id: string, reason?: string): Promise<Made> {
    const g = this.known(id);
    const slug = (g.title || 'memebox').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'memebox';
    const path = `/mock/Downloads/${slug}.${g.kind === 'image' ? 'png' : 'gif'}`;
    this.exported.push({ id, path });
    this.record('export', id, null, null, reason ?? 'exported a copy', { to: path });
    return this.tick({ gif: { ...g }, path, copied: false, note: null });
  }

  async ignoredNotices(): Promise<string[]> {
    return this.tick([...this.ignored]);
  }

  async ignoreNotice(id: string, on: boolean, reason?: string): Promise<string[]> {
    if (on) this.ignored.add(id);
    else this.ignored.delete(id);
    this.record(on ? 'notice-ignore' : 'notice-restore', null, id, null, reason ?? (on ? 'dismissed forever' : 'showed a dismissed notice again'), { notice: id });
    return this.tick([...this.ignored]);
  }

  async ideas(query: string): Promise<Variant[]> {
    const q = terms(query);
    const base = q.flatMap((t) => SYNONYMS[t] ?? []);
    const liked = this.profile().likes.map((l) => l[0]).filter((l) => !q.includes(l));
    const texts = [...new Set([...base, ...liked.slice(0, 2).map((l) => `${query} ${l}`), `${query} reaction`, `${query} but funnier`])].filter(
      (t) => t.toLowerCase() !== query.trim().toLowerCase(),
    );
    const out = texts.map((text, i): Variant => {
      const id = 'v-' + hash(query + '|' + text).toString(16).slice(0, 6);
      const v: Variant = { id, ts: Date.now(), parent_query: query, text, how: i < base.length ? 'ai' : 'taste' };
      this.variants.set(id, v);
      return v;
    });
    this.record('ideas', null, query, null, 'asked for other ways to say it');
    return this.tick(out);
  }

  private rendered(gifId: string, ops: Op[]): { uri: string; w: number; h: number } {
    const art = this.arts.get(gifId) ?? artFor(gifId);
    const src = this.known(gifId);
    let top: string | undefined, bottom: string | undefined, speed = 1, reverse = false, boomerang = false, w = src.width;
    let rotate = 0, flipH = false, flipV = false, brightness = 1, contrast = 1, saturation = 1;
    for (const o of ops) {
      if (o.op === 'caption') { top = o.top ?? top; bottom = o.bottom ?? bottom; }
      else if (o.op === 'speed') speed *= o.factor;
      else if (o.op === 'reverse') reverse = !reverse;
      else if (o.op === 'boomerang') boomerang = true;
      else if (o.op === 'width') w = o.px;
      else if (o.op === 'rotate') rotate = (rotate + o.degrees + 360) % 360;
      else if (o.op === 'flip') { if (o.horizontal) flipH = !flipH; if (o.vertical) flipV = !flipV; }
      else if (o.op === 'adjust') {
        brightness *= o.brightness ?? 1;
        contrast *= o.contrast ?? 1;
        saturation *= o.saturation ?? 1;
      } else if (o.op === 'trim') {
        const span = Math.max(0.05, (o.end ?? 1) - (o.start ?? 0));
        speed *= 1 / span;
      }
    }
    const h = Math.round((src.height * w) / src.width);
    const outW = rotate === 90 || rotate === 270 ? h : w;
    const outH = rotate === 90 || rotate === 270 ? w : h;
    return {
      uri: svgUri(art, { w: outW, h: outH, top, bottom, speed, reverse, boomerang, rotate, flipH, flipV, brightness, contrast, saturation, still: src.kind === 'image' }),
      w: outW,
      h: outH,
    };
  }

  async preview(gif: string, ops: Op[]): Promise<PreviewOut> {
    const r = this.rendered(gif, ops);
    return this.tick({ src: r.uri, width: r.w, height: r.h });
  }

  private add(parent: Gif | null, source: string, title: string, uri: string, w: number, h: number, art: Art): Gif {
    const id = `${source}-${this.nextMade++}`;
    const g: Gif = {
      id, source, title, url: `${source}://${id}`, preview: uri, width: w, height: h, tags: parent?.tags ?? [],
      path: null, parent: parent?.id ?? null, kind: parent?.kind ?? 'gif',
    };
    this.gifs_.set(id, g);
    this.arts.set(id, art);
    this.addedAt.set(id, Date.now());
    return g;
  }

  async edit(gif: string, ops: Op[], o: { copy: boolean; reason?: string }): Promise<Made> {
    const parent = this.known(gif);
    const r = this.rendered(gif, ops);
    const caps = ops.flatMap((x) => (x.op === 'caption' ? [x.top, x.bottom] : [])).filter(Boolean).join(' ');
    const g = this.add(parent, 'edit', `${parent.title} ${caps}`.trim(), r.uri, r.w, r.h, this.arts.get(gif) ?? artFor(gif));
    // An edited copy keeps the look of its parent; the stored art lets it be edited again.
    this.record('edit', g.id, null, null, o.reason ?? 'edited', { parent: gif, ops });
    if (o.copy) { this.record('copy', g.id, null, null, o.reason ?? 'edited', { tool: 'mock' }); this.clipboard = g.id; }
    return this.tick({ gif: g, path: `/mock/cache/${g.id}.${g.kind === 'image' ? 'png' : 'gif'}`, copied: o.copy, note: null });
  }

  async templates(): Promise<Template[]> {
    return this.tick(TEMPLATES);
  }

  async meme(template: string, o: { top?: string; bottom?: string; copy: boolean; reason?: string }): Promise<Made> {
    const t = TEMPLATES.find((x) => x.id === template);
    if (!t) throw new Error(`no template ${template}`);
    const base = this.rank(t.query ?? t.id)[0] ?? this.known('a1');
    const top = o.top ?? t.top ?? undefined;
    const bottom = o.bottom ?? t.bottom ?? undefined;
    const art = this.arts.get(base.id) ?? artFor(base.id);
    const g = this.add(base, 'meme', t.name ?? t.id, svgUri(art, { w: base.width, h: base.height, top, bottom }), base.width, base.height, art);
    this.record('meme', g.id, null, null, o.reason ?? 'made a meme', { template });
    if (o.copy) { this.record('copy', g.id, null, null, o.reason ?? 'made a meme', { tool: 'mock' }); this.clipboard = g.id; }
    return this.tick({ gif: g, path: `/mock/cache/${g.id}.gif`, copied: o.copy, note: null });
  }

  async generate(prompt: string, o: { generator?: string; enhance: boolean; copy: boolean; reason?: string }): Promise<Made> {
    if (!prompt.trim()) throw new Error('give a prompt');
    const gen = o.generator ?? 'pollinations';
    const cost = gen === 'openai-images' ? 0.04 : 0;
    const used = o.enhance ? `${prompt.trim()}, looping reaction GIF, vivid colours` : prompt.trim();
    const art = artFor(used);
    const g = this.add(null, 'generated', prompt.trim(), svgUri(art, { w: 320, h: 240 }), 320, 240, art);
    this.ledger.push({ ts: Date.now(), resource: 'image', provider: gen, units: 1, cost, note: used });
    if (o.enhance) this.ledger.push({ ts: Date.now(), resource: 'tokens', provider: 'anthropic', units: 120, cost: 0.0005, note: 'prompt rewrite' });
    this.record('generate', g.id, null, null, o.reason ?? 'generated because nothing found fit', { generator: gen });
    if (o.copy) { this.record('copy', g.id, null, null, o.reason ?? 'generated', { tool: 'mock' }); this.clipboard = g.id; }
    return this.tick({ gif: g, path: `/mock/cache/${g.id}.gif`, copied: o.copy, note: null });
  }

  async history(kind?: string, find?: string): Promise<GifEvent[]> {
    const words = (find ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const ev = this.events.filter((e) => {
      if (kind && e.kind !== kind) return false;
      if (!words.length) return true;
      const g = e.gif ? this.gifs_.get(e.gif) : undefined;
      const hay = [e.kind, e.reason, e.query ?? '', e.gif ?? '', e.via ?? '', g?.title ?? '', ...(g?.tags ?? [])].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => b.ts - a.ts || b.id - a.id);
    return this.tick(ev);
  }

  async undo(reason = 'undid the last step'): Promise<GifEvent | null> {
    let idx = -1;
    for (let i = this.events.length - 1; i >= 0; i--) {
      if (this.events[i].kind !== 'undo') { idx = i; break; }
    }
    if (idx < 0) return this.tick(null);
    const [removed] = this.events.splice(idx, 1);
    this.rebuildFavs();
    this.record('undo', removed.gif, removed.query, null, reason, { undid: removed.id, kind: removed.kind, reason: removed.reason });
    return this.tick(removed);
  }

  private rebuildFavs() {
    this.favs.clear();
    for (const e of [...this.events].sort((a, b) => a.id - b.id)) {
      if (e.kind === 'favorite' && e.gif) this.favs.add(e.gif);
      else if (e.kind === 'unfavorite' && e.gif) this.favs.delete(e.gif);
    }
  }

  async gifs(ids: string[]): Promise<Gif[]> {
    return this.tick(ids.flatMap((i) => (this.gifs_.has(i) ? [this.gifs_.get(i)!] : [])));
  }

  async taste(): Promise<Profile> {
    return this.tick(this.profile());
  }

  async lab(): Promise<LabRow[]> {
    const rows: LabRow[] = [...this.variants.values()].flatMap((v) => {
      const searched = this.events.filter((e) => e.kind === 'search' && e.via === v.id).length;
      const picked = this.events.filter((e) => e.kind === 'pick' && e.via === v.id).length;
      return searched || picked ? [{ variant: v.id, text: v.text, how: v.how, parent_query: v.parent_query, searched, picked }] : [];
    });
    return this.tick(rows.sort((a, b) => b.picked - a.picked || b.searched - a.searched));
  }

  async spend(): Promise<LedgerRow[]> {
    return this.tick(this.ledger);
  }

  async doctor(): Promise<Check[]> {
    const ready = (name: string) => !!this.env[name];
    return this.tick<Check[]>([
      { level: 'ok', what: 'provider openverse', msg: 'ready, free' },
      ready('GIPHY_API_KEY')
        ? { level: 'ok', what: 'provider giphy', msg: 'ready, free' }
        : { level: 'warn', what: 'provider giphy', msg: 'skipped: needs GIPHY_API_KEY (set the variable to enable)' },
      ready('GIFBOX_FOLDER')
        ? { level: 'ok', what: 'provider local', msg: 'ready, free' }
        : { level: 'warn', what: 'provider local', msg: 'folder ~/Pictures/gifs does not exist yet; nothing to search' },
      ready('TENOR_API_KEY')
        ? { level: 'ok', what: 'provider tenor', msg: 'ready, free' }
        : { level: 'warn', what: 'provider tenor', msg: 'skipped: needs TENOR_API_KEY (set the variable to enable)' },
      ready('ANTHROPIC_API_KEY')
        ? { level: 'ok', what: 'ai anthropic', msg: 'ready' }
        : { level: 'warn', what: 'ai anthropic', msg: 'skipped: needs ANTHROPIC_API_KEY' },
      ready('GIFBOX_AI_KEY')
        ? { level: 'ok', what: 'ai openai-compatible', msg: 'ready' }
        : { level: 'warn', what: 'ai openai-compatible', msg: 'skipped: needs GIFBOX_AI_KEY' },
      { level: 'ok', what: 'generator pollinations', msg: 'ready, free' },
      ready('OPENAI_API_KEY')
        ? { level: 'ok', what: 'generator openai-images', msg: 'ready' }
        : { level: 'warn', what: 'generator openai-images', msg: 'skipped: needs OPENAI_API_KEY' },
      { level: 'ok', what: 'clipboard', msg: 'mock bridge: copies are pretend' },
    ]);
  }

  async defs(): Promise<Defs> {
    const config = '~/.config/gifbox';
    return this.tick<Defs>({
      config,
      data: '~/.local/share/gifbox',
      folders: ['providers.d', 'ai.d', 'generators.d', 'templates.d'].map((name) => ({ name, path: `${config}/${name}` })),
      providers: [
        { id: 'openverse', name: 'Openverse pictures', free: true, enabled: true },
        { id: 'giphy', name: 'Giphy', free: true, enabled: true },
        { id: 'local', name: 'My folder', free: true, enabled: true },
        { id: 'tenor', name: 'Tenor', free: true, enabled: true },
      ],
      ais: [
        { id: 'anthropic', free: false, enabled: true },
        { id: 'openai-compatible', free: false, enabled: true },
      ],
      generators: [
        { id: 'pollinations', free: true, enabled: true, cost_per_call: 0 },
        { id: 'openai-images', free: false, enabled: true, cost_per_call: 0.04 },
      ],
      templates: TEMPLATES,
      env: { ...this.env },
    });
  }

  async saveEnv(entries: EnvEntry[]): Promise<void> {
    for (const e of entries) {
      if (!(e.name in this.env) || !e.value.trim()) continue;
      this.env[e.name] = true;
      if (e.name === 'GIFBOX_FOLDER') this.folderPath = e.value.trim();
      if (e.name === 'GIFBOX_HOTKEY') this.hotkey = e.value.trim();
    }
    return this.tick(undefined);
  }

  async clearEnv(names: string[]): Promise<void> {
    for (const n of names) {
      if (n in this.env) this.env[n] = false;
      if (n === 'GIFBOX_FOLDER') this.folderPath = null;
      if (n === 'GIFBOX_HOTKEY') this.hotkey = 'CommandOrControl+Shift+G';
    }
    return this.tick(undefined);
  }

  async prepareFolder(path?: string): Promise<{ path: string }> {
    const chosen = path?.trim() || this.folderPath || '~/Pictures/gifs';
    this.folderPath = chosen;
    this.env['GIFBOX_FOLDER'] = true;
    return this.tick({ path: chosen });
  }

  async reloadHotkey(): Promise<string> {
    return this.tick(this.hotkey);
  }

  src(g: Gif): string {
    return g.preview;
  }
  async openFolder(): Promise<void> {}
  async hide(): Promise<void> {}
  async onSummon(): Promise<() => void> {
    return () => {};
  }
}
