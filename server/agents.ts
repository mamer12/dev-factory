import { existsSync } from 'node:fs';
import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { agentFile, agentSlug, type NewAgent } from '../shared/agent-file.ts';
import { ChatTrouble } from './chats.ts';

const claudeFolder = (): string => process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');

/** Saves a new team member as a new file. A file that is there already is never touched. */
export async function hire(agent: NewAgent, project: string | null): Promise<{ name: string }> {
  const name = agentSlug(agent.name);
  if (!name) throw new ChatTrouble(400, 'Use a name with at least two English letters, like "menu writer". Claude Code needs that.');
  const root = project === null ? claudeFolder() : project;
  const folder = project === null ? join(root, 'agents') : join(root, '.claude', 'agents');
  // A project could contain a link that leads somewhere else. In your own folder a link is your own choice.
  const isInside = async (path: string): Promise<boolean> => {
    if (!(await lstat(path).catch(() => null))) return true;
    const real = await realpath(path).catch(() => null);
    return real !== null && real.startsWith((await realpath(root)) + sep);
  };
  const isSafe = async (): Promise<boolean> => project === null || ((await isInside(join(root, '.claude'))) && (await isInside(folder)));
  const leadsAway = new ChatTrouble(400, 'The helpers folder of this project leads somewhere else, so nothing was saved.');
  if (!(await isSafe())) throw leadsAway;
  await mkdir(folder, { recursive: true });
  if (!(await isSafe())) throw leadsAway;
  const realFolder = await realpath(folder);
  const path = join(realFolder, `${name}.md`);
  try {
    await writeFile(path, agentFile(agent), { flag: 'wx', mode: 0o644 });
  } catch (error) {
    if (existsSync(path) || (await lstat(path).catch(() => null))) throw new ChatTrouble(409, `There is already a helper called ${name}. Pick another name.`);
    throw error;
  }
  return { name };
}
