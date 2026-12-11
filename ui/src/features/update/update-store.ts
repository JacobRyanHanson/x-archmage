/**
 * Updating the installed app to the latest GitHub release: the bridge's Updater status (its `updateStatus` events,
 * and `status()` on each connect). The update screen shows while it downloads, installs and restarts; once the new
 * version's bridge answers, the page reloads into it.
 */
import { create } from 'zustand';
import { updateApi } from '@/bridge/client';
import type { UpdateStatus } from '@/bridge/types';

interface UpdateStoreState {
  /** the bridge's last word; null until it answered (or a bridge without an updater) */
  status: UpdateStatus | null;
  /** a failure was read and closed */
  dismissed: boolean;
  /** a preview shows fixture data: the bridge's events leave it alone */
  preview: boolean;
}

export const useUpdate = create<UpdateStoreState>()(() => ({
  status: null,
  dismissed: false,
  preview: false,
}));

/** the page to load after the restart: this one, fresh from the new version */
let reload = () => location.reload();
export function setReloadForTest(next: () => void): void {
  reload = next;
}

/** an `updateStatus` event */
export function receiveUpdateStatus(status: UpdateStatus): void {
  if (useUpdate.getState().preview) return;
  useUpdate.setState({ status, dismissed: false });
}

/** on each connect to the bridge: after a restart for an update this is the new version, so load its page */
export async function loadUpdateStatus(): Promise<void> {
  if (useUpdate.getState().preview) return;
  if (useUpdate.getState().status?.state === 'RESTARTING') {
    reload();
    return;
  }
  const status = await updateApi<UpdateStatus>('status').catch(() => null);
  if (status && !useUpdate.getState().preview) useUpdate.setState({ status });
}

/** Not now: this run keeps the installed version; the next start tries again */
export async function skipUpdate(): Promise<void> {
  const status = await updateApi<UpdateStatus>('skip').catch(() => null);
  if (status && !useUpdate.getState().preview) useUpdate.setState({ status });
}

export const dismissUpdate = () => useUpdate.setState({ dismissed: true });

/** the update screen is up: an update is under way, or it failed and that hasn't been read yet */
export function updateShown(s: Pick<UpdateStoreState, 'status' | 'dismissed'>): boolean {
  const state = s.status?.state;
  return (
    state === 'DOWNLOADING' ||
    state === 'INSTALLING' ||
    state === 'RESTARTING' ||
    (state === 'FAILED' && !s.dismissed)
  );
}
