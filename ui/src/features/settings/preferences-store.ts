import { create } from 'zustand';

/** whether Preferences is open (one dialog for the whole app, opened from the home, lobby and game screens) */
export const usePreferencesDialog = create<{ open: boolean }>()(() => ({ open: false }));

export const openPreferences = () => usePreferencesDialog.setState({ open: true });
export const closePreferences = () => usePreferencesDialog.setState({ open: false });
