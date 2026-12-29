import { wordsFor } from '../../../shared/packs.ts';
import type { World } from '../../../shared/types.ts';
import { chooseWorld, useStore } from '../store.ts';
import { STYLES } from '../town/looks.ts';
import { timeNow } from '../town/hours.ts';

const cities = (word: string): readonly { id: World['layout']; name: string; says: string }[] => [
  { id: 'street', name: 'Street', says: `A building for every ${word}` }, { id: 'towers', name: 'Towers', says: `A floor for every ${word}` },
];
const MOODS: readonly { id: World['mood']; name: string; says: string }[] = [
  { id: 'calm', name: 'Calm', says: 'People mind their work' }, { id: 'playful', name: 'Playful', says: 'More waving, more yawning, more cats' },
];

const TIMES: readonly { id: World['time']; name: string }[] = [{ id: 'clock', name: 'My clock' }, { id: 'day', name: 'Day' }, { id: 'evening', name: 'Evening' }, { id: 'night', name: 'Night' }];

/** Looks and cities change at once, so you choose by looking and not by reading. `at` keeps two copies of these apart. */
export function Looks({ at }: { at: string }) {
  const { style, time } = useStore();
  return (
    <fieldset className="looks" data-time={timeNow(time)}>
      <legend>Look</legend>
      {STYLES.map(({ id, name, says }) => (
        <label key={id} title={says}>
          <input type="radio" name={`${at}-look`} checked={style === id} onChange={() => chooseWorld({ look: id })} />
          <i data-look={id} aria-hidden="true"><b /><b /><b /></i>{name}
        </label>
      ))}
    </fieldset>
  );
}

/** One row, because the city itself shows what you chose. */
export function Times({ at }: { at: string }) {
  const { time } = useStore();
  return (
    <fieldset className="times">
      <legend>Time of day</legend>
      <div>{TIMES.map(({ id, name }) => <label key={id}><input type="radio" name={`${at}-time`} checked={time === id} onChange={() => chooseWorld({ time: id })} />{name}</label>)}</div>
    </fieldset>
  );
}

function Cards<Id extends string>({ name, legend, all, chosen, choose }: { name: string; legend: string; all: readonly { id: Id; name: string; says: string }[]; chosen: Id; choose: (id: Id) => void }) {
  return (
    <fieldset className="cities">
      <legend>{legend}</legend>
      {all.map((o) => (
        <label key={o.id}>
          <input type="radio" name={name} checked={chosen === o.id} onChange={() => choose(o.id)} />
          {o.name}<span>{o.says}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Cities({ at }: { at: string }) {
  const { layout, setup } = useStore();
  const word = wordsFor(setup?.packs ?? [])[0].toLowerCase();
  return <Cards name={`${at}-city`} legend="City" all={cities(word)} chosen={layout} choose={(id) => chooseWorld({ layout: id })} />;
}

export function Moods({ at }: { at: string }) {
  const { mood } = useStore();
  return <Cards name={`${at}-mood`} legend="Mood" all={MOODS} chosen={mood} choose={(id) => chooseWorld({ mood: id })} />;
}
