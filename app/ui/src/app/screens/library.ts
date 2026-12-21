import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Collection, LibraryItem } from '../bridge/types';
import { Hub, message } from '../hub';
import { Icon } from '../ui/icon';

/** A readable label for what happened to an item. */
function isMade(item: LibraryItem): boolean {
  return ['edit', 'meme', 'generated'].includes(item.source) || item.source.startsWith('gen:');
}

@Component({
  selector: 'gb-library',
  imports: [Icon],
  template: `
    <header class="head">
      <div>
        <h1>Library</h1>
        <p class="lead">Your saved favourites, things you made, and collections. Search, organize, copy or export them.</p>
      </div>
      <form class="row collection-new" (submit)="$event.preventDefault(); create()">
        <input data-testid="collection-name" type="text" placeholder="New collection" aria-label="New collection name"
          [value]="newName()" (input)="newName.set($any($event.target).value)" />
        <button type="submit" class="btn" data-testid="collection-create" [disabled]="!newName().trim()">
          <gb-icon name="plus" /> New collection
        </button>
      </form>
    </header>

    @if (err(); as e) { <p class="err" role="alert">{{ e }}</p> }

    <div class="library-tools">
      <div class="field compact">
        <gb-icon name="search" />
        <input data-testid="library-find" type="search" placeholder="Search your library" aria-label="Search your library"
          [value]="find()" (input)="find.set($any($event.target).value)" />
      </div>
      <div class="chips collection-chips" data-testid="collections" aria-label="Collections and filters">
        <button type="button" class="chip" [class.on]="filter() === 'all'" (click)="setFilter('all')">
          All {{ items().length }}
        </button>
        <button type="button" class="chip" [class.on]="filter() === 'fav'" (click)="setFilter('fav')">
          <gb-icon name="star" /> Favourites {{ favCount() }}
        </button>
        <button type="button" class="chip" [class.on]="filter() === 'made'" (click)="setFilter('made')">
          <gb-icon name="editor" /> Made {{ madeCount() }}
        </button>
        @for (c of collections(); track c.id) {
          <button type="button" class="chip" [class.on]="filter() === c.id" [attr.data-testid]="'collection-chip-' + c.id"
            (click)="setFilter(c.id)">
            <gb-icon name="folder" /> {{ c.name }} {{ c.count }}
          </button>
        }
      </div>
    </div>

    @if (activeCollection(); as c) {
      <div class="manage-bar" data-testid="collection-manage">
        <label class="inline">Collection name
          <input data-testid="collection-rename-input" type="text" [value]="renameTo()"
            (input)="renameTo.set($any($event.target).value)" />
        </label>
        <button type="button" class="btn" data-testid="collection-rename" [disabled]="!renameTo().trim()" (click)="rename()">
          Rename
        </button>
        <button type="button" class="btn danger" data-testid="collection-delete" (click)="removeCollection(c)">
          <gb-icon name="trash" /> {{ confirmDelete() ? 'Confirm delete' : 'Delete collection' }}
        </button>
      </div>
    }

    @if (filtered().length) {
      <section class="grid" data-testid="library-grid">
        @for (item of filtered(); track item.id) {
          <article class="card lib-card" data-testid="library-card" [attr.data-id]="item.id" [attr.data-kind]="item.kind ?? 'gif'">
            <button class="pic" type="button" (click)="copy(item)" [attr.aria-label]="'Copy ' + (item.title || 'item')">
              <img [src]="hub.bridge.src(item)" [alt]="item.title || 'untitled'" loading="lazy" draggable="false" />
              @if (item.kind === 'image') { <span class="kind-badge">Picture</span> }
              @if (item.favorite) { <span class="fav-badge" aria-label="Favourite"><gb-icon name="star" /></span> }
            </button>
            <div class="meta">
              <span class="t">{{ item.title || 'untitled' }}</span>
              <span class="s">{{ item.source }} · {{ item.kind === 'image' ? 'picture' : 'GIF' }} · {{ added(item.added_at) }}</span>
            </div>
            <div class="lib-togs">
              @for (c of collections(); track c.id) {
                <label class="check mini">
                  <input type="checkbox" [checked]="item.collections.includes(c.id)"
                    [attr.data-testid]="'item-collection-' + item.id + '-' + c.id"
                    (change)="toggleCollection(item, c.id, $any($event.target).checked)" />
                  {{ c.name }}
                </label>
              } @empty {
                <small class="muted">New collections appear here to file items.</small>
              }
            </div>
            <div class="acts">
              <button type="button" class="act" (click)="copy(item)" aria-label="Copy"><gb-icon name="copy" /><span>Copy</span></button>
              <button type="button" class="act" [class.on]="item.favorite" (click)="toggleFav(item)" aria-label="Favourite"><gb-icon name="star" /><span>{{ item.favorite ? 'Saved' : 'Save' }}</span></button>
              <button type="button" class="act" (click)="edit(item)" aria-label="Edit"><gb-icon name="editor" /><span>Edit</span></button>
              <button type="button" class="act" (click)="export(item)" aria-label="Export"><gb-icon name="download" /><span>Export</span></button>
            </div>
          </article>
        }
      </section>
    } @else if (loaded()) {
      <div class="empty-state" data-testid="library-empty">
        @if (items().length) {
          <p class="empty">Nothing matches that filter.</p>
          <div class="row center"><button type="button" class="btn" (click)="clearFilters()">Clear filters</button></div>
        } @else {
          <p class="empty">Nothing kept yet. Star something from Search, make a meme, or remix one.</p>
          <div class="row center">
            <button type="button" class="btn" (click)="hub.go('search')"><gb-icon name="search" /> Find something</button>
            <button type="button" class="btn" (click)="hub.go('remix')"><gb-icon name="remix" /> Open Remix</button>
          </div>
        }
      </div>
    }
  `,
})
export class Library {
  protected readonly hub = inject(Hub);
  protected readonly items = signal<LibraryItem[]>([]);
  protected readonly collections = signal<Collection[]>([]);
  protected readonly find = signal('');
  protected readonly filter = signal('all');
  protected readonly newName = signal('');
  protected readonly renameTo = signal('');
  protected readonly confirmDelete = signal(false);
  protected readonly loaded = signal(false);
  protected readonly err = signal<string | null>(null);

