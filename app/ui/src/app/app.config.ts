import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { BRIDGE, Bridge } from './bridge/bridge';
import { MockBridge } from './bridge/mock.bridge';
import { TauriBridge } from './bridge/tauri.bridge';

/** Inside the desktop shell Tauri injects its internals; anywhere else (a browser, a test) the in-memory fake runs. */
export function chooseBridge(w: { __TAURI_INTERNALS__?: unknown; location?: { search: string } } = window): Bridge {
  if (w.__TAURI_INTERNALS__) return new TauriBridge();
  return new MockBridge({ empty: new URLSearchParams(w.location?.search ?? '').has('empty') });
}

export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners(), { provide: BRIDGE, useFactory: () => chooseBridge() }],
};
