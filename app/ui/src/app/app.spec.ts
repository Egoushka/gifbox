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

  it('names the skipped source and its variable', async () => {
    const { el, settle } = await mount();
    const input = el.querySelector<HTMLInputElement>('[data-testid=query]')!;
    input.value = 'facepalm';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(el.querySelector('[data-testid=skipped]')?.textContent).toContain('TENOR_API_KEY');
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
    const input = el.querySelector<HTMLInputElement>('[data-testid=env-TENOR_API_KEY]')!;
    input.value = 'test-tenor-value';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('[data-testid=env-save]')!.click();
    await settle();
    expect((await bridge.defs()).env['TENOR_API_KEY']).toBe(true);
    const clear = el.querySelector<HTMLButtonElement>('[data-testid=env-clear-TENOR_API_KEY]')!;
    clear.click();
    await settle();
    expect(clear.textContent).toContain('Confirm clear');
    expect((await bridge.defs()).env['TENOR_API_KEY']).toBe(true);
    clear.click();
    await settle();
    expect((await bridge.defs()).env['TENOR_API_KEY']).toBe(false);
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
});
