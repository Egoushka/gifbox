import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Gif, Op, Template } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

@Component({
  selector: 'gb-editor',
  imports: [Icon],
  template: `
    <header class="head">
      <h1>Editor</h1>
      <div class="seg" role="tablist">
        <button type="button" role="tab" [class.on]="mode() === 'gif'" (click)="mode.set('gif')">Edit a GIF</button>
        <button type="button" role="tab" [class.on]="mode() === 'meme'" (click)="mode.set('meme')">Meme template</button>
      </div>
    </header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }

    @if (mode() === 'gif') {
      @if (hub.editing(); as g) {
        <div class="split">
          <div class="stage" data-testid="preview">
            <img [src]="shown()" [alt]="'Preview of ' + g.title" draggable="false" />
            <p class="muted">{{ g.title }} <button type="button" class="link" (click)="hub.editing.set(null)">choose another</button></p>
          </div>
          <form class="panel" (submit)="$event.preventDefault(); make()">
            <label>Top caption <input data-testid="top" type="text" [value]="top()" (input)="top.set($any($event.target).value)" /></label>
            <label>Bottom caption <input data-testid="bottom" type="text" [value]="bottom()" (input)="bottom.set($any($event.target).value)" /></label>
            <label>Speed <output>{{ speed() }}x</output>
              <input type="range" min="0.25" max="4" step="0.25" [value]="speed()" (input)="speed.set(+$any($event.target).value)" />
            </label>
            <label>Width <output>{{ width() ? width() + ' px' : 'as is' }}</output>
              <input type="range" min="0" [max]="g.width || 480" step="10" [value]="width()" (input)="width.set(+$any($event.target).value)" />
            </label>
            <div class="row">
              <label class="check"><input type="checkbox" [checked]="reverse()" (change)="reverse.set($any($event.target).checked)" /> Reverse</label>
              <label class="check"><input type="checkbox" [checked]="boomerang()" (change)="boomerang.set($any($event.target).checked)" /> Boomerang</label>
            </div>
            <button type="submit" class="btn primary" data-testid="make" [disabled]="busy()"><gb-icon name="copy" /> Copy this GIF</button>
          </form>
        </div>
      } @else {
        <p class="lead">Pick a GIF to edit.</p>
        @if (choices().length) {
          <section class="grid small">
            @for (c of choices(); track c.id) {
              <button type="button" class="pick" (click)="hub.editing.set(c)" [attr.aria-label]="'Edit ' + c.title">
                <img [src]="hub.bridge.src(c)" [alt]="c.title" /><span>{{ c.title }}</span>
              </button>
            }
          </section>
        } @else {
          <p class="empty">Search first, then press the pencil on any result. Favourites show up here too.</p>
        }
      }
    } @else {
      <div class="split">
        <div class="stage">
          @if (made(); as m) {
            <img [src]="hub.bridge.src(m.gif)" [alt]="m.gif.title" draggable="false" data-testid="meme-out" />
            <p class="muted">{{ m.copied ? 'Copied.' : 'Saved.' }}</p>
          } @else {
            <p class="lead">Choose a template, write the words, make it.</p>
          }
        </div>
        <form class="panel" (submit)="$event.preventDefault(); makeMeme()">
          <div class="tpl">
            @for (t of templates(); track t.id) {
              <button type="button" class="chip" [class.on]="tpl() === t.id" (click)="choose(t)">{{ t.name || t.id }}</button>
            }
          </div>
          <label>Top <input type="text" [value]="mtop()" (input)="mtop.set($any($event.target).value)" /></label>
          <label>Bottom <input type="text" [value]="mbottom()" (input)="mbottom.set($any($event.target).value)" /></label>
          <button type="submit" class="btn primary" [disabled]="!tpl() || busy()"><gb-icon name="copy" /> Make and copy</button>
        </form>
      </div>
    }
  `,
})
export class Editor {
  protected readonly hub = inject(Hub);
  protected readonly mode = signal<'gif' | 'meme'>('gif');
  protected readonly err = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly top = signal('');
  protected readonly bottom = signal('');
  protected readonly speed = signal(1);
  protected readonly width = signal(0);
  protected readonly reverse = signal(false);
  protected readonly boomerang = signal(false);
  private readonly preview = signal<string | null>(null);

  protected readonly templates = signal<Template[]>([]);
  protected readonly tpl = signal('');
  protected readonly mtop = signal('');
  protected readonly mbottom = signal('');
  protected readonly made = signal<import('../bridge/types').Made | null>(null);
  protected readonly favGifs = signal<Gif[]>([]);

  protected readonly choices = computed(() => {
    const seen = new Set<string>();
    return [...this.hub.hits(), ...this.favGifs()].filter((g) => !seen.has(g.id) && !!seen.add(g.id));
  });
  protected readonly shown = computed(() => this.preview() ?? this.hub.bridge.src(this.hub.editing()!));

  private seq = 0;

  constructor() {
    this.hub.bridge.templates().then((t) => this.templates.set(t), (e) => this.err.set(message(e)));
    this.hub.bridge.favorites().then((g) => this.favGifs.set(g), () => {});

    // A new source starts from a clean slate.
    effect(() => {
      this.hub.editing();
      untracked(() => {
        this.top.set('');
        this.bottom.set('');
        this.speed.set(1);
        this.width.set(0);
        this.reverse.set(false);
        this.boomerang.set(false);
        this.preview.set(null);
      });
    });

    // Live preview: render on every change; only the newest answer is shown.
    effect(() => {
      const g = this.hub.editing();
      const ops = this.ops();
      if (!g) return;
      const mine = ++this.seq;
      if (!ops.length) {
        untracked(() => this.preview.set(null));
        return;
      }
      this.hub.bridge.preview(g.id, ops).then(
        (p) => { if (mine === this.seq) this.preview.set(p.src); },
        (e) => { if (mine === this.seq) this.err.set(message(e)); },
      );
    });
  }

  private ops(): Op[] {
    const ops: Op[] = [];
    if (this.top().trim() || this.bottom().trim()) ops.push({ op: 'caption', top: this.top().trim() || null, bottom: this.bottom().trim() || null });
    if (this.speed() !== 1) ops.push({ op: 'speed', factor: this.speed() });
    if (this.reverse()) ops.push({ op: 'reverse' });
    if (this.boomerang()) ops.push({ op: 'boomerang' });
    if (this.width() > 0) ops.push({ op: 'width', px: this.width() });
    return ops;
  }

  protected async make() {
    const g = this.hub.editing();
    if (!g) return;
    this.busy.set(true);
    this.err.set(null);
    try {
      const ops = this.ops();
      const m = ops.length
        ? await this.hub.bridge.edit(g.id, ops, { copy: true, reason: 'edited in the editor' })
        : await this.hub.bridge.pick(g.id, { copy: true, reason: 'copied from the editor' });
      this.hub.announce(m);
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected choose(t: Template) {
    this.tpl.set(t.id);
    this.mtop.set(t.top ?? '');
    this.mbottom.set(t.bottom ?? '');
  }

  protected async makeMeme() {
    this.busy.set(true);
    this.err.set(null);
    try {
      const m = await this.hub.bridge.meme(this.tpl(), { top: this.mtop(), bottom: this.mbottom(), copy: true, reason: 'made a meme in the editor' });
      this.made.set(m);
      this.hub.announce(m);
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
