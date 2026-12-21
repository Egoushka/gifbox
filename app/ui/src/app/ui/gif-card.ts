import { Component, computed, inject, input, output } from '@angular/core';
import { Gif } from '../bridge/types';
import { Hub } from '../hub';
import { Icon } from './icon';

/** One media tile: click uses it, the small buttons favourite, edit or say "not this one". */
@Component({
  selector: 'gb-card',
  imports: [Icon],
  template: `
    <article class="card" [class.sel]="selected()" [attr.data-testid]="'card'">
      <button class="pic" type="button" (click)="use.emit()" [attr.aria-label]="'Use ' + gif().title">
        <img [src]="src()" [alt]="gif().title" loading="lazy" draggable="false" />
        @if (gif().kind === 'image') { <span class="kind-badge" data-testid="kind-badge">Picture</span> }
        @if (index() !== null && index()! < 9) { <kbd class="hot">{{ index()! + 1 }}</kbd> }
      </button>
      <div class="meta">
        <span class="t">{{ gif().title || 'untitled' }}</span>
        <span class="s">{{ gif().source }} · {{ gif().kind === 'image' ? 'picture' : 'GIF' }}</span>
      </div>
      <div class="acts">
        <button type="button" class="act" [class.on]="fav()" (click)="favourite.emit()" aria-label="Favourite"><gb-icon name="star" /><span>{{ fav() ? 'Saved' : 'Save' }}</span></button>
        <button type="button" class="act" (click)="edit.emit()" aria-label="Edit"><gb-icon name="editor" /><span>Edit</span></button>
        @if (skippable()) {
          <button type="button" class="act" (click)="skip.emit()" aria-label="Not what I meant"><gb-icon name="skip" /><span>Hide</span></button>
        }
      </div>
    </article>
  `,
})
export class GifCard {
  private readonly hub = inject(Hub);
  readonly gif = input.required<Gif>();
  readonly index = input<number | null>(null);
  readonly selected = input(false);
  readonly fav = input(false);
  readonly skippable = input(true);
  readonly use = output<void>();
  readonly favourite = output<void>();
  readonly edit = output<void>();
  readonly skip = output<void>();
  readonly src = computed(() => this.hub.bridge.src(this.gif()));
}
