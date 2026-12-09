/**
 * Pictures the player uploads for themselves: any number of avatars and table backgrounds. They stay in this browser
 * (IndexedDB, as resized images). XMage only sends built-in avatar numbers, so other players see the chosen avatar
 * picture only on a server hosted with Archmage (shareAvatar); elsewhere they see the built-in one.
 */
import { create } from 'zustand';
import { BUILT_IN_TABLES, usePrefs, type TableBackground } from './prefs';

export type CustomImageKind = 'avatar' | 'table';

/** the longest side each is stored at; an avatar is cropped square */
const SIZE: Record<CustomImageKind, number> = { avatar: 256, table: 2560 };

export interface Picture {
  /** stored under `<kind>:<id>`; a table background picks it as `custom:<id>`, the avatar pref by its id */
  id: string;
  url: string;
}

/** object URLs of the stored pictures of each kind, oldest first */
export const useCustomImages = create<Record<CustomImageKind, Picture[]>>(() => ({ avatar: [], table: [] }));

/** the table background value that picks a table picture */
export const customTableId = (id: string) => `custom:${id}` as const;

const DB = 'archmage-images';
const STORE = 'images';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open the picture store'));
  });
}

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = act(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error ?? new Error('Could not use the picture store'));
    });
  } finally {
    db.close();
  }
}

/** the game's table draws the chosen picture from --custom-table-img (.table-custom) */
function applyTable() {
  const chosen = usePrefs.getState().tableBackground;
  const url = useCustomImages.getState().table.find((t) => customTableId(t.id) === chosen)?.url;
  document.documentElement.style.setProperty('--custom-table-img', url ? `url("${url}")` : 'none');
}

/** a new id that sorts after the ones before it */
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** a picture from before there could be several (stored under the bare kind) becomes the first one; its new id */
async function migrateSingle(keys: IDBValidKey[], kind: CustomImageKind): Promise<string | null> {
  if (!keys.includes(kind)) return null;
  const blob = await run<Blob>('readonly', (s) => s.get(kind));
  const id = newId();
  await run('readwrite', (s) => s.put(blob, `${kind}:${id}`));
  await run('readwrite', (s) => s.delete(kind));
  keys.push(`${kind}:${id}`);
  return id;
}

async function loadKind(keys: IDBValidKey[], kind: CustomImageKind): Promise<Picture[]> {
  const ids = keys
    .map(String)
    .filter((k) => k.startsWith(`${kind}:`))
    .map((k) => k.slice(kind.length + 1))
    .sort();
  const pictures: Picture[] = [];
  for (const id of ids) {
    const blob = await run<Blob | undefined>('readonly', (s) => s.get(`${kind}:${id}`));
    if (blob) pictures.push({ id, url: URL.createObjectURL(blob) });
  }
  return pictures;
}

/** the stored pictures, once at startup */
export async function loadCustomImages(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const prefs = usePrefs.getState();
  // before there could be several: the table was 'custom' and the avatar a yes/no
  let table: string = prefs.tableBackground;
  let avatar = prefs.customAvatar as unknown;
  try {
    const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    const oldTable = await migrateSingle(keys, 'table');
    if (oldTable && table === 'custom') table = customTableId(oldTable);
    const oldAvatar = await migrateSingle(keys, 'avatar');
    if (typeof avatar === 'boolean') avatar = avatar ? oldAvatar : null;
    useCustomImages.setState({
      avatar: await loadKind(keys, 'avatar'),
      table: await loadKind(keys, 'table'),
    });
  } catch {
    // no picture store (a private window): the built-in choices still work
  }
  // a choice that is gone (a deleted picture, a retired built-in) falls back to the default
  const { avatar: avatars, table: tables } = useCustomImages.getState();
  if (
    !(BUILT_IN_TABLES as readonly string[]).includes(table) &&
    !tables.some((t) => customTableId(t.id) === table)
  )
    table = 'walnut';
  if (!avatars.some((a) => a.id === avatar)) avatar = null;
  if (table !== prefs.tableBackground) prefs.set('tableBackground', table as TableBackground);
  if (avatar !== prefs.customAvatar) prefs.set('customAvatar', avatar as string | null);
  applyTable();
  void shareAvatar();
  usePrefs.subscribe((s, prev) => {
    if (s.tableBackground !== prev.tableBackground) applyTable();
    if (s.customAvatar !== prev.customAvatar) void shareAvatar();
  });
}

/**
 * Hands the bridge your chosen avatar picture (or none): on a server hosted with Archmage the other Archmage players
 * see it too (SharedPictures); elsewhere it stays with you.
 */
export async function shareAvatar(): Promise<void> {
  const id = usePrefs.getState().customAvatar;
  const url = useCustomImages.getState().avatar.find((p) => p.id === id)?.url;
  try {
    if (url) await fetch('/api/pictures/mine', { method: 'PUT', body: await (await fetch(url)).blob() });
    else await fetch('/api/pictures/mine', { method: 'DELETE' });
  } catch {
    // no bridge yet: connecting hands it over again
  }
}

/** another player's own avatar picture, when the server shares them (none: the request fails) */
export const sharedAvatarUrl = (name: string) => `/api/pictures/avatar/${encodeURIComponent(name)}`;

/** the picture scaled down (the avatar cropped to its centre square), as WebP */
async function resize(file: Blob, kind: CustomImageKind): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('That file is not a picture this browser can read.');
  });
  const square = kind === 'avatar';
  const side = Math.min(bitmap.width, bitmap.height);
  const src = square
    ? { x: (bitmap.width - side) / 2, y: (bitmap.height - side) / 2, w: side, h: side }
    : { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  const scale = Math.min(1, SIZE[kind] / Math.max(src.w, src.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(src.w * scale);
  canvas.height = Math.round(src.h * scale);
  canvas.getContext('2d')!.drawImage(bitmap, src.x, src.y, src.w, src.h, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not save the picture.'))),
      'image/webp',
      0.88,
    ),
  );
}

/** keeps an uploaded picture (resized) beside the others of its kind; returns its id */
export async function addPicture(kind: CustomImageKind, file: Blob): Promise<string> {
  const blob = await resize(file, kind);
  const id = newId();
  await run('readwrite', (s) => s.put(blob, `${kind}:${id}`));
  useCustomImages.setState((s) => ({ [kind]: [...s[kind], { id, url: URL.createObjectURL(blob) }] }));
  return id;
}

/** deletes a picture; a table or avatar that was set to it goes back to the built-in one */
export async function removePicture(kind: CustomImageKind, id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(`${kind}:${id}`));
  const gone = useCustomImages.getState()[kind].find((p) => p.id === id);
  if (gone) URL.revokeObjectURL(gone.url);
  useCustomImages.setState((s) => ({ [kind]: s[kind].filter((p) => p.id !== id) }));
  const prefs = usePrefs.getState();
  if (kind === 'table' && prefs.tableBackground === customTableId(id)) prefs.set('tableBackground', 'walnut');
  if (kind === 'avatar' && prefs.customAvatar === id) prefs.set('customAvatar', null);
}
