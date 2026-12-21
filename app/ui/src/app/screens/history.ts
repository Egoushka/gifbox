import { Component, computed, inject, signal } from '@angular/core';
import { Gif, GifEvent } from '../bridge/types';
import { Hub, message } from '../hub';

@Component({
  selector: 'gb-history',
  template: `
    <header class="head">
      <h1>History</h1>
      <div class="row">
        <input type="search" data-testid="history-find" placeholder="Find in history" aria-label="Find in history"
          [value]="find()" (input)="find.set($any($event.target).value); reload()" />
        <select aria-label="Filter by kind" (change)="kind.set($any($event.target).value); reload()">
          <option value="">Everything</option>
          @for (k of kinds(); track k) { <option [value]="k">{{ k }}</option> }
        </select>
        <button type="button" class="btn" data-testid="undo" [disabled]="!events().length" (click)="undo()">Undo last</button>
      </div>
    </header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }
    @if (events().length) {
      <ol class="log" data-testid="events">
        @for (e of events(); track e.id) {
          <li>
            <span class="kind k-{{ e.kind }}">{{ e.kind }}</span>
            @if (e.gif && thumbs().get(e.gif); as g) { <img class="th" [src]="hub.bridge.src(g)" [alt]="g.title" /> }
            <span class="what">
              <b>{{ label(e) }}</b>
              <small>{{ e.reason }}@if (e.query) { &middot; for "{{ e.query }}" }</small>
            </span>
            <span class="end">
              @if (e.gif && thumbs().get(e.gif); as g) {
                <button type="button" class="btn use" data-testid="reuse" (click)="reuse(g)">Use again</button>
              }
              <time [attr.datetime]="iso(e.ts)" [title]="iso(e.ts)">{{ when(e.ts) }}</time>
            </span>
          </li>
        }
      </ol>
    } @else if (loaded()) {
      <p class="empty">{{ find().trim() ? 'Nothing in history matches.' : 'Nothing here yet. Everything you search, pick, copy or skip is written down with its reason.' }}</p>
    }
  `,
})
export class History {
  protected readonly hub = inject(Hub);
  protected readonly events = signal<GifEvent[]>([]);
  protected readonly thumbs = signal<Map<string, Gif>>(new Map());
  protected readonly err = signal<string | null>(null);
  protected readonly loaded = signal(false);
  protected readonly kind = signal('');
  protected readonly find = signal('');
  private readonly everKinds = signal<string[]>([]);
  protected readonly kinds = computed(() => this.everKinds());
  private seq = 0;

  constructor() {
    void this.reload();
  }

  protected reload() {
    return this.load();
  }

  private async load() {
    const mine = ++this.seq;
    try {
      const kind = this.kind() || undefined;
      const find = this.find().trim() || undefined;
      const ev = await this.hub.bridge.history(kind, find);
      if (mine !== this.seq) return;
      this.events.set(ev);
      if (!kind && !find) this.everKinds.set([...new Set(ev.map((e) => e.kind))].sort());
      const ids = [...new Set(ev.flatMap((e) => (e.gif ? [e.gif] : [])))];
      const gifs = ids.length ? await this.hub.bridge.gifs(ids) : [];
      if (mine !== this.seq) return;
      this.thumbs.set(new Map(gifs.map((g) => [g.id, g])));
      this.err.set(null);
    } catch (e) {
      if (mine === this.seq) this.err.set(message(e));
    } finally {
      if (mine === this.seq) this.loaded.set(true);
    }
  }

  protected async undo() {
    this.err.set(null);
    try {
      const removed = await this.hub.bridge.undo('undid the last step');
      this.hub.say(removed ? `Undid ${removed.kind}: ${removed.reason}` : 'Nothing to undo.', 'note');
      await this.load();
    } catch (e) {
      this.err.set(message(e));
    }
  }

  protected async reuse(g: Gif) {
    await this.hub.reuse(g);
  }

  protected label(e: GifEvent): string {
    const g = e.gif ? this.thumbs().get(e.gif) : undefined;
    return g?.title || e.query || e.gif || e.kind;
  }

  protected iso(ts: number): string {
    return new Date(ts).toISOString();
  }

  protected when(ts: number): string {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
