import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Gif, Op, Template } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

@Component({
  selector: 'gb-editor',
  imports: [Icon],
  template: `
    <header class="head">
      <div>
        <h1>Editor</h1>
        <p class="lead">Captions, rotate, flip, colour, trim, speed and size work on GIFs and still pictures.</p>
      </div>
      <div class="seg" role="tablist">
        <button type="button" role="tab" [class.on]="mode() === 'gif'" (click)="mode.set('gif')">Edit an item</button>
        <button type="button" role="tab" [class.on]="mode() === 'meme'" (click)="mode.set('meme')">Meme template</button>
      </div>
    </header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }

    @if (mode() === 'gif') {
      @if (hub.editing(); as g) {
        <div class="split">
          <div class="stage" data-testid="preview">
            <img [src]="shown()" [alt]="'Preview of ' + (g.title || 'item')" draggable="false" />
            <p class="muted">{{ g.title || 'untitled' }} · {{ g.kind === 'image' ? 'picture' : 'GIF' }}
              <button type="button" class="link" (click)="hub.editing.set(null)">choose another</button></p>
            @if (g.kind === 'image') {
              <p class="hint">Still picture: rotate, flip, colour, captions and resize apply. Animation controls are skipped.</p>
            }
          </div>
          <form class="panel editor-panel" (submit)="$event.preventDefault(); make(true)">
            <div class="control-group">
              <h3>Words</h3>
              <label>Top caption <input data-testid="top" type="text" [value]="top()" (input)="top.set($any($event.target).value)" /></label>
              <label>Bottom caption <input data-testid="bottom" type="text" [value]="bottom()" (input)="bottom.set($any($event.target).value)" /></label>
            </div>

            <div class="control-group">
              <h3>Shape &amp; colour</h3>
              <div class="row align-end">
                <button type="button" class="btn" data-testid="rotate" (click)="rotate.set((rotate() + 90) % 360)">
                  Rotate 90° <output class="chip static">{{ rotate() }}°</output>
                </button>
                <label class="check"><input data-testid="flip-h" type="checkbox" [checked]="flipH()" (change)="flipH.set($any($event.target).checked)" /> Flip horizontal</label>
                <label class="check"><input data-testid="flip-v" type="checkbox" [checked]="flipV()" (change)="flipV.set($any($event.target).checked)" /> Flip vertical</label>
              </div>
              <label>Brightness <output>{{ brightness().toFixed(2) }}x</output>
                <input data-testid="brightness" type="range" min="0.4" max="1.8" step="0.05" [value]="brightness()" (input)="brightness.set(+$any($event.target).value)" />
              </label>
              <label>Contrast <output>{{ contrast().toFixed(2) }}x</output>
                <input data-testid="contrast" type="range" min="0.4" max="1.8" step="0.05" [value]="contrast()" (input)="contrast.set(+$any($event.target).value)" />
              </label>
              <label>Saturation <output>{{ saturation().toFixed(2) }}x</output>
                <input data-testid="saturation" type="range" min="0" max="2" step="0.05" [value]="saturation()" (input)="saturation.set(+$any($event.target).value)" />
              </label>
            </div>

            <div class="control-group">
              <h3>Size{{ g.kind === 'image' ? '' : ' & motion' }}</h3>
              <label>Width <output>{{ width() ? width() + ' px' : 'as is' }}</output>
                <input data-testid="width" type="range" min="0" [max]="g.width || 480" step="10" [value]="width()" (input)="width.set(+$any($event.target).value)" />
              </label>
              @if (g.kind !== 'image') {
                <label>Speed <output>{{ speed() }}x</output>
                  <input data-testid="speed" type="range" min="0.25" max="4" step="0.25" [value]="speed()" (input)="speed.set(+$any($event.target).value)" />
                </label>
                <label>Trim start <output>{{ pct(trimStart()) }}%</output>
                  <input data-testid="trim-start" type="range" min="0" max="0.9" step="0.01" [value]="trimStart()" (input)="setStart(+$any($event.target).value)" />
                </label>
                <label>Trim end <output>{{ pct(trimEnd()) }}%</output>
                  <input data-testid="trim-end" type="range" min="0.1" max="1" step="0.01" [value]="trimEnd()" (input)="setEnd(+$any($event.target).value)" />
                </label>
                <div class="row">
                  <label class="check"><input data-testid="reverse" type="checkbox" [checked]="reverse()" (change)="reverse.set($any($event.target).checked)" /> Reverse</label>
                  <label class="check"><input data-testid="boomerang" type="checkbox" [checked]="boomerang()" (change)="boomerang.set($any($event.target).checked)" /> Boomerang</label>
                </div>
              }
            </div>

            <div class="row editor-actions">
              <button type="submit" class="btn primary" data-testid="make" [disabled]="busy()"><gb-icon name="copy" /> Copy this {{ g.kind === 'image' ? 'picture' : 'GIF' }}</button>
              <button type="button" class="btn" data-testid="make-save" [disabled]="busy()" (click)="make(false)">Save to library</button>
              <button type="button" class="btn subtle" data-testid="reset" (click)="reset()">Reset</button>
            </div>
          </form>
        </div>
      } @else {
        <p class="lead">Pick something to edit from recent results, your library or favourites.</p>
        @if (choices().length) {
          <section class="grid small">
            @for (c of choices(); track c.id) {
              <button type="button" class="pick" (click)="start(c)" [attr.aria-label]="'Edit ' + (c.title || 'item')">
                <img [src]="hub.bridge.src(c)" [alt]="c.title || 'untitled'" /><span>{{ c.title || 'untitled' }}</span>
              </button>
            }
          </section>
        } @else {
          <p class="empty">Search first, then press the pencil on any result. Favourites and library items show up here too.</p>
        }
      }
    } @else {
      <div class="split">
        <div class="stage">
          @if (made(); as m) {
            <img [src]="hub.bridge.src(m.gif)" [alt]="m.gif.title" draggable="false" data-testid="meme-out" />
            <p class="muted">{{ m.copied ? 'Copied.' : 'Saved to library.' }}</p>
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
  protected readonly rotate = signal(0);
  protected readonly flipH = signal(false);
  protected readonly flipV = signal(false);
  protected readonly brightness = signal(1);
  protected readonly contrast = signal(1);
  protected readonly saturation = signal(1);
  protected readonly trimStart = signal(0);
  protected readonly trimEnd = signal(1);
  private readonly preview = signal<string | null>(null);

  protected readonly templates = signal<Template[]>([]);
  protected readonly tpl = signal('');
  protected readonly mtop = signal('');
  protected readonly mbottom = signal('');
  protected readonly made = signal<import('../bridge/types').Made | null>(null);
  protected readonly favGifs = signal<Gif[]>([]);
  protected readonly libGifs = signal<Gif[]>([]);

  protected readonly choices = computed(() => {
    const seen = new Set<string>();
    return [...this.hub.hits(), ...this.libGifs(), ...this.favGifs()].filter((g) => !seen.has(g.id) && !!seen.add(g.id));
  });
  protected readonly shown = computed(() => this.preview() ?? this.hub.bridge.src(this.hub.editing()!));

  private seq = 0;
  private lastVersion = 0;

  constructor() {
    this.hub.bridge.templates().then((t) => this.templates.set(t), (e) => this.err.set(message(e)));
    this.hub.bridge.favorites().then((g) => this.favGifs.set(g), () => {});
    this.lastVersion = this.hub.libraryVersion();
    void this.loadLibrary();

    // A new source starts from a clean slate.
    effect(() => {
      this.hub.editing();
      untracked(() => this.reset());
    });

    // Pick up newly made items as editor choices.
    effect(() => {
      const v = this.hub.libraryVersion();
      untracked(() => {
        if (v !== this.lastVersion) {
          this.lastVersion = v;
          void this.loadLibrary();
        }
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

  private async loadLibrary() {
    try {
      this.libGifs.set(await this.hub.bridge.library());
    } catch {
      // Choices still work from results and favourites.
    }
  }

  protected pct(v: number): number {
    return Math.round(v * 100);
  }

  protected setStart(v: number) {
    this.trimStart.set(Math.min(Math.max(0, v), Math.max(0, this.trimEnd() - 0.05)));
  }

  protected setEnd(v: number) {
    this.trimEnd.set(Math.max(Math.min(1, v), Math.min(1, this.trimStart() + 0.05)));
  }

  protected reset() {
    this.top.set('');
    this.bottom.set('');
    this.speed.set(1);
    this.width.set(0);
    this.reverse.set(false);
    this.boomerang.set(false);
    this.rotate.set(0);
    this.flipH.set(false);
    this.flipV.set(false);
    this.brightness.set(1);
    this.contrast.set(1);
    this.saturation.set(1);
    this.trimStart.set(0);
    this.trimEnd.set(1);
    this.preview.set(null);
  }

  private ops(): Op[] {
    const ops: Op[] = [];
    if (this.rotate() % 360 !== 0) ops.push({ op: 'rotate', degrees: this.rotate() });
    if (this.flipH() || this.flipV()) ops.push({ op: 'flip', horizontal: this.flipH(), vertical: this.flipV() });
    if (this.brightness() !== 1 || this.contrast() !== 1 || this.saturation() !== 1) {
      ops.push({ op: 'adjust', brightness: this.brightness(), contrast: this.contrast(), saturation: this.saturation() });
    }
    if (this.top().trim() || this.bottom().trim()) {
      ops.push({ op: 'caption', top: this.top().trim() || null, bottom: this.bottom().trim() || null });
    }
    if (this.trimStart() > 0 || this.trimEnd() < 1) ops.push({ op: 'trim', start: this.trimStart(), end: this.trimEnd() });
    if (this.speed() !== 1) ops.push({ op: 'speed', factor: this.speed() });
    if (this.reverse()) ops.push({ op: 'reverse' });
    if (this.boomerang()) ops.push({ op: 'boomerang' });
    if (this.width() > 0) ops.push({ op: 'width', px: this.width() });
    return ops;
  }

  protected start(c: Gif) {
    this.hub.editing.set(c);
  }

  protected async make(copy = true) {
    const g = this.hub.editing();
    if (!g) return;
    this.busy.set(true);
    this.err.set(null);
    try {
      const ops = this.ops();
      const made = ops.length
        ? await this.hub.bridge.edit(g.id, ops, { copy, reason: copy ? 'edited in the editor' : 'saved from the editor' })
        : await this.hub.bridge.pick(g.id, { copy, reason: copy ? 'copied from the editor' : 'saved from the editor' });
      this.hub.announce(made);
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
