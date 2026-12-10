/** The search Preferences' rows answer to (SettingsSearch in settings.tsx provides it). */
import { createContext, useContext } from 'react';

export const SearchQuery = createContext('');

/** whether text matches the search around it (everything matches no search) */
export function useSearchMatch(): (text: string) => boolean {
  const query = useContext(SearchQuery);
  return (text) => !query || text.toLowerCase().includes(query);
}
