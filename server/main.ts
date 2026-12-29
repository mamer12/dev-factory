import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ClaudeCodeSource } from './adapter/claude-code.ts';
import { ManySources } from './adapter/many.ts';
import { CodexSource, OpenCodeSource } from './adapter/tool-records.ts';
import { Cabinets } from './cabinet.ts';
import { ChatDesk } from './chats.ts';
import { loadConfig } from './config.ts';
import { FollowUps } from './followup.ts';
import { createApp } from './http.ts';
import { IdeaDesk } from './ideas.ts';
import { Office } from './office.ts';
import { LabelBook } from './labels.ts';
import { MailDesk } from './mail.ts';
import { NameBook } from './people.ts';
import { emptyOffice, freshPreferences, PreferencesFile } from './preferences.ts';
import { isTheOne } from './only-one.ts';
import { Meters } from './meters.ts';
import { PaperDesk } from './papers.ts';
import { RoutineDesk } from './routines.ts';
import { SetupDesk } from './setup.ts';
import { Shelf } from './shelf.ts';

const at = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));

try {
  const file = new PreferencesFile();
  const old = process.env.DIWAN_CONFIG ?? at('offices.json'); // from before the setup screens: read once, never written
  const start = file.read() ?? freshPreferences(existsSync(old) ? loadConfig(old) : emptyOffice());
  const port = Number(process.env.DEV_FACTORY_PORT) || start.office.port;
  const claude = new ClaudeCodeSource();
  const all = { 'claude-code': claude, codex: new CodexSource(), opencode: new OpenCodeSource() };
  const source = new ManySources(all, (tool) => setup.state().tools.includes(tool));
  /** Chats with Claude stay readable when its agents are not shown. Another tool is only read when you chose it. */
  const talks = new ManySources(all, (tool) => tool === 'claude-code' || (tool === 'opencode' && setup.state().tools.includes(tool)));
  const shelf = new Shelf();
  const labels = new LabelBook();
  const office = new Office(source, start.office, new NameBook(at('data/names.json')), { filed: (space, id, endedAt) => shelf.filed(space, id, endedAt), labels, needs: (id, at) => chats.needs(id, at), talks });
  const papers = new PaperDesk(async (space, project) => {
    // A space nobody has looked at since the start is not known yet.
    if (!office.foldersOf(space, project)) await office.snapshot(space);
    return office.foldersOf(space, project) !== null;
  });
  const chats: ChatDesk = new ChatDesk({ office, source: { projects: () => claude.projects(), talk: (id) => talks.talk(id) }, hand: (space, project, ids) => papers.hand(space, project, ids) });
  const followUps = new FollowUps();
  const setup: SetupDesk = new SetupDesk(office, source, file, start);
  const routines = new RoutineDesk({ chats, spaces: () => (setup.state().done ? setup.spaces().map((s) => s.id) : []), isTheOne: () => isTheOne() });
  const server = createApp({
    office,
    followUps,
    chats,
    routines,
    papers,
    mail: new MailDesk(),
    meters: new Meters(),
    shelf,
    cabinets: new Cabinets(),
    ideas: new IdeaDesk(),
    labels,
    setup,
    webRoot: at('dist'),
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is Dev Factory open already? Set DEV_FACTORY_PORT to use another one.` : error);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => { routines.open(); console.log(`Dev Factory is open at http://127.0.0.1:${port}`); });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { routines.close(); followUps.closeAll(); chats.closeAll(); process.exit(0); });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
