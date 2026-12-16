import { Component, computed, inject, signal } from '@angular/core';
import { LabRow } from '../bridge/types';
import { Hub, message } from '../hub';

@Component({
  selector: 'gb-lab',
  template: `
    <header class="head"><h1>Lab</h1></header>
    <p class="lead">Each "other idea" is a way of asking again. These bars show how often each was searched and how often it led to a GIF you used.</p>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }
    @if (rows().length) {
      <div class="lab" data-testid="lab">
        @for (r of rows(); track r.variant) {
          <article class="lab-row">
            <div class="lab-t"><b>{{ r.text }}</b><small>from "{{ r.parent_query }}", by {{ r.how }}</small></div>
            <div class="lab-b">
              <span class="bar"><i [style.width.%]="pct(r.searched)"></i></span><span class="num">{{ r.searched }} searched</span>
              <span class="bar"><i class="good" [style.width.%]="pct(r.picked)"></i></span><span class="num">{{ r.picked }} picked</span>
            </div>
          </article>
        }
      </div>
    } @else if (loaded()) {
      <div class="hello"><h2>No ideas tried yet</h2><p>Search, press "Other ideas" and try one. It shows up here.</p></div>
    }
  `,
})
export class Lab {
  private readonly hub = inject(Hub);
  protected readonly rows = signal<LabRow[]>([]);
  protected readonly err = signal<string | null>(null);
  protected readonly loaded = signal(false);
  private readonly max = computed(() => Math.max(...this.rows().map((r) => Math.max(r.searched, r.picked)), 0));

  constructor() {
    this.hub.bridge.lab().then(
      (r) => { this.rows.set(r); this.loaded.set(true); },
      (e) => { this.err.set(message(e)); this.loaded.set(true); },
    );
  }

  protected pct(n: number) {
    return this.max() > 0 && n > 0 ? Math.max(3, (n / this.max()) * 100) : 0;
  }
}
