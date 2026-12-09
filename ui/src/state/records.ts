/** Helpers for stores that keep their items in a record by id (drafts, deck editors…). */

type Change<T> = Partial<T> | ((item: T) => Partial<T>);

/**
 * `patch(id, change)` for the record at `store[field]`: merges the change (or what the function makes of the item)
 * into that item; an id that isn't there changes nothing.
 */
export function recordPatcher<K extends string, T extends object>(
  store: { setState: (update: (state: Record<K, Record<string, T>>) => object) => void },
  field: K,
): (id: string, change: Change<T>) => void {
  return (id, change) =>
    store.setState((state) => {
      const item = state[field][id];
      if (!item) return state;
      const next = typeof change === 'function' ? change(item) : change;
      return { [field]: { ...state[field], [id]: { ...item, ...next } } };
    });
}
