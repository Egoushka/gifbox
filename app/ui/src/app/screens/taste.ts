import { Component, computed, inject, signal } from '@angular/core';
import { Profile } from '../bridge/types';
import { Hub, message } from '../hub';

const abs = Math.abs;

@Component({
  selector: 'gb-taste',
  template: `
    <header class="head"><h1>Taste</h1></header>
    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }
    @if (p(); as p) {
      @if (!p.events_seen) {
        <div class="hello" data-testid="taste-empty">
          <h2>No history yet</h2>
          <p>Pick a few GIFs and what you like starts to show here. Taste is worked out from your history each time, so there is nothing to set up and nothing to reset.</p>
        </div>
      } @else {
        <p class="lead">Worked out from {{ p.events_seen }} things you did.@if (p.half_life_hours !== null) { Older choices count half as much after about {{ hours(p.half_life_hours) }}. }</p>
        <div class="two">
          <section>
            <h2>Likes</h2>
            @for (r of p.likes; track r[0]) {
              <div class="bar-row"><span class="name">{{ r[0] }}</span><span class="bar"><i class="good" [style.width.%]="pct(r[1], maxLike())"></i></span><span class="num">{{ r[1].toFixed(1) }}</span></div>
            } @empty { <p class="muted">Nothing stands out yet.</p> }
          </section>
          <section>
            <h2>Dislikes</h2>
            @for (r of p.dislikes; track r[0]) {
              <div class="bar-row"><span class="name">{{ r[0] }}</span><span class="bar"><i class="bad" [style.width.%]="pct(abs(r[1]), maxDislike())"></i></span><span class="num">{{ r[1].toFixed(1) }}</span></div>
            } @empty { <p class="muted">No skips yet.</p> }
          </section>
        </div>
        <section>
          <h2>How much each action counts</h2>
          <p class="muted">Rarer actions say more, so they weigh more.</p>
          @for (w of weights(); track w[0]) {
            <div class="bar-row"><span class="name">{{ w[0] }}</span><span class="bar"><i [style.width.%]="pct(w[1], maxWeight())"></i></span><span class="num">{{ w[1].toFixed(2) }}</span></div>
          }
        </section>
      }
    }
  `,
})
export class Taste {
  private readonly hub = inject(Hub);
  protected readonly p = signal<Profile | null>(null);
  protected readonly err = signal<string | null>(null);
  protected readonly weights = computed(() => Object.entries(this.p()?.weights ?? {}).sort((a, b) => b[1] - a[1]));
  protected readonly maxLike = computed(() => Math.max(...(this.p()?.likes ?? []).map((r) => r[1]), 0));
  protected readonly maxDislike = computed(() => Math.max(...(this.p()?.dislikes ?? []).map((r) => abs(r[1])), 0));
  protected readonly maxWeight = computed(() => Math.max(...this.weights().map((w) => w[1]), 0));

  constructor() {
    this.hub.bridge.taste().then((p) => this.p.set(p), (e) => this.err.set(message(e)));
  }

  protected readonly abs = Math.abs;

  protected pct(v: number, max: number) {
    return max > 0 ? Math.max(3, (v / max) * 100) : 0;
  }

  protected hours(h: number): string {
    return h >= 48 ? `${Math.round(h / 24)} days` : `${Math.round(h)} hours`;
  }
}
