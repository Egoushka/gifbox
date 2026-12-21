import { Component, computed, inject, signal } from '@angular/core';
import { Check, DefEntry, Defs, EnvEntry } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

interface Field {
  name: string;
  label: string;
  secret: boolean;
  placeholder: string;
  hint: string;
}

interface FieldGroup {
  id: string;
  title: string;
  blurb: string;
  fields: Field[];
}

const FIELD_GROUPS: FieldGroup[] = [
  {
    id: 'sources',
    title: 'GIF sources',
    blurb: 'Free keys turn on Giphy and Tenor. Your local folder works without any key.',
    fields: [
      { name: 'GIPHY_API_KEY', label: 'Giphy API key', secret: true, placeholder: 'Paste a Giphy key', hint: 'Free from developers.giphy.com.' },
      { name: 'TENOR_API_KEY', label: 'Tenor API key', secret: true, placeholder: 'Paste a Tenor key', hint: 'Google Cloud key with the Tenor API enabled.' },
    ],
  },
  {
    id: 'folder',
    title: 'Local GIFs',
    blurb: 'Point Memebox at a folder of your own GIFs and pictures. Create the default one here if it does not exist yet.',
    fields: [
      { name: 'GIFBOX_FOLDER', label: 'Local GIF folder', secret: false, placeholder: '~/Pictures/gifs', hint: 'Absolute path or ~/ folder. Defaults to ~/Pictures/gifs.' },
    ],
  },
  {
    id: 'ai',
    title: 'AI helpers',
    blurb: 'Used to rephrase searches, improve prompts and suggest ideas. Any one working helper is enough.',
    fields: [
      { name: 'OPENAI_API_KEY', label: 'OpenAI API key', secret: true, placeholder: 'sk-...', hint: 'Used for OpenAI image generation.' },
      { name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key', secret: true, placeholder: 'sk-ant-...', hint: 'Tried first for quick text rewrites.' },
      { name: 'GIFBOX_AI_KEY', label: 'OpenAI-compatible key', secret: true, placeholder: 'Key for your provider', hint: 'For text rewrites and prompt help. Defaults to OpenAI chat completions.' },
      { name: 'GIFBOX_AI_URL', label: 'Compatible endpoint', secret: false, placeholder: 'https://api.openai.com/v1/chat/completions', hint: 'Optional. Defaults to the OpenAI chat completions URL.' },
      { name: 'GIFBOX_AI_MODEL', label: 'Compatible model', secret: false, placeholder: 'gpt-4o-mini', hint: 'Optional model name for the compatible endpoint.' },
      { name: 'GIFBOX_ANTHROPIC_MODEL', label: 'Anthropic model', secret: false, placeholder: 'claude-haiku-5-5', hint: 'Optional override for the Anthropic model.' },
    ],
  },
  {
    id: 'images',
    title: 'Image generation',
    blurb: 'Pollinations is free. Add an OpenAI key to also use the image model from Generate.',
    fields: [
      { name: 'GIFBOX_IMAGE_MODEL', label: 'OpenAI image model', secret: false, placeholder: 'gpt-image-2', hint: 'Optional override for the OpenAI image model.' },
    ],
  },
  {
    id: 'desktop',
    title: 'Desktop',
    blurb: 'The global shortcut brings Memebox back from anywhere. Changes apply as soon as you save.',
    fields: [
      { name: 'GIFBOX_HOTKEY', label: 'Global hotkey', secret: false, placeholder: 'CommandOrControl+Shift+G', hint: 'For example CommandOrControl+Shift+G or Alt+Space.' },
    ],
  },
];

@Component({
  selector: 'gb-settings',
  imports: [Icon],
  template: `
    <header class="head">
      <div>
        <p class="eyebrow">Setup</p>
        <h1>Settings</h1>
        <p class="lead">Keys, folder, sources and hotkey. Everything Memebox needs is here.</p>
      </div>
      <button type="button" class="btn" (click)="reload()" [disabled]="busy()" data-testid="doctor-refresh">
        <gb-icon name="bolt" /> Refresh checks
      </button>
    </header>

    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }

    <section class="setup-overview" data-testid="setup-overview">
      <div class="setup-score">
        <span class="score-badge" [class.ok]="!pending().length"><gb-icon [name]="pending().length ? 'alert' : 'check'" /></span>
        <div>
          <b data-testid="setup-title">{{ pending().length ? pending().length + ' to finish' : 'Everything is ready' }}</b>
          <small>{{ readyCount() }} of {{ checks().length }} checks pass@if (hotkey(); as h) { · hotkey {{ h }}}</small>
        </div>
      </div>
      <div class="setup-bar" aria-hidden="true"><i [style.width.%]="readyPct()"></i></div>
      <div class="quick-anchors" aria-label="Jump to a settings group">
        <button type="button" class="chip" (click)="jumpTo('GIPHY_API_KEY')">GIF sources</button>
        <button type="button" class="chip" (click)="jumpTo('GIFBOX_FOLDER')">Local folder</button>
        <button type="button" class="chip" (click)="jumpTo('OPENAI_API_KEY')">AI helpers</button>
        <button type="button" class="chip" (click)="jumpTo('GIFBOX_HOTKEY')">Hotkey</button>
      </div>
    </section>

    <section>
      <div class="section-head">
        <h2>Readiness</h2>
        <span class="muted">Warnings are optional sources or helpers that are not configured yet.</span>
      </div>
      <ul class="checks" data-testid="doctor">
        @for (c of checks(); track c.what + c.msg) {
          <li [class]="c.level">
            <gb-icon [name]="c.level === 'ok' ? 'check' : 'alert'" />
            <span><b>{{ c.what }}</b><small>{{ c.msg }}</small></span>
            @if (c.level !== 'ok' && neededVar(c); as v) {
              <button type="button" class="btn subtle fix" (click)="jumpTo(v)" [attr.data-testid]="'doctor-fix-' + v">Fix</button>
            }
          </li>
        } @empty {
          <li class="warn"><gb-icon name="alert" /><span><b>No checks yet</b><small>Refresh checks to see what is ready.</small></span></li>
        }
      </ul>
    </section>

    @if (defs(); as d) {
      <section>
        <div class="section-head">
          <h2>Keys, folder and preferences</h2>
          <span class="muted">Saved to the private <code>env</code> file in the config folder. Values are never shown again.</span>
        </div>
        <div class="notice-prefs" data-testid="notice-prefs">
          <div>
            <b>Reminders</b>
            <small>Hide the setup banner and pill forever, or bring them back later.</small>
          </div>
          <button type="button" class="btn small" (click)="toggleNotice('setup')" data-testid="toggle-setup-notice">
            <gb-icon name="alert" /> {{ hub.isIgnored('setup') ? 'Show setup reminder' : 'Hide setup reminder' }}
          </button>
          <button type="button" class="btn small" (click)="toggleNotice('skipped')" data-testid="toggle-skipped-notice">
            <gb-icon name="skip" /> {{ hub.isIgnored('skipped') ? 'Show skipped-source notice' : 'Hide skipped-source notice' }}
          </button>
        </div>
        <div class="field-groups">
          @for (g of groups; track g.id) {
            <section class="field-group" [attr.data-testid]="'group-' + g.id">
              <div class="group-head">
                <h3>{{ g.title }}</h3>
                <p>{{ g.blurb }}</p>
              </div>
              @for (f of g.fields; track f.name) {
                <div class="env-field">
                  <label>
                    <span class="env-label">
                      <b>{{ f.label }}</b>
                      @if (d.env[f.name]) { <em class="state" [attr.data-testid]="'env-set-' + f.name">stored</em> }
                      @else { <em class="state off" [attr.data-testid]="'env-unset-' + f.name">not set</em> }
                    </span>
                    <input [type]="f.secret ? 'password' : 'text'" [name]="f.name" [value]="draft()[f.name] ?? ''"
                      (input)="edit(f.name, $event)" autocomplete="off" spellcheck="false"
                      [placeholder]="d.env[f.name] ? 'Stored. Leave blank to keep it.' : f.placeholder"
                      [attr.data-testid]="'env-' + f.name" />
                  </label>
                  <div class="env-meta">
                    <small>{{ f.hint }}</small>
                    <code>{{ f.name }}</code>
                  </div>
                  <div class="env-field-actions">
                    @if (g.id === 'folder') {
                      <button type="button" class="btn" (click)="prepareFolder()" [disabled]="preparing()" data-testid="folder-create">
                        <gb-icon name="folder" /> {{ preparing() ? 'Preparing...' : (d.env['GIFBOX_FOLDER'] ? 'Create & use folder' : 'Create folder') }}
                      </button>
                    }
                    @if (d.env[f.name]) {
                      <button type="button" class="btn subtle" (click)="clearField(f.name)" [disabled]="clearBusy() === f.name"
                        [attr.data-testid]="'env-clear-' + f.name">
                        <gb-icon name="skip" /> {{ confirmClear() === f.name ? 'Confirm clear' : 'Clear' }}
                      </button>
                    }
                  </div>
                </div>
              }
            </section>
          }
        </div>
        <div class="save-dock">
          <button type="button" class="btn primary" (click)="save()" [disabled]="saving()" data-testid="env-save">
            <gb-icon name="check" /> {{ saving() ? 'Saving...' : 'Save changes' }}
          </button>
          <button type="button" class="btn subtle" (click)="discard()" [disabled]="!draftSize()" data-testid="env-discard">Discard</button>
          @if (saved(); as note) { <span class="saved" data-testid="env-saved" role="status">{{ note }}</span> }
          @if (folderPath(); as p) { <span class="saved" data-testid="folder-ready">Folder ready: <code>{{ p }}</code></span> }
        </div>
      </section>

      <section>
        <div class="section-head">
          <h2>Installed</h2>
          <span class="muted">Built-in and custom definitions. Add your own by dropping a file in a folder below.</span>
        </div>
        <div class="catalog-grid">
          <section class="catalog-card">
            <h3>Providers</h3>
            @for (e of d.providers; track e.id) {
              <div class="catalog-row" [class.off]="!e.enabled">
                <span class="dot" [class.on]="e.enabled"></span>
                <span><b>{{ e.name || e.id }}</b><small>{{ cost(e) }}</small></span>
              </div>
            }
          </section>
          <section class="catalog-card">
            <h3>AI helpers</h3>
            @for (e of d.ais; track e.id) {
              <div class="catalog-row" [class.off]="!e.enabled">
                <span class="dot" [class.on]="e.enabled"></span>
                <span><b>{{ e.id }}</b><small>{{ cost(e) }}</small></span>
              </div>
            } @empty { <p class="muted">None set up.</p> }
          </section>
          <section class="catalog-card">
            <h3>Generators</h3>
            @for (e of d.generators; track e.id) {
              <div class="catalog-row" [class.off]="!e.enabled">
                <span class="dot" [class.on]="e.enabled"></span>
                <span><b>{{ e.id }}</b><small>{{ cost(e) }}</small></span>
              </div>
            } @empty { <p class="muted">None set up.</p> }
          </section>
          <section class="catalog-card">
            <h3>Templates</h3>
            <div class="tpl">
              @for (t of d.templates; track t.id) { <span class="chip static">{{ t.name || t.id }}</span> }
            </div>
          </section>
        </div>
      </section>

      <section>
        <div class="section-head">
          <h2>Where things live</h2>
          <span class="muted">Add a provider, an AI, a generator or a template by dropping a file in its folder. No code, no release.</span>
        </div>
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
      </section>
    }
  `,
})
export class Settings {
  protected readonly hub = inject(Hub);
  protected readonly checks = signal<Check[]>([]);
  protected readonly defs = signal<Defs | null>(null);
  protected readonly err = signal<string | null>(null);
  protected readonly saved = signal<string | null>(null);
  protected readonly draft = signal<Record<string, string>>({});
  protected readonly saving = signal(false);
  protected readonly preparing = signal(false);
  protected readonly busy = signal(false);
  protected readonly clearBusy = signal<string | null>(null);
  protected readonly confirmClear = signal<string | null>(null);
  protected readonly folderPath = signal<string | null>(null);
  protected readonly hotkey = signal<string | null>(null);
  protected readonly groups = FIELD_GROUPS;

  protected readonly pending = computed(() => this.checks().filter((c) => c.level !== 'ok'));
  protected readonly readyCount = computed(() => this.checks().filter((c) => c.level === 'ok').length);
  protected readonly readyPct = computed(() => {
    const total = this.checks().length;
    return total ? Math.round((this.readyCount() / total) * 100) : 0;
  });
  protected readonly draftSize = computed(() => Object.values(this.draft()).filter((v) => v.trim().length > 0).length);

  constructor() {
    void this.reload();
    this.hub.bridge.reloadHotkey().then((k) => this.hotkey.set(k), () => {});
  }

  protected async reload() {
    this.busy.set(true);
    this.err.set(null);
    try {
      await this.refreshData();
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  private async refreshData() {
    const [c, d] = await Promise.all([this.hub.bridge.doctor(), this.hub.bridge.defs()]);
    this.checks.set(c);
    this.defs.set(d);
    this.hub.checks.set(c);
  }

  protected edit(name: string, event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.draft.update((d) => ({ ...d, [name]: value }));
    this.saved.set(null);
    this.confirmClear.set(null);
  }

  protected discard() {
    this.draft.set({});
    this.saved.set(null);
    this.confirmClear.set(null);
  }

  protected async save() {
    const entries: EnvEntry[] = Object.entries(this.draft())
      .filter(([, value]) => value.trim().length > 0)
      .map(([name, value]) => ({ name, value }));
    if (!entries.length) {
      this.saved.set('Nothing new to save.');
      return;
    }
    this.saving.set(true);
    this.err.set(null);
    this.saved.set(null);
    try {
      await this.hub.bridge.saveEnv(entries);
      let hotkeyNote = '';
      try {
        this.hotkey.set(await this.hub.bridge.reloadHotkey());
      } catch (e) {
        hotkeyNote = ` Hotkey was saved but not applied: ${message(e)}`;
      }
      this.draft.set({});
      this.confirmClear.set(null);
      await this.refreshData();
      this.saved.set(`Saved. Takes effect on the next search or generation.${hotkeyNote}`);
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected async prepareFolder() {
    this.preparing.set(true);
    this.err.set(null);
    this.saved.set(null);
    try {
      const typed = this.draft()['GIFBOX_FOLDER']?.trim() || undefined;
      const out = await this.hub.bridge.prepareFolder(typed);
      this.folderPath.set(out.path);
      this.draft.update((d) => {
        const next = { ...d };
        delete next['GIFBOX_FOLDER'];
        return next;
      });
      await this.refreshData();
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.preparing.set(false);
    }
  }

  protected async clearField(name: string) {
    if (this.confirmClear() !== name) {
      this.confirmClear.set(name);
      return;
    }
    this.confirmClear.set(null);
    this.clearBusy.set(name);
    this.err.set(null);
    this.saved.set(null);
    try {
      await this.hub.bridge.clearEnv([name]);
      this.draft.update((d) => {
        const next = { ...d };
        delete next[name];
        return next;
      });
      if (name === 'GIFBOX_FOLDER') this.folderPath.set(null);
      if (name === 'GIFBOX_HOTKEY') {
        try {
          this.hotkey.set(await this.hub.bridge.reloadHotkey());
        } catch (e) {
          this.err.set(`Cleared, but hotkey reset failed: ${message(e)}`);
        }
      }
      await this.refreshData();
      this.saved.set(`${this.labelFor(name)} cleared from the env file.`);
    } catch (e) {
      this.err.set(message(e));
    } finally {
      this.clearBusy.set(null);
    }
  }

  protected neededVar(c: Check): string | null {
    for (const g of this.groups) {
      for (const f of g.fields) {
        if (c.msg.includes(f.name)) return f.name;
      }
    }
    if (c.what === 'provider local' && /folder/i.test(c.msg)) return 'GIFBOX_FOLDER';
    return null;
  }

  protected jumpTo(name: string) {
    queueMicrotask(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-testid="env-${name}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
    });
  }

  protected labelFor(name: string): string {
    for (const g of this.groups) {
      const hit = g.fields.find((f) => f.name === name);
      if (hit) return hit.label;
    }
    return name;
  }

  protected toggleNotice(id: string) {
    if (this.hub.isIgnored(id)) void this.hub.restoreNotice(id);
    else void this.hub.dismissNotice(id);
  }

  protected cost(e: DefEntry): string {
    const price = e.free ? 'free' : e.cost_per_call ? `$${e.cost_per_call} a call` : 'paid';
    return `${e.enabled ? 'on' : 'off'} · ${price}`;
  }

  protected async open(name: string) {
    try {
      await this.hub.bridge.openFolder(name);
    } catch (e) {
      this.err.set(message(e));
    }
  }
}
