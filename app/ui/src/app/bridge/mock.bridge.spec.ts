import { MockBridge } from './mock.bridge';
import { chooseBridge } from '../app.config';

describe('MockBridge', () => {
  it('ranks by the words asked for and says which source was skipped, naming the variable', async () => {
    const b = new MockBridge({ latency: 0 });
    const out = await b.search('happy dance');
    expect(out.hits.length).toBeGreaterThan(0);
    expect(out.hits[0].title.toLowerCase()).toContain('dance');
    expect(out.skipped).toEqual([{ provider: 'tenor', reason: 'needs TENOR_API_KEY' }]);
  });

  it('finds nothing for words no GIF has', async () => {
    const b = new MockBridge({ latency: 0 });
    expect((await b.search('zzzz qqqq')).hits).toEqual([]);
  });

  it('records a pick and its copy with a reason, newest first', async () => {
    const b = new MockBridge({ latency: 0, empty: true });
    const top = (await b.search('facepalm')).hits[0];
    const made = await b.pick(top.id, { copy: true, reason: 'picked #1 for "facepalm"' });
    expect(made.copied).toBe(true);
    expect(b.clipboard).toBe(top.id);
    const kinds = (await b.history()).map((e) => e.kind);
    expect(kinds.slice(0, 3)).toEqual(['copy', 'pick', 'search']);
    expect((await b.history('copy'))[0].reason).toBe('picked #1 for "facepalm"');
  });

  it('credits an idea variant in the lab when it is searched and picked', async () => {
    const b = new MockBridge({ latency: 0, empty: true });
    const [v] = await b.ideas('happy dance');
    const hit = (await b.search(v.text, { via: v.id })).hits[0];
    await b.pick(hit.id, { copy: true, via: v.id });
    const row = (await b.lab()).find((r) => r.variant === v.id);
    expect(row).toMatchObject({ searched: 1, picked: 1 });
  });

  it('has no taste before any history, and builds it from what was picked', async () => {
    const b = new MockBridge({ latency: 0, empty: true });
    expect((await b.taste()).events_seen).toBe(0);
    const hit = (await b.search('victory')).hits[0];
    await b.pick(hit.id, { copy: true });
    const p = await b.taste();
    expect(p.events_seen).toBeGreaterThan(0);
    expect(p.likes.map((l) => l[0])).toContain('victory');
  });

  it('previews an edit without recording it, and records the edit when it is made', async () => {
    const b = new MockBridge({ latency: 0, empty: true });
    const g = (await b.search('happy')).hits[0];
    const before = (await b.history()).length;
    const p = await b.preview(g.id, [{ op: 'caption', top: 'HI' }]);
    expect(p.src).toContain('data:');
    expect((await b.history()).length).toBe(before);
    await b.edit(g.id, [{ op: 'caption', top: 'HI' }], { copy: false });
    expect((await b.history('edit')).length).toBe(1);
  });

  it('adds a generation cost to the spend ledger as a plain number', async () => {
    const b = new MockBridge({ latency: 0, empty: true });
    await b.generate('a cat', { generator: 'openai-images', enhance: false, copy: true });
    expect((await b.spend()).reduce((a, r) => a + r.cost, 0)).toBeCloseTo(0.04);
  });

  it('finds history by words across events and gifs', async () => {
    const b = new MockBridge({ latency: 0 });
    const hits = await b.history(undefined, 'party time');
    expect(hits.length).toBe(1);
    expect(hits[0].via).toBe('v-demo2');
    const sleepy = await b.history(undefined, 'coffee');
    expect(sleepy.some((e) => e.kind === 'skip')).toBe(true);
  });

  it('undoes the newest step and rolls favourites back', async () => {
    const b = new MockBridge({ latency: 0, empty: true });
    const hit = (await b.search('facepalm')).hits[0];
    await b.favorite(hit.id, true, 'kept');
    expect((await b.favorites()).map((g) => g.id)).toEqual([hit.id]);
    const removed = await b.undo('changed my mind');
    expect(removed?.kind).toBe('favorite');
    expect(await b.favorites()).toEqual([]);
    const ev = await b.history();
    expect(ev[0].kind).toBe('undo');
    expect(ev[0].reason).toBe('changed my mind');
    expect(await b.undo('empty')).not.toBeNull(); // drops the search before it
    expect(await b.undo('again')).toBeNull();
  });

  it('prepares the local folder, clears keys, and applies a saved hotkey', async () => {
    const b = new MockBridge({ latency: 0 });
    expect((await b.defs()).env['GIPHY_API_KEY']).toBe(false);
    await b.saveEnv([{ name: 'GIPHY_API_KEY', value: 'mock-key' }]);
    expect((await b.defs()).env['GIPHY_API_KEY']).toBe(true);
    expect((await b.doctor()).find((c) => c.what === 'provider giphy')?.level).toBe('ok');
    await b.clearEnv(['GIPHY_API_KEY']);
    expect((await b.defs()).env['GIPHY_API_KEY']).toBe(false);
    const folder = await b.prepareFolder();
    expect(folder.path).toBe('~/Pictures/gifs');
    expect((await b.defs()).env['GIFBOX_FOLDER']).toBe(true);
    expect((await b.doctor()).find((c) => c.what === 'provider local')?.level).toBe('ok');
    await b.saveEnv([{ name: 'GIFBOX_HOTKEY', value: 'Alt+Space' }]);
    expect(await b.reloadHotkey()).toBe('Alt+Space');
    await b.clearEnv(['GIFBOX_HOTKEY']);
    expect(await b.reloadHotkey()).toBe('CommandOrControl+Shift+G');
  });

  it('searches pictures, keeps picture edits as pictures, and saves library collections and exports', async () => {
    const b = new MockBridge({ latency: 0 });
    const pictures = await b.search('cat');
    expect(pictures.hits.some((g) => g.kind === 'image')).toBe(true);
    expect(pictures.hits.some((g) => (g.kind ?? 'gif') === 'gif')).toBe(true);
    const p = pictures.hits.find((g) => g.kind === 'image')!;
    const edited = await b.edit(p.id, [{ op: 'rotate', degrees: 90 }, { op: 'caption', top: 'HI' }], { copy: true });
    expect(edited.gif.kind).toBe('image');
    expect(edited.path).toMatch(/\.png$/);

    await b.favorite(p.id, true, 'kept a picture');
    const col = await b.createCollection('Reactions', 'made a collection');
    await b.setCollectionItem(col.id, p.id, true, 'filed it');
    expect((await b.library('reactions')).map((x) => x.id)).toContain(p.id);
    const renamed = await b.renameCollection(col.id, 'Mood', 'renamed it');
    expect(renamed.name).toBe('Mood');
    expect((await b.library('mood')).map((x) => x.id)).toContain(p.id);

    const exported = await b.exportItem(p.id, 'exported a picture');
    expect(exported.path).toMatch(/\.png$/);
    expect(b.exported.at(-1)?.id).toBe(p.id);
    await b.deleteCollection(col.id, 'deleted it');
    expect(await b.collections()).toEqual([]);

    expect(await b.ignoreNotice('setup', true, 'dismissed forever')).toEqual(['setup']);
    expect(await b.ignoredNotices()).toEqual(['setup']);
    expect(await b.ignoreNotice('setup', false, 'showed it again')).toEqual([]);
  });
});

describe('chooseBridge', () => {
  it('uses the mock in a browser and the Tauri bridge when Tauri injects its internals', () => {
    expect(chooseBridge({ location: { search: '' } }).kind).toBe('mock');
    expect(chooseBridge({ __TAURI_INTERNALS__: {} }).kind).toBe('tauri');
  });
});
