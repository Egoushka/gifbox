import { Component, computed, inject, signal } from '@angular/core';
import { Gif, GifEvent } from '../bridge/types';
import { Hub, message } from '../hub';

@Component({
  selector: 'gb-history',
  template: `
    <header class="head">
      <h1>History</h1>
      <select aria-label="Filter by kind" (change)="load($any($event.target).value)">
        <option value="">Everything</option>
        @for (k of kinds(); track k) { <option [value]="k">{{ k }}</option> }
      </select>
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
            <time [attr.datetime]="iso(e.ts)" [title]="iso(e.ts)">{{ when(e.ts) }}</time>
          </li>
        }
      </ol>
    } @else if (loaded()) {
      <p class="empty">Nothing here yet. Everything you search, pick, copy or skip is written down with its reason.</p>
    }
  `,
})
export class History {
  protected readonly hub = inject(Hub);
  protected readonly events = signal<GifEvent[]>([]);
  protected readonly thumbs = signal<Map<string, Gif>>(new Map());
  protected readonly err = signal<string | null>(null);
  protected readonly loaded = signal(false);
  private readonly everKinds = signal<string[]>([]);
  protected readonly kinds = computed(() => this.everKinds());

  constructor() {
    void this.load('');
  }

  protected async load(kind: string) {
    try {
      const ev = await this.hub.bridge.history(kind || undefined);
      this.events.set(ev);
      if (!kind) this.everKinds.set([...new Set(ev.map((e) => e.kind))].sort());
      const ids = [...new Set(ev.flatMap((e) => (e.gif ? [e.gif] : [])))];
      const gifs = ids.length ? await this.hub.bridge.gifs(ids) : [];
      this.thumbs.set(new Map(gifs.map((g) => [g.id, g])));
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.loaded.set(true);
    }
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
