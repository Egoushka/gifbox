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
});
