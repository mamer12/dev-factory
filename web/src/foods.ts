/** What the tea cart has today. */
export const FOODS = [
  { id: 'tea', name: 'Tea' },
  { id: 'bread', name: 'Sesame bread' },
  { id: 'rice', name: 'Rice ball' },
  { id: 'ice', name: 'Ice cream' },
] as const;
export type Food = (typeof FOODS)[number]['id'];
