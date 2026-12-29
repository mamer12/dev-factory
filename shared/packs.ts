/** A profession: the words the app uses, who would be on the team, and a first job to try. Data only, nothing here runs. */
export interface Pack {
  id: string;
  name: string;
  /** What this profession calls a project, one and many. */
  project: readonly [string, string];
  team: readonly string[];
  firstJob: string;
}

export const PACKS: readonly Pack[] = [
  { id: 'everything', name: 'A bit of everything', project: ['Project', 'Projects'], team: ['Assistant', 'Researcher', 'Writer'], firstJob: 'Plan my week' },
  { id: 'business', name: 'Small business', project: ['Project', 'Projects'], team: ['Assistant', 'Bookkeeper', 'Marketer'], firstJob: 'Draft a quote' },
  { id: 'software', name: 'Software', project: ['Project', 'Projects'], team: ['Lead', 'Builder', 'Reviewer', 'Tester'], firstJob: 'Explain this project' },
  { id: 'design', name: 'UI and brand design', project: ['Project', 'Projects'], team: ['Designer', 'Critic', 'Copywriter'], firstJob: 'Review one screen' },
  { id: 'motion', name: 'Animation and motion', project: ['Film', 'Films'], team: ['Director', 'Storyboarder', 'Motion artist'], firstJob: 'Storyboard ten seconds' },
  { id: 'marketing', name: 'Marketing', project: ['Campaign', 'Campaigns'], team: ['Strategist', 'Copywriter', 'Analyst'], firstJob: 'Three post ideas' },
  { id: 'sales', name: 'Sales', project: ['Account', 'Accounts'], team: ['Researcher', 'Outreach writer', 'Pipeline keeper'], firstJob: 'Prepare for a call' },
  { id: 'care', name: 'Customer care', project: ['Queue', 'Queues'], team: ['Triage', 'Reply writer', 'Help writer'], firstJob: 'Sort ten sample messages' },
  { id: 'accounting', name: 'Accounting', project: ['Client', 'Clients'], team: ['Bookkeeper', 'Controller', 'Checker'], firstJob: 'Tidy an expense list' },
  { id: 'hr', name: 'HR', project: ['Topic', 'Topics'], team: ['Recruiter', 'People partner', 'Policy writer'], firstJob: 'Write a job advert' },
  { id: 'legal', name: 'Legal', project: ['Matter', 'Matters'], team: ['Contract reader', 'Researcher', 'Clerk'], firstJob: 'List the risks in a sample contract' },
  { id: 'operations', name: 'Operations', project: ['Process', 'Processes'], team: ['Planner', 'Process writer', 'Checker'], firstJob: 'Write one procedure' },
  { id: 'logistics', name: 'Logistics', project: ['Route', 'Routes'], team: ['Dispatcher', 'Stock keeper', 'Route planner'], firstJob: 'Compare two sample routes' },
  { id: 'product', name: 'Product', project: ['Product', 'Products'], team: ['Product lead', 'Researcher', 'Writer'], firstJob: 'Write a one-page brief' },
  { id: 'teaching', name: 'Teaching', project: ['Class', 'Classes'], team: ['Lesson planner', 'Examiner', 'Tutor'], firstJob: 'Plan one lesson' },
  { id: 'study', name: 'Study', project: ['Subject', 'Subjects'], team: ['Tutor', 'Note maker', 'Quiz master'], firstJob: 'Make a quiz from notes' },
  { id: 'research', name: 'Research', project: ['Study', 'Studies'], team: ['Searcher', 'Reader', 'Statistician'], firstJob: 'Summarise two papers' },
  { id: 'health', name: 'Healthcare admin', project: ['Service', 'Services'], team: ['Scheduler', 'Letter writer', 'Checker'], firstJob: 'Draft a reminder letter' },
  { id: 'construction', name: 'Construction', project: ['Site', 'Sites'], team: ['Estimator', 'Site planner', 'Safety writer'], firstJob: 'Build a materials list' },
  { id: 'home', name: 'Home and personal', project: ['Plan', 'Plans'], team: ['Organiser', 'Travel planner', 'Budget helper'], firstJob: 'Plan a weekend' },
];

export const MOST_PACKS = 3;
const FALLBACK = PACKS[0]!;

/** With several professions the plain word wins, because "Client" would be wrong for half of the work. */
export function wordsFor(ids: readonly string[]): readonly [string, string] {
  const chosen = PACKS.filter((p) => ids.includes(p.id));
  return chosen.length === 1 ? chosen[0]!.project : FALLBACK.project;
}
