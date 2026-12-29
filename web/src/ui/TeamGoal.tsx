import { useRef, useState } from 'react';
import { GOAL_LIMITS, leadBrief, MOST_MEMBERS, type TeamJob } from '../../../shared/goal.ts';

interface Props { helpers: readonly { name: string; about: string }[]; job: TeamJob; set: (job: TeamJob) => void }

/** Who works on the goal, how much it may use, and exactly what the lead is told. */
export function TeamGoal({ helpers, job, set }: Props) {
  const [chosen, setChosen] = useState('');
  const select = useRef<HTMLSelectElement>(null);
  const free = helpers.filter((h) => !job.members.includes(h.name));
  const isFull = job.members.length >= MOST_MEMBERS;
  const next = free.some((h) => h.name === chosen) ? chosen : '';
  // The button that was pressed goes away or goes grey, so the keyboard goes back to the list.
  const change = (members: readonly string[]): void => { set({ ...job, members }); setChosen(''); select.current?.focus(); };
  return (
    <>
      <p className="note">One of them leads: plans the work, hands it out, has it checked by someone else and tells you what came out. You can watch them in the town.</p>
      <div className="add-one">
        <label>Who should help
          <select ref={select} className="field" value={next} onChange={(e) => setChosen(e.target.value)}>
            <option value="">{job.members.length === 0 ? 'The lead picks who fits' : isFull ? 'The team is full' : 'Nobody else'}</option>
            {!isFull && free.map((h) => <option key={h.name} value={h.name}>{h.name}</option>)}
          </select>
        </label>
        <button type="button" className="plain" disabled={!next || isFull} onClick={() => change([...job.members, next])}>Add</button>
      </div>
      {job.members.length > 0 && <ul className="on-job" aria-label="On this job">{job.members.map((name) => <li key={name}><button type="button" aria-label={`Leave out ${name}`} onClick={() => change(job.members.filter((m) => m !== name))}>{name}<span aria-hidden="true">×</span></button></li>)}</ul>}
      <label>The most it may use
        <select className="field" value={job.stopAtUsd} onChange={(e) => set({ ...job, stopAtUsd: Number(e.target.value) })}>{GOAL_LIMITS.map((n) => <option key={n} value={n}>Stop near ${n} worth of my plan</option>)}</select>
      </label>
      <details className="told"><summary>See what the lead is told</summary><pre tabIndex={0}>{leadBrief(job.members)}</pre></details>
    </>
  );
}
