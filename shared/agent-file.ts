/** A new team member, written the way Claude Code reads it. The page shows this text before anything is saved. */
export interface NewAgent { name: string; about: string; instructions: string; may: Rights }
/** `all` is everything Claude Code can do, connectors and other helpers included. */
export type Rights = 'read' | 'write' | 'run' | 'all';
export const RIGHTS = ['read', 'write', 'run', 'all'] as const satisfies readonly Rights[];

export const LONGEST_AGENT = { name: 40, about: 300, instructions: 8000 } as const;
const READS = 'Read, Glob, Grep, WebSearch, WebFetch';
const TOOLS: Readonly<Record<Rights, string | null>> = { read: READS, write: `${READS}, Write, Edit`, run: `${READS}, Write, Edit, Bash`, all: null };
const ALLOWED = /^[a-z][a-z0-9-]{1,40}$/;

/** "Menu writer" -> "menu-writer". Empty when no usable name is left. */
export function agentSlug(name: string): string {
  const slug = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return ALLOWED.test(slug) ? slug : '';
}

/** Quotes and line breaks are written so that nothing typed can become a setting. */
export function agentFile({ name, about, instructions, may }: NewAgent): string {
  return ['---', `name: ${agentSlug(name)}`, `description: ${JSON.stringify(about.replace(/\s+/g, ' ').trim())}`, ...(TOOLS[may] ? [`tools: ${TOOLS[may]}`] : []), '---', '', instructions.trim(), ''].join('\n');
}
