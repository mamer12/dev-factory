export const LONGEST_NEW = { name: 40, notes: 2000 } as const;

/** "Loyalty card!" -> "loyalty-card". The page shows this name before the folder is made. Empty when nothing usable is left. */
export function folderName(name: string): string {
  const tidy = name.normalize('NFC').toLowerCase().replace(/\p{Default_Ignorable_Code_Point}+/gu, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^[-\p{M}]+|-+$/gu, '').slice(0, 50).replace(/-+$/, '');
  return /[\p{L}\p{N}]/u.test(tidy) ? tidy : '';
}
