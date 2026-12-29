export const saved = (key: string): string | null => { try { return localStorage.getItem(`dev-factory.${key}`) ?? localStorage.getItem(`diwan.${key}`); } catch { return null; } };
export const save = (key: string, value: string): void => { try { localStorage.setItem(`dev-factory.${key}`, value); } catch { /* private window: the choice just is not remembered */ } };

/** Evening was once a look of its own. It is now the realistic look in the evening, and has to be kept before the server's choices fill the gaps. */
export function carryOver(): void {
  if (saved('style') !== 'evening') return;
  if (saved('time') === null) save('time', 'evening');
  save('style', 'real');
}
