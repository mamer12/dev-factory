import type { ToolId, ChatTool } from './tools.ts';
import type { When } from './when.ts';

/** What the browser is allowed to know. Nothing outside these shapes ever leaves the server. */

export type SpaceId = string;

export type State = 'working' | 'waiting_helper' | 'needs_you' | 'quiet' | 'finished';

/** lead = a main session, member = an agent with its own helpers or a named role, helper = a small robot. */
export type Rank = 'lead' | 'member' | 'helper';

export type Level = 'manager' | 'team_lead' | 'staff' | 'bot';

export interface Agent {
  id: string;
  name: string;
  rank: Rank;
  /** Where they sit: managers lead a team, team leads were given work and share it out, staff do it, bots help. */
  level: Level;
  /** Human model name, for example "Opus 5.6". Empty when the files do not say. */
  model: string;
  role: string;
  state: State;
  /** One plain sentence. */
  doing: string;
  /** What the hands are doing right now, for example "Editing files". Empty unless working. */
  activity: string;
  assignedBy: string | null;
  startedAt: number;
  lastActiveAt: number;
  helpers: number;
  /** How a question can reach this agent. 'none' = it works in another tool and can only be watched. */
  reach: 'copy' | 'via_lead' | 'none';
  /** That other tool, for example "Codex". */
  tool?: string;
  /** Tokens a first question has to read back, or null when unknown. */
  memoryTokens: number | null;
  /** How many earlier runs with the same title are folded into this one. */
  repeats: number;
}

export interface Department {
  id: string;
  name: string;
  /** What the project is called without a name of your own. */
  folderName: string;
  /** Projects of one group stand together. Empty = no group. */
  group: string;
  kind: string;
  agents: Agent[];
  /** Sessions in this project that are too old or too many to show. */
  resting: number;
  lastActiveAt: number;
}

export interface Handover {
  id: string;
  departmentId: string;
  kind: 'assigned' | 'reported';
  from: { id: string; name: string };
  to: { id: string; name: string };
  task: string;
  at: number;
}

export type Filed = 'kept' | 'sent_back' | null;

/** Finished work of one lead, waiting to be looked at. The work of helpers is inside it. */
export interface Parcel {
  agentId: string;
  departmentId: string;
  from: string;
  /** What the job was, and what the agent says about it. Neither is proof. */
  title: string;
  says: string;
  at: number;
  helpers: number;
  filed: Filed;
  /** Left out for Claude Code. */
  tool?: string;
}

/** What git saw in the project between the start and the end of a job. */
export interface Contents { changes: Change[]; total: number }

export interface Snapshot {
  space: SpaceId;
  spaceName: string;
  departments: Department[];
  handovers: Handover[];
  parcels: Parcel[];
  machine: { load: number; cores: number };
  /** Projects no space has claimed yet. Only a count, so one space never leaks into the other. */
  unsorted: number;
}

export interface Change { at: number; what: string }

/** What git knows about a project. Empty for a folder without git. */
export interface Brief {
  /** The branch with the newest commit. */
  latest: { name: string; at: number } | null;
  /** The branch that is open in the main folder. */
  current: string;
  /** Changed files that are not committed yet. */
  unsaved: number;
  changes: Change[];
}

export interface SpaceInfo {
  id: SpaceId;
  name: string;
  look: 'tower' | 'courtyard';
}

export type AskEvent =
  | { type: 'started'; answeredBy: string; mode: 'copy' | 'via_lead' }
  | { type: 'text'; text: string }
  | { type: 'done'; costUsd: number | null; tokensRead: number | null }
  | { type: 'error'; message: string };

export interface FoundTool { id: string; name: string; /** Its agents already appear in the office. */ shown: boolean; /** Its records are there, but this computer's Node cannot open them. */ needsNode?: boolean }

/** A folder the setup search found. */
export interface FoundProject {
  path: string;
  name: string;
  /** The folder it is in, for reading. */
  group: string;
  lastActiveAt: number;
  sessions: number;
  /** Where it is now, or null when it has no place yet. */
  space: SpaceId | null;
  hidden: boolean;
}

export interface Found { tools: FoundTool[]; projects: FoundProject[] }

export interface World { look: 'real' | 'story' | 'cartoon' | 'mini'; /** 'clock' follows the computer's own time. */ time: 'clock' | 'day' | 'evening' | 'night'; layout: 'street' | 'towers'; /** Your own eyes, your character from behind, or the city from above. */ view: 'walk' | 'follow' | 'above'; mood: 'calm' | 'playful' }

/** What the app knows about the person using it. */
export interface Setup { done: boolean; callMe: string; packs: string[]; /** AI tools whose agents are shown. */ tools: ToolId[]; world: World }

export type DrawerId = 'instructions' | 'memory' | 'skills' | 'agents' | 'commands' | 'schedules' | 'plugins' | 'connectors' | 'hooks' | 'permissions';
/** One thing that is set up. Only its name and, for shared ones, its own one-line description. */
export interface Card { name: string; about: string }
export interface Drawer { id: DrawerId; cards: Card[]; total: number }
/** How an AI tool is set up: what counts everywhere, and what belongs to single projects of this space. */
export interface Cabinet { tool: string; everywhere: Drawer[]; projects: { id: string; name: string; drawers: Drawer[] }[] }

