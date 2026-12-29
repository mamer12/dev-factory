import type { Focus, Place } from './store.ts';

/** Rooms that open as a page over the city. The others are spots you can walk to. */
export const isPageRoom = (id: Place): id is 'mail' | 'office' | 'ideas' | 'chats' | 'routines' => id === 'mail' || id === 'office' || id === 'ideas' || id === 'chats' || id === 'routines';
export const isPage = (focus: Focus): boolean => focus.level === 'place' && isPageRoom(focus.id);
