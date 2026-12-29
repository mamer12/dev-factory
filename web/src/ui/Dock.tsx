import type { ReactNode } from 'react';
import { shelves } from '../parcels.ts';
import { unseen } from '../drafts.ts';
import { useMail, useMailWatch } from '../mail.ts';
import { type Place, useStore } from '../store.ts';

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const ICONS: Readonly<Record<Place, ReactNode>> = {
  reception: <Icon><path d="M4 17a8 8 0 0 1 16 0zM3 20h18M12 6v3M10.500 5.500h3" /></Icon>,
  mail: <Icon><path d="M3.500 6h17v12.500h-17zM4 7l8 6.500L20 7" /></Icon>,
  chats: <Icon><path d="M4 5h16v11H10l-4.500 4v-4H4zM8 9.500h8M8 12.500h5" /></Icon>,
  routines: <Icon><path d="M12 7v5l3.500 2M4.500 9A8 8 0 1 1 4 13M4 4.500V9h4.500" /></Icon>,
  ideas: <Icon><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900V15h7v-1.100A6 6 0 0 0 12 3z" /></Icon>,
  office: <Icon><path d="M5 4h14v16H5zM5 12h14M10.500 8h3M10.500 16h3" /></Icon>,
  deliveries: <Icon><path d="M4 8l8-4 8 4v8.500l-8 4-8-4zM4 8l8 4 8-4M12 12v8.500M8 6l8 4" /></Icon>,
};
const NAMES: Readonly<Record<Place, string>> = { reception: 'Reception', mail: 'Messages', deliveries: 'Deliveries', chats: 'Chats', routines: 'Routines', ideas: 'Ideas', office: 'Back office' };

/** On a phone these wait behind "More", so the others stay big enough to read and to hit. */
const LATER: readonly Place[] = ['routines', 'ideas', 'office'];
const MORE = <Icon><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.500" /></Icon>;

/** The rooms everybody shares, one tap away from anywhere. */
export function Dock() {
  const { snapshot, space, focus, set } = useStore();
  useMailWatch(snapshot ? space : ''); // nothing is asked for before the office is open
  const { room, space: mailOf, seenAt } = useMail();
  if (!snapshot) return null;
  const counts: Readonly<Record<Place, number>> = {
    reception: snapshot.departments.reduce((n, d) => n + d.agents.filter((a) => a.state === 'needs_you').length, 0),
    deliveries: shelves(snapshot.parcels).fresh.length,
    mail: room && mailOf === space ? unseen(room.messages, seenAt) : 0,
    chats: 0,
    routines: 0,
    ideas: 0,
    office: 0,
  };
  const at = focus.level === 'place' ? focus.id : null;
  const button = (id: Place, isInMenu = false): ReactNode => (
        <button key={id} type="button" className={!isInMenu && LATER.includes(id) ? 'later' : undefined} aria-pressed={at === id} data-urgent={id === 'reception' || undefined} onClick={() => { document.getElementById('more-rooms')?.hidePopover(); set({ focus: at === id ? { level: 'building' } : { level: 'place', id } }); }}>
          {ICONS[id]}{NAMES[id]}{counts[id] > 0 && <i>{counts[id]}<span className="hidden">{id === 'reception' ? ' waiting for you' : id === 'mail' ? ' new' : ' to look at'}</span></i>}
        </button>
  );
  return (
    <nav className="dock" aria-label="Rooms">
      {(Object.keys(NAMES) as Place[]).map((id) => button(id))}
      <button type="button" className="more" popoverTarget="more-rooms" data-here={(at !== null && LATER.includes(at)) || undefined}>{MORE}More</button>
      <div popover="auto" id="more-rooms" className="menu rooms">{LATER.map((id) => button(id, true))}</div>
    </nav>
  );
}
