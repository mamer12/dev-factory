import type { Rights } from '../../../shared/agent-file.ts';
import type { Level, State } from '../../../shared/types.ts';

export const STATE_TEXT: Readonly<Record<State, string>> = {
  working: 'Working', waiting_helper: 'Waiting for a helper', needs_you: 'Needs you', quiet: 'Quiet', finished: 'Finished, having tea',
};

export const LEVEL_TEXT: Readonly<Record<Level, string>> = { manager: 'Manager', team_lead: 'Team lead', staff: 'Staff', bot: 'Bot' };
const MANY: Readonly<Record<Level, string>> = { manager: 'managers', team_lead: 'team leads', staff: 'staff', bot: 'bots' };
export const howMany = (n: number, level: Level): string => `${n} ${n === 1 ? LEVEL_TEXT[level].toLowerCase() : MANY[level]}`;

export function ago(then: number, now = Date.now()): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export const MAY: Readonly<Record<Rights, string>> = {
  read: 'Only reads files and the web', write: 'Reads the web, reads and writes files', run: 'Reads the web, reads and writes files, and runs commands', all: 'Everything Claude can do, your connectors too',
};
