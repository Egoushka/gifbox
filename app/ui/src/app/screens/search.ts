import { Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { Hub } from '../hub';
import { GifCard } from '../ui/gif-card';
import { Icon } from '../ui/icon';

@Component({
  selector: 'gb-search',
  imports: [GifCard, Icon],
  host: { '(document:keydown)': 'keys($event)' },
  template: `
    <header class="top">
      <div class="field">
        <gb-icon name="search" />
        <input #box data-testid="query" type="text" autocomplete="off" spellcheck="false"
          placeholder="Search for a feeling, a joke, a reaction" aria-label="Search GIFs"
          [value]="hub.query()" (input)="hub.typed(box.value)" (keydown)="inputKeys($event)" />
        @if (hub.busy()) { <span class="spin" aria-label="Searching"></span> }
      </div>
      <div class="row">
        <button type="button" class="btn" (click)="hub.surprise()"><gb-icon name="shuffle" /> Surprise me</button>
        <button type="button" class="btn" (click)="hub.fresh()"><gb-icon name="bolt" /> Fresh</button>
        <button type="button" class="btn" (click)="hub.favourites()"><gb-icon name="star" /> Favourites</button>
        <button type="button" class="btn" [disabled]="!hub.shown()" (click)="hub.loadIdeas()"><gb-icon name="bulb" /> Other ideas</button>
      </div>
    </header>

    @if (hub.ideas().length) {
      <div class="chips" data-testid="ideas" aria-label="Other ways to ask">
        @for (v of hub.ideas(); track v.id) {
          <button type="button" class="chip" [class.on]="hub.via() === v.id" (click)="hub.search(v.text, { via: v.id })"
            [title]="v.how">{{ v.text }}</button>
        }
      </div>
    }

    @if (hub.error(); as e) { <p class="err" role="alert">{{ e }}</p> }

    @if (hub.out(); as out) {
      @if (out.skipped.length) {
        <div class="skipped" data-testid="skipped">
          <gb-icon name="alert" />
          <span>
            Not searched:
            @for (s of out.skipped; track s.provider) {
              <b>{{ s.provider }}</b> ({{ s.reason }})@if ($last) {.} @else {, }
            }
            Everything else was searched.
          </span>
          <button type="button" class="link" (click)="hub.go('settings')" data-testid="skipped-setup">Open Settings</button>
        </div>
      }
      @if (out.hits.length) {
        <section class="grid" data-testid="results">
          @for (h of out.hits; track h.id; let i = $index) {
            <gb-card [gif]="h" [index]="i" [selected]="i === hub.sel()" [fav]="hub.favs().has(h.id)"
              (use)="hub.copy(h, i)" (favourite)="hub.toggleFav(h)" (edit)="hub.edit(h)" (skip)="hub.skip(h)" />
          }
        </section>
      } @else if (!hub.busy()) {
        <div class="empty-state" data-testid="empty-results">
          <p class="empty">Nothing found{{ hub.shown() ? ' for "' + hub.shown() + '"' : '' }}.</p>
          <div class="row center">
            <button type="button" class="btn" (click)="hub.go('generate')"><gb-icon name="generate" /> Generate it instead</button>
            <button type="button" class="btn" (click)="hub.favourites()"><gb-icon name="star" /> Check favourites</button>
          </div>
        </div>
      }
    } @else {
      <div class="hello" data-testid="hello">
        <p class="eyebrow">The GIF you mean, on demand</p>
        <h1>What should it say?</h1>
        <p>Type, press <kbd>Enter</kbd> and the best match is on your clipboard. <kbd>Alt</kbd>+<kbd>1</kbd> to <kbd>9</kbd> picks another; <kbd>Esc</kbd> hides this window. Press <kbd>⌘K</kbd> to jump anywhere.</p>
        @if (recent().length) {
          <div class="recent" data-testid="recent">
            <span class="muted">Recent</span>
            @for (q of recent(); track q) {
              <button type="button" class="chip" (click)="pickRecent(q)">{{ q }}</button>
            }
          </div>
        }
      </div>

      @if (hub.pendingChecks().length) {
        <section class="setup-banner" data-testid="setup-banner">
          <span class="banner-icon"><gb-icon name="alert" /></span>
          <div>
            <b>{{ hub.pendingChecks().length }} things to finish setup</b>
            <p>Add keys for sources and AI, choose your local GIF folder, or check what is installed. No config files needed.</p>
          </div>
          <button type="button" class="btn primary" (click)="hub.go('settings')">Open setup</button>
        </section>
      }

      <section class="launchpad" aria-label="Things to do next">
        <button type="button" class="launch" data-testid="launch-generate" (click)="hub.go('generate')">
          <span class="launch-icon"><gb-icon name="generate" /></span>
          <b>Generate a GIF</b>
          <small>Describe something that does not exist yet and make it.</small>
        </button>
        <button type="button" class="launch" data-testid="launch-editor" (click)="hub.go('editor')">
          <span class="launch-icon"><gb-icon name="editor" /></span>
          <b>Edit or meme</b>
          <small>Captions, speed, reverse, boomerang or a ready template.</small>
        </button>
        <button type="button" class="launch" data-testid="launch-history" (click)="hub.go('history')">
          <span class="launch-icon"><gb-icon name="history" /></span>
          <b>Pick up where you left off</b>
          <small>Search your history, reuse a GIF or undo the last step.</small>
        </button>
        <button type="button" class="launch" data-testid="launch-settings" (click)="hub.go('settings')">
          <span class="launch-icon"><gb-icon name="settings" /></span>
          <b>Set up gifbox</b>
          <small>{{ hub.pendingChecks().length ? hub.pendingChecks().length + ' checks need attention.' : 'Everything is ready. Review keys and sources.' }}</small>
        </button>
      </section>
    }
  `,
})
export class Search {
  protected readonly hub = inject(Hub);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');
  protected readonly recent = signal<string[]>([]);

  constructor() {
    effect(() => {
      this.hub.focusSearch();
      queueMicrotask(() => this.box().nativeElement.focus());
    });
    this.hub.bridge.history('search').then((events) => {
      const seen = new Set<string>();
      const queries: string[] = [];
      for (const e of events) {
        const q = e.query?.trim();
        if (!q || seen.has(q.toLowerCase())) continue;
        seen.add(q.toLowerCase());
        queries.push(q);
        if (queries.length >= 6) break;
      }
      this.recent.set(queries);
    }, () => {});
  }

  protected pickRecent(q: string) {
    this.hub.query.set(q);
    void this.hub.search(q);
  }

  private pickAt(i: number) {
    const h = this.hub.hits()[i];
    if (h) void this.hub.copy(h, i);
  }

  protected inputKeys(e: KeyboardEvent) {
    const n = this.hub.hits().length;
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = this.hub.query().trim();
      if (!q) return;
      if (q === this.hub.shown() && n) this.pickAt(this.hub.sel());
      else void this.hub.search(q, { copyTop: true });
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.hub.sel.set(Math.min(this.hub.sel() + 1, n - 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.hub.sel.set(Math.max(this.hub.sel() - 1, 0));
    }
  }

  /** Digits pick the n-th result when no text field has the focus, or with Alt held anywhere. */
  protected keys(e: KeyboardEvent) {
    if (!/^[1-9]$/.test(e.key) && !/^Digit[1-9]$/.test(e.code)) return;
    const typing = (e.target as HTMLElement | null)?.matches?.('input, textarea, select');
    if (typing && !e.altKey) return;
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    this.pickAt(Number(e.code.startsWith('Digit') ? e.code.slice(5) : e.key) - 1);
  }
}
