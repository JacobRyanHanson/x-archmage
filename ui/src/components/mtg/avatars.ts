/** The avatars a player can choose (Constants.MIN_AVATAR_ID..MAX_AVATAR_ID), from the old client's resources. */
export const AVATAR_IDS = Array.from({ length: 23 }, (_, i) => 10 + i);

export const isAvatarId = (id: unknown): id is number =>
  typeof id === 'number' && id >= AVATAR_IDS[0]! && id <= AVATAR_IDS.at(-1)!;

export const avatarUrl = (id: number) => `${import.meta.env.BASE_URL}avatars/${id}.jpg`;
