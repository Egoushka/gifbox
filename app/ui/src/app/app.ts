import { Component, inject } from '@angular/core';
import { Hub, View } from './hub';
import { Editor } from './screens/editor';
import { Generate } from './screens/generate';
import { History } from './screens/history';
import { Lab } from './screens/lab';
import { Search } from './screens/search';
import { Settings } from './screens/settings';
import { Taste } from './screens/taste';
import { Icon } from './ui/icon';

const NAV: { id: View; label: string }[] = [
  { id: 'search', label: 'Search' },
  { id: 'editor', label: 'Editor' },
  { id: 'generate', label: 'Generate' },
  { id: 'history', label: 'History' },
  { id: 'taste', label: 'Taste' },
  { id: 'lab', label: 'Lab' },
  { id: 'settings', label: 'Settings' },
];

@Component({
  selector: 'app-root',
  imports: [Icon, Search, Editor, Generate, History, Taste, Lab, Settings],
  host: { '(document:keydown.escape)': 'hub.bridge.hide()' },
  template: `
    <nav class="nav" aria-label="Screens">
      <div class="brand"><span class="logo">gif</span>box</div>
      @for (n of nav; track n.id) {
        <button type="button" class="navb" [class.on]="hub.view() === n.id" [attr.aria-current]="hub.view() === n.id ? 'page' : null"
          [attr.data-testid]="'nav-' + n.id" (click)="hub.go(n.id)">
          <gb-icon [name]="n.id" /> <span>{{ n.label }}</span>
        </button>
      }
      @if (hub.bridge.kind === 'mock') { <p class="demo">Demo data. Open the desktop app for your own.</p> }
    </nav>
    <main class="main">
      @switch (hub.view()) {
        @case ('search') { <gb-search /> }
        @case ('editor') { <gb-editor /> }
        @case ('generate') { <gb-generate /> }
        @case ('history') { <gb-history /> }
        @case ('taste') { <gb-taste /> }
        @case ('lab') { <gb-lab /> }
        @case ('settings') { <gb-settings /> }
      }
    </main>
    @if (hub.toast(); as t) {
      <div class="toast" [class.note]="t.tone === 'note'" data-testid="copied" role="status" aria-live="polite">
        <gb-icon name="check" /> {{ t.text }}
      </div>
    }
  `,
})
export class App {
  protected readonly hub = inject(Hub);
  protected readonly nav = NAV;
}
