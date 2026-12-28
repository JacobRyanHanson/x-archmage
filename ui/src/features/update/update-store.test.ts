import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateStatus } from '@/bridge/types';
import {
  dismissUpdate,
  loadUpdateStatus,
  receiveUpdateStatus,
  setReloadForTest,
  updateShown,
  useUpdate,
} from './update-store';

const status = (state: UpdateStatus['state']): UpdateStatus => ({
  state,
  current: '1.2.4',
  latest: '1.2.5',
  received: 0,
  total: 0,
});

vi.mock('@/bridge/client', () => ({
  updateApi: vi.fn(async () => status('UP_TO_DATE')),
}));

describe('update store', () => {
  const reload = vi.fn();
  beforeEach(() => {
    reload.mockClear();
    setReloadForTest(reload);
    useUpdate.setState({ status: null, dismissed: false, preview: false });
  });

  it('shows the update screen while updating, and a failure until it is closed', () => {
    receiveUpdateStatus(status('CHECKING'));
    expect(updateShown(useUpdate.getState())).toBe(false);
    receiveUpdateStatus(status('DOWNLOADING'));
    expect(updateShown(useUpdate.getState())).toBe(true);
    receiveUpdateStatus(status('FAILED'));
    expect(updateShown(useUpdate.getState())).toBe(true);
    dismissUpdate();
    expect(updateShown(useUpdate.getState())).toBe(false);
  });

  it('asks while a hosted server holds the update back', () => {
    receiveUpdateStatus(status('HOSTING'));
    expect(updateShown(useUpdate.getState())).toBe(true);
    receiveUpdateStatus(status('SKIPPED'));
    expect(updateShown(useUpdate.getState())).toBe(false);
  });

  it('reloads into the new version when the bridge answers again after the restart', async () => {
    receiveUpdateStatus(status('RESTARTING'));
    await loadUpdateStatus();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('only asks for the status on an ordinary connect', async () => {
    await loadUpdateStatus();
    expect(reload).not.toHaveBeenCalled();
    expect(useUpdate.getState().status?.state).toBe('UP_TO_DATE');
  });

  it('leaves a preview alone', () => {
    useUpdate.setState({ preview: true, status: status('INSTALLING') });
    receiveUpdateStatus(status('UP_TO_DATE'));
    expect(useUpdate.getState().status?.state).toBe('INSTALLING');
  });
});