export type IdeaState = 'new' | 'kept' | 'no_thanks';
export interface Idea { id: string; projectId: string; at: number; state: IdeaState; title: string; why: string; basedOn: string; firstStep: string; size: 'small' | 'medium' | 'big' }
/** The ideas of one project, and the exact lines that would be sent to get more. */
export interface IdeaRoom { listId: string; lines: string[]; cards: Idea[]; spentUsd: number; limitUsd: number; mostPerRunUsd: number; blocked: string | null }

/** What a chat may do by itself. Nothing here ever skips every question. */
export type ChatMode = 'look' | 'ask' | 'edit';
/** `did` is something the agent did, in plain words, never the command itself. */
export interface ChatLine { id: string; who: 'you' | 'them' | 'did'; text: string; at: number }
export interface ChatQuestion { question: string; header: string; many: boolean; options: { label: string; about: string }[] }
/** Something only you can decide. `detail` is exactly what would run. */
export interface ChatAsk { id: string; kind: 'permission' | 'questions'; title: string; detail: string; /** What "always in this chat" would allow, or null when it is not offered. */ always: string | null; questions: ChatQuestion[] }
export type ChatStatus = 'working' | 'asking' | 'ready' | 'failed';
/** A chat this app is running itself. */
export interface ChatRun { status: ChatStatus; mode: ChatMode; lines: ChatLine[]; ask: ChatAsk | null; /** Who works for it right now, by role. */ helpers: string[]; /** Other things it started that still run, such as a build. */ leftRunning: number; costUsd: number; /** How full the memory of this chat is, or null before the first answer. */ memoryPercent: number | null; trouble: string }
export type PaperKind = 'pdf' | 'picture' | 'text' | 'docx' | 'xlsx' | 'pptx';
/** A document you added to a project. */
export interface Paper { id: string; projectId: string; name: string; kind: PaperKind; bytes: number; at: number }
/** `text` is null when the file itself is shown. */
export interface PaperView { paper: Paper; text: string | null; isCut: boolean }

/** How much of the Claude plan is used. Empty when that is not known. */
export interface PlanUse { windows: { id: 'hours' | 'week'; percent: number; resetsAt: number | null }[] }

/** A chat that stands still until you answer, or that stopped before it was done. What it is about is only in the chat itself. */
export interface Waiting { id: string; projectId: string; title: string; askId: string; kind: ChatAsk['kind'] | 'stopped' }
export interface ChatInfo {
  id: string; projectId: string; title: string; model: string; lastActiveAt: number; pinned: boolean; away: boolean;
  tool: ChatTool; /** Who reads what you write, when that is not Claude. */ company?: string; /** You have not said yet that this company may read it. */ needsYes?: boolean;
  /** Open in another program right now, so a message from here goes to a copy. */ elsewhere: boolean;
  status: ChatStatus | 'elsewhere' | null;
  /** Runs of the same scheduled job, shown as one. */ repeats: number;
}
export interface Skill { name: string; about: string; hint: string }
/** A company whose models can answer through OpenCode. Prices are per million tokens, as OpenCode lists them. */
export interface Company { id: string; name: string; /** Runs on this computer, so nothing leaves it. */ isHere: boolean; models: { id: string; name: string; inUsd: number; outUsd: number; room: number }[] }
/** What a new chat in a project can use. */
export interface Toolbox { folders: { id: string; name: string; /** Claude has worked here before. */ isKnown: boolean }[]; skills: Skill[]; agents: { name: string; about: string }[]; models: { id: string; name: string }[] }
/** What a new chat through OpenCode can use. `closed` says why a folder cannot be used from here. */
export interface OpenBox { folders: { id: string; name: string; closed: string | null }[]; companies: Company[] }
/** `base` is what was said before; it is only sent when it changed. */
export interface ChatView { info: ChatInfo; base?: ChatLine[]; /** Only the end of a very long chat is read. */ isCut: boolean; run: ChatRun | null }

/** How a routine does its work. `stopAtUsd` is the most one run may use of your plan. */
export interface RoutineWork { folderId: string; isTrusted: boolean; agent: string | null; model: string | null; mode: ChatMode; stopAtUsd: number; /** The whole team does it. With nobody named, the lead picks who fits. */ team?: string[] }
/** Something that comes round by itself: a reminder for you, or work for an agent. */
export interface Routine {
  id: string; title: string; text: string; when: When;
  /** Null for a reminder that belongs to no project. */ projectId: string | null;
  /** Null for a reminder. */ work: RoutineWork | null;
  isOn: boolean; nextAt: number | null;
  /** What came of the last time. */ last: { at: number; how: 'started' | 'missed' | 'failed'; chatId: string | null; note: string } | null;
  /** A reminder you have not put away yet, and since when. */ ringing: number | null;
}
export type RoutineDraft = Pick<Routine, 'title' | 'text' | 'when' | 'projectId' | 'work'>;

/** A message someone sent you, collected by another app on this computer. */
export interface Mail { id: string; source: string; who: string; chat: string; text: string; summary: string; needsYou: boolean; /** What could be done about it, in a few words. */ task: string; at: number; arrivedAt: number }
export interface MailReport { id: string; day: string; kind: string; text: string }
export interface MailRoom { isFound: boolean; isOn: boolean; trouble: string; messages: Mail[]; reports: MailReport[] }
