const numbered = (name: string, list: readonly number[]): string[] => list.map((n) => `${name}_${String(n).padStart(2, '0')}`);
export const WOMEN: readonly string[] = [...numbered('Business_Female', [1, 2, 3, 4]), ...numbered('Female_Adult', [1, 3, 5, 6, 8, 9, 12, 15])];
export const MEN: readonly string[] = [...numbered('Business_Male', [1, 2, 3, 4, 6]), ...numbered('Male_Adult', [1, 5, 8, 10, 13, 15, 18, 20])];

/** Every body, women and men in turn, for whoever picks one for themselves. */
export const BODIES: readonly string[] = [...WOMEN.flatMap((w, i) => (MEN[i] ? [w, MEN[i]] : [w])), ...MEN.slice(WOMEN.length)];
export const isWoman = (body: string): boolean => body.includes('Female');
export const CHARACTERS = BODIES.length;
