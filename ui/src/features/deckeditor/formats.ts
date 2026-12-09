/** The set/format list (ConstructedFormats.getTypes(false)) the card search and the deck generator choose from. */
import { useEffect, useState } from 'react';
import { bridgeApi } from '@/bridge/client';

export interface Format {
  name: string;
  /** the sets it stands for; none for "- All Sets" (no set filter) */
  setCodes: string[];
}

export const ALL_SETS = '- All Sets';

let cache: Format[] | null = null;
/** one request however many pickers ask at once */
let inflight: Promise<Format[]> | null = null;

/** the list, fetched once from the bridge (null while loading; just All Sets if the bridge can't say) */
export function useFormats(): Format[] | null {
  const [formats, setFormats] = useState<Format[] | null>(cache);
  useEffect(() => {
    if (cache) return;
    inflight ??= bridgeApi<Format[]>('constructedFormats').finally(() => (inflight = null));
    void inflight
      .then((list) => {
        cache = list;
        setFormats(list);
      })
      .catch(() => setFormats([{ name: ALL_SETS, setCodes: [] }]));
  }, []);
  return formats;
}

/** the union of the chosen entries' sets */
export function setCodesOf(formats: Format[] | null, chosen: string[]): string[] {
  const byName = new Map((formats ?? []).map((f) => [f.name, f.setCodes] as const));
  return [...new Set(chosen.flatMap((name) => byName.get(name) ?? []))];
}