  protected readonly favCount = computed(() => this.items().filter((x) => x.favorite).length);
  protected readonly madeCount = computed(() => this.items().filter(isMade).length);
  protected readonly activeCollection = computed(() => {
    const f = this.filter();
    return f === 'all' || f === 'fav' || f === 'made' ? undefined : this.collections().find((c) => c.id === f);
  });
  protected readonly filtered = computed(() => {
    const words = this.find().toLowerCase().split(/\s+/).filter(Boolean);
    const f = this.filter();
    const names = new Map(this.collections().map((c) => [c.id, c.name.toLowerCase()]));
    return this.items().filter((item) => {
      if (f === 'fav' && !item.favorite) return false;
      if (f === 'made' && !isMade(item)) return false;
      if (f !== 'all' && f !== 'fav' && f !== 'made' && !item.collections.includes(f)) return false;
      if (!words.length) return true;
      const colNames = item.collections.map((id) => names.get(id) ?? '').join(' ');
      const hay = `${item.title} ${item.source} ${(item.tags ?? []).join(' ')} ${colNames}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  });

  private lastVersion = 0;

  constructor() {
    this.lastVersion = this.hub.libraryVersion();
    void this.reload();
    effect(() => {
      const version = this.hub.libraryVersion();
      untracked(() => {
        if (version !== this.lastVersion) {
          this.lastVersion = version;
          void this.reload();
        }
      });
    });
  }

  protected async reload() {
    try {
      const [items, cols] = await Promise.all([this.hub.bridge.library(), this.hub.bridge.collections()]);
      this.items.set(items);
      this.collections.set(cols);
      const active = this.activeCollection();
      if (active) {
        const fresh = cols.find((c) => c.id === active.id);
        if (!fresh) this.filter.set('all');
        else this.renameTo.set(fresh.name);
      }
      this.loaded.set(true);
    } catch (e) {
      this.err.set(message(e));
      this.loaded.set(true);
    }
  }

  protected added(ts: number): string {
    return ts ? new Date(ts).toLocaleDateString() : 'kept';
  }

  protected setFilter(id: string) {
    this.filter.set(id);
    this.confirmDelete.set(false);
    const c = this.collections().find((x) => x.id === id);
    this.renameTo.set(c?.name ?? '');
  }

  protected clearFilters() {
    this.find.set('');
    this.setFilter('all');
  }

  protected async create() {
    const name = this.newName().trim();
    if (!name) return;
    this.err.set(null);
    try {
      const c = await this.hub.bridge.createCollection(name);
      this.newName.set('');
      await this.reload();
      // Stay on the current view so items are visible to file into the new collection.
      if (c && this.filter() === 'all') this.setFilter('all');
    } catch (e) {
      this.err.set(message(e));
    }
  }

  protected async rename() {
    const c = this.activeCollection();
    const name = this.renameTo().trim();
    if (!c || !name) return;
    this.err.set(null);
    try {
      await this.hub.bridge.renameCollection(c.id, name);
      await this.reload();
    } catch (e) {
      this.err.set(message(e));
    }
  }

  protected async removeCollection(c: Collection) {
    if (!this.confirmDelete()) {
      this.confirmDelete.set(true);
      return;
    }
    this.err.set(null);
    try {
      await this.hub.bridge.deleteCollection(c.id);
      this.confirmDelete.set(false);
      this.filter.set('all');
      await this.reload();
    } catch (e) {
      this.err.set(message(e));
    }
  }

  protected async toggleCollection(item: LibraryItem, collectionId: string, on: boolean) {
    this.err.set(null);
    try {
      await this.hub.bridge.setCollectionItem(collectionId, item.id, on);
      await this.reload();
    } catch (e) {
      this.err.set(message(e));
    }
  }

  protected async toggleFav(item: LibraryItem) {
    await this.hub.toggleFav(item);
    await this.reload();
  }

  protected copy(item: LibraryItem) {
    void this.hub.copyItem(item, 'copied from the library');
  }

  protected edit(item: LibraryItem) {
    this.hub.edit(item);
  }

  protected export(item: LibraryItem) {
    void this.hub.exportItem(item);
  }
}
