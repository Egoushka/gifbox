import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { LabRow, LibraryItem, Made, Op } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

interface Recipe {
  id: string;
  name: string;
  hint: string;
}

const RECIPES: Recipe[] = [
  { id: 'caption', name: 'Caption it', hint: 'Add words at the top or bottom.' },
  { id: 'speed', name: 'Speed it up', hint: 'Play the animation 1.5 times faster.' },
  { id: 'reverse', name: 'Play it backwards', hint: 'Reverse the frames.' },
  { id: 'mirror', name: 'Mirror it', hint: 'Flip left to right.' },
  { id: 'pop', name: 'Pop the colours', hint: 'A little brighter, sharper and richer.' },
];

@Component({
  selector: 'gb-remix',
  imports: [Icon],
  template: `
    <header class="head">
      <div>
        <h1>Remix</h1>
        <p class="lead">Pick something from your library, add a twist, and make a new meme. Everything you make is saved to your library.</p>
      </div>
    </header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }

    @if (loaded() && !items().length) {
      <div class="empty-state" data-testid="remix-empty">
        <p class="empty">Remixes start from things you saved or made. Find something and star it, or open the editor first.</p>
        <div class="row center">
          <button type="button" class="btn" (click)="hub.go('search')"><gb-icon name="search" /> Find something</button>
          <button type="button" class="btn" (click)="hub.go('editor')"><gb-icon name="editor" /> Open Editor</button>
        </div>
      </div>
    } @else if (items().length) {
      <section class="remix-layout" data-testid="remix">
        <div class="panel remix-sources">
          <div class="step-head">
            <span class="step-num">1</span>
            <div><b>Pick a source</b><small>From your saved, made and collected items.</small></div>
          </div>
          <div class="pick-grid">
            @for (item of items(); track item.id) {
              <button type="button" class="pick remix-pick" [class.on]="source()?.id === item.id"
                data-testid="remix-source" [attr.data-id]="item.id" (click)="pickSource(item)">
                <img [src]="hub.bridge.src(item)" [alt]="item.title || 'untitled'" />
                <span>{{ item.title || 'untitled' }} <em>{{ item.kind === 'image' ? 'Picture' : 'GIF' }}</em></span>
              </button>
            }
          </div>
        </div>

        <div class="remix-work">
          @if (source(); as src) {
            <section class="panel" data-testid="remix-source-panel">
              <div class="step-head">
                <span class="step-num">2</span>
                <div><b>Choose a twist</b><small>Starting from "{{ src.title || src.id }}".</small></div>
              </div>
              <div class="recipe-grid" data-testid="remix-recipes">
                @for (r of availableRecipes(); track r.id) {
                  <button type="button" class="recipe" [class.on]="recipe() === r.id"
                    [attr.data-testid]="'remix-recipe-' + r.id" (click)="recipe.set(r.id)">
                    <b>{{ r.name }}</b><small>{{ r.hint }}</small>
                  </button>
                }
              </div>
              @if (recipe() === 'caption') {
                <label>Top caption
                  <input data-testid="remix-top" type="text" [value]="top()" (input)="top.set($any($event.target).value)" />
                </label>
                <label>Bottom caption
                  <input data-testid="remix-bottom" type="text" [value]="bottom()" (input)="bottom.set($any($event.target).value)" />
                </label>
              }
              <div class="step-head">
                <span class="step-num">3</span>
                <div><b>Make it</b><small>The new meme lands in your library and is copied to the clipboard.</small></div>
              </div>
              <div class="row">
                <button type="button" class="btn primary" data-testid="remix-make" [disabled]="busy()" (click)="make()">
                  <gb-icon name="remix" /> {{ busy() ? 'Making…' : 'Make remix' }}
                </button>
                <button type="button" class="btn" (click)="hub.edit(src)"><gb-icon name="editor" /> Open in editor</button>
              </div>
            </section>
          }

          @if (made(); as m) {
            <section class="stage remix-result" data-testid="remix-result">
              <img [src]="hub.bridge.src(m.gif)" [alt]="m.gif.title || 'remix result'" draggable="false" />
              <p class="muted">{{ m.gif.title || 'Your remix' }}</p>
              <div class="stage-actions">
                <button type="button" class="btn primary" (click)="hub.copyItem(m.gif, 'copied remix result')">
                  <gb-icon name="copy" /> Copy again
                </button>
                <button type="button" class="btn" (click)="hub.edit(m.gif)"><gb-icon name="editor" /> Tweak in editor</button>
                <button type="button" class="btn" (click)="hub.exportItem(m.gif)"><gb-icon name="download" /> Export</button>
              </div>
            </section>
          }
        </div>
      </section>
    }

    @if (stats().length) {
      <details class="lab-details" data-testid="lab-stats">
        <summary>Search phrasings that worked before</summary>
        <p class="muted">Each phrase you tried through "Other ideas", and whether it led to a pick.</p>
        <div class="lab" data-testid="lab">
          @for (r of stats(); track r.variant) {
            <article class="lab-row">
              <div class="lab-t"><b>{{ r.text }}</b><small>from "{{ r.parent_query }}"</small></div>
              <div class="lab-b">
                <span class="bar"><i [style.width.%]="pct(r.searched)"></i></span>
                <span class="num">{{ r.searched }} searched</span>
                <span class="bar"><i class="good" [style.width.%]="pct(r.picked)"></i></span>
                <span class="num">{{ r.picked }} picked</span>
              </div>
            </article>
          }
        </div>
      </details>
    }
  `,
})
export class Remix {
  protected readonly hub = inject(Hub);
  protected readonly recipes = RECIPES;
  protected readonly items = signal<LibraryItem[]>([]);
  protected readonly source = signal<LibraryItem | null>(null);
  protected readonly recipe = signal('caption');
  protected readonly availableRecipes = computed(() => {
    const image = this.source()?.kind === 'image';
    return image ? RECIPES.filter((r) => r.id !== 'speed' && r.id !== 'reverse') : RECIPES;
  });
  protected readonly top = signal('');
  protected readonly bottom = signal('');
  protected readonly made = signal<Made | null>(null);
  protected readonly stats = signal<LabRow[]>([]);
  protected readonly err = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  private readonly max = computed(() => Math.max(...this.stats().map((r) => Math.max(r.searched, r.picked)), 0));
  private lastVersion = 0;

