import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Hub, View } from './hub';
import { Editor } from './screens/editor';
import { Generate } from './screens/generate';
import { History } from './screens/history';
import { Library } from './screens/library';
import { Remix } from './screens/remix';
import { Search } from './screens/search';
import { Settings } from './screens/settings';
import { Taste } from './screens/taste';
import { Icon } from './ui/icon';

const NAV: { id: View; label: string; hint: string; group: string }[] = [
  { id: 'search', label: 'Search', hint: 'Find GIFs and pictures', group: 'Find' },
  { id: 'library', label: 'Library', hint: 'Saved, made and organized', group: 'Find' },
  { id: 'remix', label: 'Remix', hint: 'Make a new meme from your library', group: 'Create' },
  { id: 'editor', label: 'Editor', hint: 'Captions, rotate, flip, colour, trim', group: 'Create' },
  { id: 'generate', label: 'Generate', hint: 'Make a new image from a prompt', group: 'Create' },
  { id: 'history', label: 'History', hint: 'Everything searched, picked and skipped', group: 'Insights' },
  { id: 'taste', label: 'Taste', hint: 'What your choices say you like', group: 'Insights' },
  { id: 'settings', label: 'Settings', hint: 'Keys, folder, sources and hotkey', group: 'Configure' },
];

interface Command {
  id: string;
  label: string;
  hint: string;
  icon: string;
  run: () => void;
}

@Component({
  selector: 'app-root',
  imports: [Icon, Search, Library, Remix, Editor, Generate, History, Taste, Settings],
  host: { '(document:keydown)': 'keys($event)' },
  template: `
    <header class="chrome">
      <button type="button" class="brand" (click)="hub.go('search')" aria-label="Memebox home">
        <span class="logo">meme</span>box
      </button>
      <nav class="topnav" aria-label="Screens">
        @for (n of nav; track n.id) {
          <button type="button" class="topnav-btn" [class.on]="hub.view() === n.id"
            [attr.aria-current]="hub.view() === n.id ? 'page' : null"
            [attr.data-testid]="'nav-' + n.id" (click)="hub.go(n.id)">
            <gb-icon [name]="n.id" /> <span>{{ n.label }}</span>
          </button>
        }
      </nav>
      <div class="chrome-actions">
        @if (showSetupPill()) {
          <div class="setup-wrap">
            <button type="button" class="setup-pill" [class.ok]="!hub.pendingChecks().length"
              [class.pending]="hub.pendingChecks().length > 0" (click)="hub.go('settings')"
              data-testid="setup-pill" [title]="setupTitle()">
              <gb-icon [name]="hub.pendingChecks().length ? 'alert' : 'check'" />
              <span>{{ setupLabel() }}</span>
            </button>
            @if (hub.pendingChecks().length) {
              <button type="button" class="pill-dismiss" (click)="hub.dismissNotice('setup')"
                data-testid="dismiss-setup-pill" title="Hide this reminder forever" aria-label="Hide setup reminder forever">
                <gb-icon name="skip" />
              </button>
            }
          </div>
        }
        <button type="button" class="jump-btn" (click)="openPalette()" data-testid="palette-open" aria-label="Open command palette">
          <gb-icon name="search" /> <span>Jump to</span> <kbd>⌘K</kbd>
        </button>
      </div>
    </header>
    <main #main class="main">
      @switch (hub.view()) {
        @case ('search') { <gb-search /> }
        @case ('library') { <gb-library /> }
        @case ('remix') { <gb-remix /> }
        @case ('editor') { <gb-editor /> }
        @case ('generate') { <gb-generate /> }
        @case ('history') { <gb-history /> }
        @case ('taste') { <gb-taste /> }
        @case ('settings') { <gb-settings /> }
      }
    </main>
    @if (hub.bridge.kind === 'mock') {
      <p class="demo" data-testid="demo-note">Demo data in this browser preview. Open the desktop app for your own files and keys.</p>
    }
    @if (hub.toast(); as t) {
      <div class="toast" [class.note]="t.tone === 'note'" data-testid="copied" role="status" aria-live="polite">
        <gb-icon name="check" /> {{ t.text }}
      </div>
    }
    @if (palette()) {
      <div class="palette-backdrop" (click)="closePalette()">
        <section class="palette" role="dialog" aria-modal="true" aria-label="Command palette" (click)="$event.stopPropagation()">
          <div class="palette-search">
            <gb-icon name="search" />
            <input #pbox data-testid="palette-input" type="text" autocomplete="off" spellcheck="false"
              placeholder="Jump to a screen or run an action" aria-label="Command palette"
              [value]="pq()" (input)="queryPalette($any($event.target).value)" (keydown)="paletteKeys($event)" />
            <kbd>Esc</kbd>
          </div>
          <div class="palette-list" role="listbox">
            @for (c of filtered(); track c.id; let i = $index) {
              <button type="button" class="palette-item" [class.on]="i === pi()" (click)="run(c)"
                [attr.data-testid]="'palette-' + c.id" (mouseenter)="pi.set(i)">
                <gb-icon [name]="c.icon" />
                <span><b>{{ c.label }}</b><small>{{ c.hint }}</small></span>
              </button>
            } @empty {
              <p class="palette-empty">No screen or action matches that.</p>
            }
          </div>
          <footer class="palette-foot">
            <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
            <span><kbd>Enter</kbd> run</span>
            <span><kbd>Esc</kbd> close</span>
          </footer>
        </section>
      </div>
    }
  `,
})
export class App {
  protected readonly hub = inject(Hub);
  protected readonly nav = NAV;

