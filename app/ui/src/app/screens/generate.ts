import { Component, inject, signal } from '@angular/core';
import { Made } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

@Component({
  selector: 'gb-generate',
  imports: [Icon],
  template: `
    <header class="head"><h1>Generate</h1></header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }
    <div class="split">
      <div class="stage">
        @if (busy()) { <div class="spin big" aria-label="Generating"></div> }
        @else if (made(); as m) {
          <img [src]="hub.bridge.src(m.gif)" [alt]="m.gif.title" draggable="false" data-testid="generated" />
          <p class="muted">{{ m.copied ? 'Copied.' : 'Saved.' }}</p>
          <div class="row center">
            <button type="button" class="btn" (click)="hub.edit(m.gif)" data-testid="edit-generated">
              <gb-icon name="editor" /> Edit this item
            </button>
            <button type="button" class="btn subtle" (click)="hub.go('history')">
              <gb-icon name="history" /> See history
            </button>
          </div>
        } @else {
          <p class="lead">Nothing fits? Describe it and make it.</p>
        }
      </div>
      <form class="panel" (submit)="$event.preventDefault(); run()">
        <label>Prompt
          <textarea rows="4" data-testid="prompt" placeholder="a cat in a tiny hard hat shipping a release" [value]="prompt()"
            (input)="prompt.set($any($event.target).value)"></textarea>
        </label>
        <label>Generator
          <select [value]="generator()" (change)="generator.set($any($event.target).value)">
            @for (g of generators(); track g.id) {
              <option [value]="g.id" [selected]="g.id === generator()">{{ g.name || g.id }}{{ g.free ? ' (free)' : ' (paid)' }}</option>
            }
          </select>
        </label>
        <label class="check"><input type="checkbox" [checked]="enhance()" (change)="enhance.set($any($event.target).checked)" /> Let an AI improve the prompt first</label>
        <button type="submit" class="btn primary" [disabled]="busy() || !prompt().trim()"><gb-icon name="generate" /> Generate and copy</button>
        <p class="muted" data-testid="spend">Spent so far: {{ spent() }}</p>
      </form>
    </div>
  `,
})
export class Generate {
  protected readonly hub = inject(Hub);
  protected readonly err = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly prompt = signal('');
  protected readonly generator = signal('');
  protected readonly enhance = signal(false);
  protected readonly made = signal<Made | null>(null);
  protected readonly generators = signal<{ id: string; name?: string | null; free: boolean }[]>([]);
  protected readonly spent = signal('$0.00');

  constructor() {
    this.hub.bridge.defs().then(
      (d) => {
        const on = d.generators.filter((g) => g.enabled);
        this.generators.set(on);
        if (on.length) this.generator.set(on[0].id);
      },
      (e) => this.err.set(message(e)),
    );
    void this.refreshSpend();
  }

  private async refreshSpend() {
    try {
      const rows = await this.hub.bridge.spend();
      this.spent.set(`$${rows.reduce((a, r) => a + r.cost, 0).toFixed(2)}`);
    } catch {
      this.spent.set('unknown');
    }
  }

  protected async run() {
    this.busy.set(true);
    this.err.set(null);
    try {
      const m = await this.hub.bridge.generate(this.prompt(), {
        generator: this.generator() || undefined,
        enhance: this.enhance(),
        copy: true,
        reason: 'generated because nothing found fit',
      });
      this.made.set(m);
      this.hub.announce(m);
      await this.refreshSpend();
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