  constructor() {
    this.lastVersion = this.hub.libraryVersion();
    void this.reload();
    effect(() => {
      const v = this.hub.libraryVersion();
      untracked(() => {
        if (v !== this.lastVersion) {
          this.lastVersion = v;
          void this.reload();
        }
      });
    });
  }

  protected async reload() {
    try {
      const [items, stats] = await Promise.all([this.hub.bridge.library(), this.hub.bridge.lab()]);
      this.items.set(items);
      this.stats.set(stats);
      const current = this.source();
      if (!current || !items.some((x) => x.id === current.id)) {
        this.source.set(items[0] ?? null);
      }
      this.loaded.set(true);
    } catch (e) {
      this.err.set(message(e));
      this.loaded.set(true);
    }
  }

  protected pickSource(item: LibraryItem) {
    this.source.set(item);
    if (item.kind === 'image' && (this.recipe() === 'speed' || this.recipe() === 'reverse')) {
      this.recipe.set('caption');
    }
    this.made.set(null);
  }

  protected pct(n: number) {
    return this.max() > 0 && n > 0 ? Math.max(3, (n / this.max()) * 100) : 0;
  }

  private ops(): Op[] {
    switch (this.recipe()) {
      case 'caption': {
        const t = this.top().trim();
        const b = this.bottom().trim();
        if (!t && !b) throw new Error('Add a top or bottom caption first.');
        return [{ op: 'caption', top: t || null, bottom: b || null }];
      }
      case 'speed':
        return [{ op: 'speed', factor: 1.5 }];
      case 'reverse':
        return [{ op: 'reverse' }];
      case 'mirror':
        return [{ op: 'flip', horizontal: true }];
      case 'pop':
        return [{ op: 'adjust', brightness: 1.08, contrast: 1.15, saturation: 1.25 }];
      default:
        return [];
    }
  }

  protected async make() {
    const src = this.source();
    if (!src) return;
    this.busy.set(true);
    this.err.set(null);
    try {
      const ops = this.ops();
      const label = this.recipes.find((r) => r.id === this.recipe())?.name.toLowerCase() ?? this.recipe();
      const m = await this.hub.bridge.edit(src.id, ops, { copy: true, reason: `remixed "${label}" from "${src.title}"` });
      this.made.set(m);
      this.hub.announce(m);
      await this.reload();
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