  protected readonly palette = signal(false);
  protected readonly pq = signal('');
  protected readonly pi = signal(0);
  private readonly pbox = viewChild<ElementRef<HTMLInputElement>>('pbox');
  private readonly mainEl = viewChild<ElementRef<HTMLElement>>('main');

  protected readonly showSetupPill = computed(() => {
    if (this.hub.checks() === null) return true;
    if (!this.hub.pendingChecks().length) return true;
    return !this.hub.isIgnored('setup');
  });

  protected readonly setupLabel = computed(() => {
    if (this.hub.checks() === null) return 'Checking setup';
    const n = this.hub.pendingChecks().length;
    return n ? `${n} to set up` : 'Ready';
  });

  protected readonly setupTitle = computed(() => {
    const pending = this.hub.pendingChecks();
    if (!pending.length) return 'Memebox is set up';
    return pending.map((c) => `${c.what}: ${c.msg}`).join('\n');
  });

  protected readonly commands = computed<Command[]>(() => {
    const list: Command[] = NAV.map((n) => ({
      id: `go-${n.id}`,
      label: n.label,
      hint: `${n.group} · ${n.hint}`,
      icon: n.id,
      run: () => this.hub.go(n.id),
    }));
    list.push(
      {
        id: 'action-surprise',
        label: 'Surprise me',
        hint: 'Copy a random pick weighted by taste',
        icon: 'shuffle',
        run: () => {
          this.hub.go('search');
          void this.hub.surprise();
        },
      },
      {
        id: 'action-fresh',
        label: 'Fresh now',
        hint: 'New and trending from your sources',
        icon: 'bolt',
        run: () => {
          this.hub.go('search');
          void this.hub.fresh();
        },
      },
      {
        id: 'action-library',
        label: 'Open your library',
        hint: 'Favourites, things you made and collections',
        icon: 'library',
        run: () => this.hub.go('library'),
      },
      {
        id: 'action-remix',
        label: 'Remix from your library',
        hint: 'Pick something saved and add a twist',
        icon: 'remix',
        run: () => this.hub.go('remix'),
      },
    );
    if (this.hub.shown()) {
      list.push({
        id: 'action-ideas',
        label: 'Try other ideas',
        hint: `Ask for "${this.hub.shown()}" another way`,
        icon: 'bulb',
        run: () => {
          this.hub.go('search');
          void this.hub.loadIdeas();
        },
      });
    }
    list.push({
      id: 'action-setup',
      label: 'Open settings',
      hint: 'Keys, local folder, sources and hotkey',
      icon: 'settings',
      run: () => this.hub.go('settings'),
    });
    return list;
  });

  protected readonly filtered = computed(() => {
    const q = this.pq().trim().toLowerCase();
    if (!q) return this.commands();
    return this.commands().filter((c) => `${c.label} ${c.hint} ${c.id}`.toLowerCase().includes(q));
  });

  constructor() {
    effect(() => {
      if (this.palette()) queueMicrotask(() => this.pbox()?.nativeElement.focus());
    });
    // Every screen starts at its top; screens share one scroll container.
    effect(() => {
      this.hub.view();
      const main = this.mainEl()?.nativeElement;
      if (main) main.scrollTop = 0;
    });
  }

  protected keys(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (this.palette()) this.closePalette();
      else this.openPalette();
      return;
    }
    if (e.key === 'Escape') {
      if (this.palette()) {
        e.preventDefault();
        this.closePalette();
      } else {
        void this.hub.bridge.hide();
      }
    }
  }

  protected openPalette() {
    this.pq.set('');
    this.pi.set(0);
    this.palette.set(true);
  }

  protected closePalette() {
    this.palette.set(false);
  }

  protected queryPalette(v: string) {
    this.pq.set(v);
    this.pi.set(0);
  }

  protected paletteKeys(e: KeyboardEvent) {
    const items = this.filtered();
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closePalette();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length) this.pi.update((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) this.pi.update((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = items[this.pi()];
      if (pick) this.run(pick);
    }
  }

  protected run(c: Command) {
    this.closePalette();
    c.run();
  }
}
