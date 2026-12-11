/** Fixture UpdateStatus values for the update screen's previews (updateFixtures.tsx). */
import type { UpdateStatus } from '@/bridge/types';

const base = {
  current: '1.2.4',
  latest: '1.2.5',
  total: 118_400_000,
  releaseUrl: 'https://github.com/JacobRyanHanson/x-archmage/releases/latest',
};

export const UPDATE_FIXTURES: Record<string, { label: string; status: UpdateStatus }> = {
  update: {
    label: 'Update — downloading the latest release at start',
    status: { ...base, state: 'DOWNLOADING', received: 47_300_000 },
  },
  'update-installing': {
    label: 'Update — checked and installing',
    status: { ...base, state: 'INSTALLING', received: base.total },
  },
  'update-restarting': {
    label: 'Update — restarting into the new version',
    status: { ...base, state: 'RESTARTING', received: base.total },
  },
  'update-failed': {
    label: "Update — couldn't update",
    status: {
      ...base,
      state: 'FAILED',
      received: 0,
      message: "Archmage can't write to its own folder (C:\\Program Files), so it can't update itself.",
    },
  },
};
