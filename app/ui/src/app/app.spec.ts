import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { BRIDGE } from './bridge/bridge';
import { MockBridge } from './bridge/mock.bridge';

async function mount(opts: { empty?: boolean } = {}) {
  const bridge = new MockBridge({ latency: 0, ...opts });
  TestBed.configureTestingModule({ providers: [{ provide: BRIDGE, useValue: bridge }] });
  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  };
  await settle();
  return { bridge, fixture, el, settle };
}

describe('App', () => {
  it('shows a copied confirmation after typing a query and pressing Enter', async () => {
    const { bridge, el, settle } = await mount();
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    expect(el.querySelector('[data-testid=copied]')).toBeNull();
    input.value = 'happy dance';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(el.querySelectorAll('[data-testid=card]').length).toBeGreaterThan(0);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');
    expect(bridge.clipboard).not.toBeNull();
  });

  it('copies the selected result from the primary button', async () => {
    const { bridge, el, settle } = await mount();
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'happy dance';
    input.dispatchEvent(new Event('input'));
    await settle();
    const copy = el.querySelector<HTMLButtonElement>('[data-testid=copy-selected]')!;
    expect(copy).not.toBeNull();
    copy.click();
    await settle();
    expect(bridge.clipboard).not.toBeNull();
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');
  });

  it('names the skipped source and its variable', async () => {
    const { el, settle } = await mount();
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'facepalm';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(el.querySelector('[data-testid=skipped]')?.textContent).toContain('GIPHY_API_KEY');
  });

  it('says "No history yet" on the Taste screen when there is no history', async () => {
    const { el, settle } = await mount({ empty: true });
    el.querySelector<HTMLButtonElement>('[data-testid=nav-taste]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=taste-empty]')?.textContent).toContain('No history yet');
  });

  it('shows every history kind newest first on the History screen', async () => {
    const { el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-history]')!.click();
    await settle();
    expect(el.querySelectorAll('[data-testid=events] li').length).toBeGreaterThan(3);
  });

  it('finds history by text', async () => {
    const { el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-history]')!.click();
    await settle();
    const all = el.querySelectorAll('[data-testid=events] li').length;
    const input = el.querySelector<HTMLInputElement>('[data-testid=history-find]')!;
    input.value = 'party time';
    input.dispatchEvent(new Event('input'));
    await settle();
    const rows = el.querySelectorAll('[data-testid=events] li');
    expect(rows.length).toBe(1);
    expect(rows.length).toBeLessThan(all);
    expect(rows[0].textContent).toContain('party time');
  });

  it('saves keys from Settings without showing them again', async () => {
    const { bridge, el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-settings]')!.click();
    await settle();
    const input = el.querySelector<HTMLInputElement>('[data-testid=env-GIPHY_API_KEY]')!;
    expect(input.type).toBe('password');
    input.value = 'test-key-123';
    input.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=env-save]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=env-saved]')?.textContent).toContain('Saved');
    expect((await bridge.defs()).env['GIPHY_API_KEY']).toBe(true);
    expect((el.querySelector<HTMLInputElement>('[data-testid=env-GIPHY_API_KEY]')!).value).toBe('');
  });

  it('uses a GIF again from history and undoes the last step', async () => {
    const { bridge, el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-history]')!.click();
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=reuse]')!.click();
    await settle();
    expect(bridge.clipboard).not.toBeNull();
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');
    el.querySelector<HTMLButtonElement>('[data-testid=undo]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=events] .kind')?.textContent).toContain('undo');
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Undid');
  });

  it('shows setup status and recent searches on the landing screen', async () => {
    const { el, settle } = await mount();
    expect(el.querySelector('[data-testid=setup-banner]')?.textContent).toContain('finish setup');
    expect(el.querySelector('[data-testid=setup-pill]')?.textContent).toContain('to set up');
    const recent = el.querySelector('[data-testid=recent]')!;
    expect(recent.textContent).toContain('facepalm');
    const chip = [...recent.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent?.trim() === 'facepalm')!;
    chip.click();
    await settle();
    expect(el.querySelector<HTMLInputElement>('[data-testid=query]')!.value).toBe('facepalm');
    expect(el.querySelectorAll('[data-testid=card]').length).toBeGreaterThan(0);
  });

  it('opens the command palette with Ctrl+K and runs a screen command', async () => {
    const { el, settle } = await mount();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await settle();
    const box = el.querySelector<HTMLInputElement>('[data-testid=palette-input]')!;
    expect(box).not.toBeNull();
    box.value = 'settings';
    box.dispatchEvent(new Event('input'));
    await settle();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(el.querySelector('[data-testid=palette-input]')).toBeNull();
    expect(el.querySelector('[data-testid=nav-settings]')?.getAttribute('aria-current')).toBe('page');
    expect(el.querySelector('[data-testid=setup-overview]')).not.toBeNull();
  });

  it('creates the default local GIF folder from Settings and updates readiness', async () => {
    const { bridge, el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-settings]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=doctor]')?.textContent).toContain('does not exist yet');
    el.querySelector<HTMLButtonElement>('[data-testid=folder-create]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=folder-ready]')?.textContent).toContain('~/Pictures/gifs');
    expect((await bridge.defs()).env['GIFBOX_FOLDER']).toBe(true);
    expect(el.querySelector('[data-testid=doctor]')?.textContent).not.toContain('does not exist yet');
  });

  it('clears a stored key only after a second confirmation click', async () => {
    const { bridge, el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-settings]')!.click();
    await settle();
    const input = el.querySelector<HTMLInputElement>('[data-testid=env-GIPHY_API_KEY]')!;
    input.value = 'test-giphy-value';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('[data-testid=env-save]')!.click();
    await settle();
    expect((await bridge.defs()).env['GIPHY_API_KEY']).toBe(true);
    const clear = el.querySelector<HTMLButtonElement>('[data-testid=env-clear-GIPHY_API_KEY]')!;
    clear.click();
    await settle();
    expect(clear.textContent).toContain('Confirm clear');
    expect((await bridge.defs()).env['GIPHY_API_KEY']).toBe(true);
    clear.click();
    await settle();
    expect((await bridge.defs()).env['GIPHY_API_KEY']).toBe(false);
    expect(el.querySelector('[data-testid=env-saved]')?.textContent).toContain('cleared');
  });

  it('saves and applies a new global hotkey from Settings', async () => {
    const { bridge, el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-settings]')!.click();
    await settle();
    const input = el.querySelector<HTMLInputElement>('[data-testid=env-GIFBOX_HOTKEY]')!;
    input.value = 'Alt+Space';
    input.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=env-save]')!.click();
    await settle();
    expect(await bridge.reloadHotkey()).toBe('Alt+Space');
    expect(el.querySelector('[data-testid=setup-overview]')?.textContent).toContain('Alt+Space');
    expect(el.querySelector<HTMLInputElement>('[data-testid=env-GIFBOX_HOTKEY]')!.value).toBe('');
  });

  it('keeps the window open after copying a result', async () => {
    const { bridge, el, settle } = await mount();
    const hide = vi.spyOn(bridge, 'hide');
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'happy dance';
    input.dispatchEvent(new Event('input'));
    await settle();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');
    expect(hide).not.toHaveBeenCalled();
  });

  it('dismisses setup and skipped notices forever, and restores them from Settings', async () => {
    const { bridge, el, settle } = await mount();
    expect(el.querySelector('[data-testid=setup-banner]')).not.toBeNull();
    expect(el.querySelector('[data-testid=setup-pill]')).not.toBeNull();

    el.querySelector<HTMLButtonElement>('[data-testid=dismiss-setup-pill]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=setup-pill]')).toBeNull();
    expect(el.querySelector('[data-testid=setup-banner]')).toBeNull();
    expect(await bridge.ignoredNotices()).toContain('setup');

    el.querySelector<HTMLButtonElement>('[data-testid=nav-settings]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=toggle-setup-notice]')?.textContent).toContain('Show setup reminder');
    el.querySelector<HTMLButtonElement>('[data-testid=toggle-setup-notice]')!.click();
    await settle();
    expect(await bridge.ignoredNotices()).not.toContain('setup');
    el.querySelector<HTMLButtonElement>('[data-testid=nav-search]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=setup-banner]')).not.toBeNull();

    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'happy dance';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(el.querySelector('[data-testid=skipped]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid=dismiss-skipped]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=skipped]')).toBeNull();
    expect(await bridge.ignoredNotices()).toContain('skipped');

    el.querySelector<HTMLButtonElement>('[data-testid=nav-settings]')!.click();
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=toggle-skipped-notice]')!.click();
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-search]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=skipped]')).not.toBeNull();
  });

  it('searches still pictures alongside GIFs and filters them', async () => {
    const { el, settle } = await mount();
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'cat';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(el.querySelectorAll('[data-testid=card]').length).toBeGreaterThan(1);
    expect(el.querySelector('[data-testid=kind-badge]')?.textContent).toContain('Picture');
    el.querySelector<HTMLButtonElement>('[data-testid=filter-image]')!.click();
    await settle();
    const pictures = el.querySelectorAll('[data-testid=card]');
    expect(pictures.length).toBeGreaterThan(0);
    expect([...pictures].every((c) => c.querySelector('[data-testid=kind-badge]'))).toBe(true);
    el.querySelector<HTMLButtonElement>('[data-testid=filter-gif]')!.click();
    await settle();
    const gifs = el.querySelectorAll('[data-testid=card]');
    expect(gifs.length).toBeGreaterThan(0);
    expect([...gifs].every((c) => !c.querySelector('[data-testid=kind-badge]'))).toBe(true);
  });

  it('creates, renames, files into and deletes a library collection, and exports an item', async () => {
    const { bridge, el, settle } = await mount();
    el.querySelector<HTMLButtonElement>('[data-testid=nav-library]')!.click();
    await settle();
    expect(el.querySelectorAll('[data-testid=library-card]').length).toBe(1);

    const name = el.querySelector<HTMLInputElement>('[data-testid=collection-name]')!;
    name.value = 'Reactions';
    name.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=collection-create]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=collections]')?.textContent).toContain('Reactions');
    expect(el.querySelector('[data-testid=collection-manage]')).toBeNull();

    const box = el.querySelector<HTMLInputElement>('[data-testid=item-collection-a3-col-1]')!;
    expect(box).not.toBeNull();
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle();
    expect((await bridge.collections())[0].count).toBe(1);

    el.querySelector<HTMLButtonElement>('[data-testid=collection-chip-col-1]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=collection-manage]')).not.toBeNull();
    expect(el.querySelectorAll('[data-testid=library-card]').length).toBe(1);

    const rename = el.querySelector<HTMLInputElement>('[data-testid=collection-rename-input]')!;
    rename.value = 'Mood';
    rename.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=collection-rename]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=collections]')?.textContent).toContain('Mood');

    el.querySelector<HTMLButtonElement>('[data-testid=library-card] button[aria-label=Export]')!.click();
    await settle();
    expect(bridge.exported.map((x) => x.id)).toContain('a3');
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Exported');

    el.querySelector<HTMLButtonElement>('[data-testid=library-card] button[aria-label=Copy]')!.click();
    await settle();
    expect(bridge.clipboard).toBe('a3');
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');

    const del = el.querySelector<HTMLButtonElement>('[data-testid=collection-delete]')!;
    del.click();
    await settle();
    expect(del.textContent).toContain('Confirm delete');
    expect(await bridge.collections()).toHaveLength(1);
    del.click();
    await settle();
    expect(await bridge.collections()).toHaveLength(0);
    expect(el.querySelector('[data-testid=collection-manage]')).toBeNull();
  });

  it('edits still pictures with rotate, flip, colour and captions, keeping them pictures', async () => {
    const { bridge, el, settle } = await mount();
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'cat';
    input.dispatchEvent(new Event('input'));
    await settle();
    const pictureCard = [...el.querySelectorAll('[data-testid=card]')].find((c) => c.querySelector('[data-testid=kind-badge]'))!;
    expect(pictureCard).toBeDefined();
    pictureCard.querySelector<HTMLButtonElement>('button[aria-label=Edit]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=preview]')?.textContent).toContain('picture');
    expect(el.querySelector('[data-testid=speed]')).toBeNull();

    el.querySelector<HTMLButtonElement>('[data-testid=rotate]')!.click();
    const flip = el.querySelector<HTMLInputElement>('[data-testid=flip-h]')!;
    flip.checked = true;
    flip.dispatchEvent(new Event('change'));
    const bright = el.querySelector<HTMLInputElement>('[data-testid=brightness]')!;
    bright.value = '1.2';
    bright.dispatchEvent(new Event('input'));
    const top = el.querySelector<HTMLInputElement>('[data-testid=top]')!;
    top.value = 'JUDGING YOU';
    top.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=make]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');
    const editEvent = (await bridge.history('edit'))[0];
    expect(editEvent.kind).toBe('edit');
    expect(bridge.clipboard).not.toBeNull();
    const edited = (await bridge.gifs([bridge.clipboard!]))[0];
    expect(edited.kind).toBe('image');
    expect(edited.title).toContain('JUDGING YOU');

    el.querySelector<HTMLButtonElement>('[data-testid=nav-library]')!.click();
    await settle();
    const made = [...el.querySelectorAll<HTMLElement>('[data-testid=library-card]')].find((c) => c.dataset['id'] === edited.id);
    expect(made).toBeDefined();
    expect(made!.dataset['kind']).toBe('image');
  });

  it('remixes a library item into a new meme and adds it to the library', async () => {
    const { bridge, el, settle } = await mount();
    await bridge.favorite('p1', true);
    el.querySelector<HTMLButtonElement>('[data-testid=nav-remix]')!.click();
    await settle();
    const picture = el.querySelector<HTMLButtonElement>('[data-testid=remix-source][data-id=p1]')!;
    expect(picture).not.toBeNull();
    picture.click();
    await settle();
    expect(el.querySelector('[data-testid=remix-recipe-speed]')).toBeNull();
    expect(el.querySelector('[data-testid=remix-recipe-reverse]')).toBeNull();
    expect(el.querySelector('[data-testid=remix-recipe-caption]')).not.toBeNull();

    el.querySelector<HTMLButtonElement>('[data-testid=remix-make]')!.click();
    await settle();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('caption');

    const top = el.querySelector<HTMLInputElement>('[data-testid=remix-top]')!;
    top.value = 'MEOW';
    top.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid=remix-make]')!.click();
    await settle();
    expect(el.querySelector('[data-testid=remix-result]')).not.toBeNull();
    expect(el.querySelector('[data-testid=copied]')?.textContent).toContain('Copied');
    const edited = (await bridge.gifs([bridge.clipboard!]))[0];
    expect(edited.source).toBe('edit');
    expect(edited.kind).toBe('image');
    expect((await bridge.library()).some((x) => x.id === edited.id)).toBe(true);
  });
});
