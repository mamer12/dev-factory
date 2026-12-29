import { useEffect, useState } from 'react';
import type { PlanUse } from '../../../shared/types.ts';
import { send } from '../api.ts';

const LOOK_AGAIN_MS = 5 * 60_000;
const NEARLY = 80;

export function Meter({ name, percent, note }: { name: string; percent: number; note?: string }) {
  return (
    <div className="meter" data-full={percent >= NEARLY || undefined}>
      <span>{name}</span><b>{percent}%</b>
      <i role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ width: `${Math.min(100, percent)}%` }} /></i>
      {note && <small>{note}</small>}
    </div>
  );
}

const NAMES = { hours: 'Last 5 hours', week: 'This week' } as const;
const when = (at: number): string => new Date(at).toLocaleString('en-GB', { ...(at - Date.now() > 20 * 3_600_000 && { weekday: 'long' }), hour: '2-digit', minute: '2-digit' });

/** How much of the Claude plan is used. Asked only while someone looks at it. */
export function PlanMeters() {
  const [use, setUse] = useState<PlanUse | null>(null);
  useEffect(() => {
    const gone = new AbortController();
    const look = (): void => { send<PlanUse>('/api/plan', { signal: gone.signal }).then(setUse, () => { /* no meter is better than a wrong one */ }); };
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    return () => { gone.abort(); clearInterval(timer); };
  }, []);
  if (!use?.windows.length) return null;
  return <div className="meters"><h3>Your Claude plan</h3>{use.windows.map(({ id, percent, resetsAt }) => <Meter key={id} name={NAMES[id]} percent={percent} {...(resetsAt !== null && { note: `Starts again ${when(resetsAt)}` })} />)}</div>;
}
