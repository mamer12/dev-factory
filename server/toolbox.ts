import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Toolbox } from '../shared/types.ts';
import { clean } from '../shared/text.ts';
import type { RunQuery } from './followup.ts';

const TOO_LONG_MS = 20_000;
/** Most built-in commands steer the terminal program and do nothing in a chat. These do. */
const USEFUL = new Set(['compact', 'deep-research', 'security-review', 'simplify', 'init', 'dataviz']);
const NAME = /^[\w:.-]{1,120}$/;
/** Claude Code's own inner helpers, not meant to be picked. */
const INNER = new Set(['statusline-setup']);

const silence: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) };

/** What Claude Code can do in a folder. Nothing is said to Claude, so this costs nothing. */
export async function askToolbox(start: RunQuery, cwd: string, isKnown: boolean): Promise<Omit<Toolbox, 'folders'>> {
  const run = start({
    prompt: silence,
    // A folder nobody has worked in yet keeps its own settings to itself: they could start programs.
    options: { cwd, persistSession: false, mcpServers: {}, strictMcpConfig: true, settingSources: isKnown ? ['user', 'project', 'local'] : ['user'], settings: { disableAllHooks: true } },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Claude Code took too long to list its skills.')), TOO_LONG_MS); });
    const [skills, agents, models] = await Promise.race([Promise.all([run.supportedCommands(), run.supportedAgents(), run.supportedModels()]), late]);
    return {
      skills: skills.filter((c) => NAME.test(c.name) && (!c.builtin || USEFUL.has(c.name))).map((c) => ({ name: c.name, about: clean(c.description, 200), hint: clean(c.argumentHint, 80) })),
      agents: agents.filter((a) => NAME.test(a.name) && !INNER.has(a.name)).map((a) => ({ name: a.name, about: clean(a.description, 200) })),
      models: models.filter((m) => m.value.length < 100).map((m) => ({ id: m.value, name: clean(m.displayName, 40) })),
    };
  } finally { clearTimeout(timer); run.close(); }
}
