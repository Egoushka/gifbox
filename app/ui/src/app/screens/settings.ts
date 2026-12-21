import { Component, inject, signal } from '@angular/core';
import { Check, DefEntry, Defs, EnvEntry } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

const ENV_FIELDS = [
  { name: 'GIPHY_API_KEY', label: 'Giphy API key', secret: true },
  { name: 'TENOR_API_KEY', label: 'Tenor API key', secret: true },
  { name: 'OPENAI_API_KEY', label: 'OpenAI API key', secret: true },
  { name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key', secret: true },
  { name: 'GIFBOX_AI_KEY', label: 'OpenAI-compatible AI key', secret: true },
  { name: 'GIFBOX_FOLDER', label: 'Local GIF folder', secret: false },
];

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
      <h2>Keys and folder</h2>
      <p class="muted">Saved to the private <code>env</code> file in the config folder, so Finder launches use them too. Values are never shown again; leave a field blank to keep its current value.</p>
      <div class="env-form">
        @for (f of fields; track f.name) {
          <label>
            <span><b>{{ f.label }}</b> <code>{{ f.name }}</code> @if (d.env[f.name]) { <em data-testid="env-set">set</em> } @else { <em class="off">not set</em> }</span>
            <input [type]="f.secret ? 'password' : 'text'" [name]="f.name" [value]="draft()[f.name] ?? ''" (input)="edit(f.name, $event)" autocomplete="off" spellcheck="false" [attr.data-testid]="'env-' + f.name" />
          </label>
        }
        <div class="env-actions">
          <button type="button" class="btn" (click)="save()" data-testid="env-save">Save keys</button>
          @if (saved()) { <span class="saved" data-testid="env-saved" role="status">Saved. Takes effect on the next search or generation.</span> }
        </div>
      </div>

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
  protected readonly saved = signal(false);
  protected readonly draft = signal<Record<string, string>>({});
  protected readonly fields = ENV_FIELDS;

  constructor() {
    const fail = (e: unknown) => this.err.set(message(e));
    this.hub.bridge.doctor().then((c) => this.checks.set(c), fail);
    this.hub.bridge.defs().then((d) => this.defs.set(d), fail);
  }

  protected edit(name: string, event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => ({ ...d, [name]: value }));
    this.saved.set(false);
  }

  protected async save() {
    try {
      const entries: EnvEntry[] = Object.entries(this.draft())
        .filter(([, value]) => value.trim().length > 0)
        .map(([name, value]) => ({ name, value }));
      await this.hub.bridge.saveEnv(entries);
      this.draft.set({});
      this.saved.set(true);
      const [c, d] = await Promise.all([this.hub.bridge.doctor(), this.hub.bridge.defs()]);
      this.checks.set(c);
      this.defs.set(d);
    } catch (e) {
      this.err.set(message(e));
    }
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
