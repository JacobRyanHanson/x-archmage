/** A card image's address: one printing (name, set, number), in one of Scryfall's sizes. */

export type ImageVersion = 'small' | 'normal' | 'large' | 'png' | 'art_crop';

export interface ImageKey {
  name: string;
  set: string;
  number: string;
  imageNumber?: number;
}

export function imageUrl(key: ImageKey, version: ImageVersion = 'normal'): string {
  const params = new URLSearchParams({
    name: key.name,
    set: key.set ?? '',
    number: key.number ?? '0',
    imageNumber: String(key.imageNumber ?? 0),
    version,
  });
  return `/img/card?${params.toString()}`;
}
