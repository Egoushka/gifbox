import { Component, inject, signal } from '@angular/core';
import { Check, DefEntry, Defs } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

@Component({
  selector: 'gb-settings',
  imports: [Icon],
  template: `
    <header class="head"><h1>Settings</h1></header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }

    <h2>Doctor</h2>
    <ul class="checks" data-testid="doctor">
      @for (c of checks(); track c.what) {
        <li [class]="c.level">
          <gb-icon [name]="c.level === 'ok' ? 'check' : 'alert'" />
          <span><b>{{ c.what }}</b> {{ c.msg }}</span>
        </li>
      }
    </ul>

    @if (defs(); as d) {
      <h2>Where things live</h2>
      <p class="muted">Add a provider, an AI, a generator or a template by dropping a file in its folder. No code, no release.</p>
      <ul class="folders">
        @for (f of d.folders; track f.name) {
          <li>
            <span><b>{{ f.name }}</b><code>{{ f.path }}</code></span>
            <button type="button" class="btn" (click)="open(f.name)"><gb-icon name="folder" /> Open</button>
          </li>
        }
        <li>
          <span><b>config</b><code>{{ d.config }}</code></span>
          <button type="button" class="btn" (click)="open('config')"><gb-icon name="folder" /> Open</button>
        </li>
        <li>
          <span><b>data</b><code>{{ d.data }}</code></span>
          <button type="button" class="btn" (click)="open('data')"><gb-icon name="folder" /> Open</button>
        </li>
      </ul>

      <div class="three">
        <section><h3>Providers</h3>@for (e of d.providers; track e.id) { <p [class.off]="!e.enabled">{{ line(e) }}</p> }</section>
        <section><h3>AI helpers</h3>@for (e of d.ais; track e.id) { <p [class.off]="!e.enabled">{{ line(e) }}</p> } @empty { <p class="muted">None set up.</p> }</section>
        <section><h3>Generators</h3>@for (e of d.generators; track e.id) { <p [class.off]="!e.enabled">{{ line(e) }}</p> } @empty { <p class="muted">None set up.</p> }</section>
      </div>
    }
  `,
})
export class Settings {
  private readonly hub = inject(Hub);
  protected readonly checks = signal<Check[]>([]);
  protected readonly defs = signal<Defs | null>(null);
  protected readonly err = signal<string | null>(null);

  constructor() {
    const fail = (e: unknown) => this.err.set(message(e));
    this.hub.bridge.doctor().then((c) => this.checks.set(c), fail);
    this.hub.bridge.defs().then((d) => this.defs.set(d), fail);
  }

  protected line(e: DefEntry): string {
    const cost = e.free ? 'free' : e.cost_per_call ? `$${e.cost_per_call} a call` : 'paid';
    return `${e.name || e.id}: ${e.enabled ? 'on' : 'off'}, ${cost}`;
  }

  protected async open(name: string) {
    try {
      await this.hub.bridge.openFolder(name);
    } catch (e) {
      this.err.set(message(e));
    }
  }
}
