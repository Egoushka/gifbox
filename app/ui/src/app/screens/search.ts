import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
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
            Set the variable to add it. Everything else was searched.
          </span>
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
        <p class="empty">Nothing found{{ hub.shown() ? ' for "' + hub.shown() + '"' : '' }}. Try other ideas, or a simpler word.</p>
      }
    } @else {
      <div class="hello">
        <h1>What should it say?</h1>
        <p>Type, press <kbd>Enter</kbd> and the best match is on your clipboard. <kbd>Alt</kbd>+<kbd>1</kbd> to <kbd>9</kbd> picks another; <kbd>Esc</kbd> hides this window.</p>
      </div>
    }
  `,
})
export class Search {
  protected readonly hub = inject(Hub);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  constructor() {
    effect(() => {
      this.hub.focusSearch();
      queueMicrotask(() => this.box().nativeElement.focus());
    });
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
