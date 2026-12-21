import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Hub } from '../hub';
import { GifCard } from '../ui/gif-card';
import { Icon } from '../ui/icon';

type KindFilter = 'all' | 'gif' | 'image';

@Component({
  selector: 'gb-search',
  imports: [GifCard, Icon],
  host: { '(document:keydown)': 'keys($event)' },
  template: `
    <header class="top">
      <div class="field">
        <gb-icon name="search" />
        <input #box data-testid="query" type="text" autocomplete="off" spellcheck="false"
          placeholder="Search GIFs, pictures, reactions, feelings" aria-label="Search GIFs and pictures"
          [value]="hub.query()" (input)="hub.typed(box.value)" (keydown)="inputKeys($event)" />
        @if (hub.busy()) { <span class="spin" aria-label="Searching"></span> }
      </div>
      <div class="quick">
        <button type="button" class="quick-btn" (click)="hub.surprise()"><gb-icon name="shuffle" /> Surprise me</button>
        <button type="button" class="quick-btn" (click)="hub.fresh()"><gb-icon name="bolt" /> Fresh</button>
        <button type="button" class="quick-btn" (click)="hub.go('library')"><gb-icon name="library" /> Library</button>
        <button type="button" class="quick-btn" [disabled]="!hub.shown()" (click)="hub.loadIdeas()"><gb-icon name="bulb" /> Other ideas</button>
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
      @if (out.hits.length) {
        <div class="result-bar">
          <div class="seg filter" role="tablist" aria-label="Result type">
            <button type="button" role="tab" [class.on]="kind() === 'all'" (click)="kind.set('all')" data-testid="filter-all">
              All {{ out.hits.length }}
            </button>
            <button type="button" role="tab" [class.on]="kind() === 'gif'" (click)="kind.set('gif')" data-testid="filter-gif">
              GIFs {{ gifCount() }}
            </button>
            <button type="button" role="tab" [class.on]="kind() === 'image'" (click)="kind.set('image')" data-testid="filter-image">
              Pictures {{ imageCount() }}
            </button>
          </div>
          <div class="result-end">
            <span class="muted result-count">{{ filtered().length }} shown</span>
            <button type="button" class="btn primary small" data-testid="copy-selected" [disabled]="!filtered().length" (click)="copySelected()">
              <gb-icon name="copy" /> Copy selected
            </button>
          </div>
        </div>
        <section class="grid" [class.sparse]="filtered().length <= 3" [class.single]="filtered().length === 1" data-testid="results">
          @for (row of filtered(); track row.h.id) {
            <gb-card [gif]="row.h" [index]="row.i" [selected]="row.i === hub.sel()" [fav]="hub.favs().has(row.h.id)"
              (use)="hub.copy(row.h, row.i)" (favourite)="hub.toggleFav(row.h)" (edit)="hub.edit(row.h)" (skip)="hub.skip(row.h)" />
          }
        </section>
        @if (!filtered().length) {
          <div class="empty-state" data-testid="filter-empty">
            <p class="empty">No {{ kind() === 'image' ? 'pictures' : 'GIFs' }} in these results.</p>
            <button type="button" class="btn" (click)="kind.set('all')">Show all</button>
          </div>
        }
      } @else if (!hub.busy()) {
        <div class="empty-state" data-testid="empty-results">
          <p class="empty">Nothing found{{ hub.shown() ? ' for "' + hub.shown() + '"' : '' }}.</p>
          <div class="row center">
            <button type="button" class="btn" (click)="hub.go('generate')"><gb-icon name="generate" /> Generate it instead</button>
            <button type="button" class="btn" (click)="hub.go('library')"><gb-icon name="library" /> Check your library</button>
          </div>
        </div>
      }
      @if (out.skipped.length && !hub.isIgnored('skipped')) {
        <div class="skipped" data-testid="skipped">
          <gb-icon name="alert" />
          <span>
            @for (s of out.skipped; track s.provider) {
              {{ s.provider }} results are off — add its key in Settings ({{ keyName(s.reason) }}).
            }
          </span>
          <button type="button" class="link" (click)="hub.go('settings')" data-testid="skipped-setup">Settings</button>
          <button type="button" class="btn subtle small" (click)="hub.dismissNotice('skipped')" data-testid="dismiss-skipped">
            Hide forever
          </button>
        </div>
      }
    } @else {
      <div class="landing" data-testid="hello">
        <section class="hero">
          <p class="kicker">Personal meme desk</p>
          <h1>What should it <em>say?</em></h1>
          <p class="hero-copy">Search GIFs and pictures, press <kbd>Enter</kbd> and the best match is on your clipboard. <kbd>Alt</kbd>+<kbd>1</kbd> to <kbd>9</kbd> picks another; <kbd>Esc</kbd> hides this window. Press <kbd>Cmd</kbd>+<kbd>K</kbd> to jump anywhere.</p>
          @if (recent().length) {
            <div class="recent" data-testid="recent">
              <span class="muted">Recent</span>
              @for (q of recent(); track q) {
                <button type="button" class="chip" (click)="pickRecent(q)">{{ q }}</button>
              }
            </div>
          }
        </section>

        <aside class="landing-side">
          @if (hub.pendingChecks().length && !hub.isIgnored('setup')) {
            <section class="setup-banner" data-testid="setup-banner">
              <span class="banner-icon"><gb-icon name="alert" /></span>
              <div>
                <b>{{ hub.pendingChecks().length }} things to finish setup</b>
                <p>Add keys for sources and AI, choose your local GIF folder, or check what is installed. No config files needed. Pictures from Openverse work right away.</p>
              </div>
              <div class="banner-actions">
                <button type="button" class="btn primary" (click)="hub.go('settings')">Open setup</button>
                <button type="button" class="btn subtle" (click)="hub.dismissNotice('setup')" data-testid="dismiss-setup">
                  Hide forever
                </button>
              </div>
            </section>
          }

          <section class="launchpad" aria-label="Things to do next">
            <button type="button" class="launch" data-testid="launch-library" (click)="hub.go('library')">
              <span class="launch-icon"><gb-icon name="library" /></span>
              <b>Your library</b>
              <small>Saved favourites, things you made, collections and export.</small>
            </button>
            <button type="button" class="launch" data-testid="launch-remix" (click)="hub.go('remix')">
              <span class="launch-icon"><gb-icon name="remix" /></span>
              <b>Remix from your stuff</b>
              <small>Pick something saved, add a twist and make a new meme.</small>
            </button>
            <button type="button" class="launch" data-testid="launch-editor" (click)="hub.go('editor')">
              <span class="launch-icon"><gb-icon name="editor" /></span>
              <b>Edit or meme</b>
              <small>Captions, rotate, flip, colour, trim, speed or a ready template.</small>
            </button>
            <button type="button" class="launch" data-testid="launch-generate" (click)="hub.go('generate')">
              <span class="launch-icon"><gb-icon name="generate" /></span>
              <b>Generate a new one</b>
              <small>Describe something that does not exist yet and make it.</small>
            </button>
            <button type="button" class="launch" data-testid="launch-settings" (click)="hub.go('settings')">
              <span class="launch-icon"><gb-icon name="settings" /></span>
              <b>Set up memebox</b>
              <small>{{ hub.pendingChecks().length ? hub.pendingChecks().length + ' checks need attention.' : 'Everything is ready. Review keys and sources.' }}</small>
            </button>
          </section>
        </aside>
      </div>
    }
  `,
})
export class Search {
  protected readonly hub = inject(Hub);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');
  protected readonly recent = signal<string[]>([]);
  protected readonly kind = signal<KindFilter>('all');

  protected readonly filtered = computed(() => {
    const out = this.hub.out();
    const k = this.kind();
    if (!out) return [];
    return out.hits
      .map((h, i) => ({ h, i }))
      .filter((row) => k === 'all' || (row.h.kind ?? 'gif') === k);
  });
  protected readonly gifCount = computed(() => (this.hub.out()?.hits ?? []).filter((h) => (h.kind ?? 'gif') === 'gif').length);
  protected readonly imageCount = computed(() => (this.hub.out()?.hits ?? []).filter((h) => h.kind === 'image').length);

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

  protected keyName(reason: string): string {
    return reason.replace(/^needs\s+/i, '');
  }

  private readonly copyTarget = computed(() => {
    const rows = this.filtered();
    return rows.find((row) => row.i === this.hub.sel()) ?? rows[0];
  });

  protected copySelected() {
    const row = this.copyTarget();
    if (row) void this.hub.copy(row.h, row.i);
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
