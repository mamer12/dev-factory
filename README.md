# Dev Factory

![The town, with one building per project. The projects shown are invented.](docs/town.webp)

A living 3D city for your AI agents. Every project is a building or a floor, every agent is a person at work, and one look tells you who is busy, who is finished and who needs you.

It runs on your computer. The app itself sends nothing anywhere. Only when you ask an agent a question does Claude answer it, through your own Claude account.

## Start

You need Node 20.19 or newer and [pnpm](https://pnpm.io).

```bash
pnpm install
```

```bash
pnpm start
```

Open http://127.0.0.1:4880. The first visit asks a few questions: what you do, which projects belong where, and how your city should look. Nothing about your agents is read before that, and every answer can be changed later under View.

## What you can do

- **Look from above or walk in.** Four looks (realistic, evening, cartoon, miniature), and either a street with a building per project or a tower per space with a floor per project.
- **Reception** says who is waiting for you and what arrived.
- **Deliveries** holds finished work. Accepting a parcel puts a private tick next to it. It does not merge, send or delete anything.
- **Chats** shows your Claude Code conversations by project. Go on with one, start a new one, give work to a team member or make a new one, and type `/` for a skill. You choose how free it is: only look, ask first, or edit files. A chat that is open in another program goes on in a copy. When an agent needs a yes, a small card says so wherever you are in the city.
- **One goal for the whole team**: in a new chat or a routine, choose "The whole team". One agent leads: plans, hands out the work, has it checked by someone else and tells you what came out. You set the most it may use, and Stop ends the helpers too.
- **Routines** are reminders for you and work your team does at set times, each with its own limit. They run while Dev Factory is open. Work that is more than an hour late is skipped, and you see why.
- **Red and confetti**: a floor with someone who needs you, or whose job stopped too early, gets a red line, and a card tells you why it stopped. Accepting finished work throws a little confetti, unless your computer asks for less motion.
- **Documents**: add PDF, Word, Excel, PowerPoint, picture and text files to a project, read them here and send them along with a message. Dev Factory keeps a private copy in its own folder. Claude only sees a document you send along.
- **Follow everyone**: the list shows all agents of all projects by what they need, with who has waited longest for you on top, and a line for the last 12 hours. "By project" is one click away.
- **What someone has done**: click an agent to see who gave them the job, whom they gave work to, what came back and what was saved in the project meanwhile. Only from records, nothing is guessed. Three ready questions help you begin a talk.
- **Glass panels**: solid when your system asks for less transparency or you pick the lighter mode. The reasons are in `docs/ui-study.md`.
- **Story look**: a calm town with tiled roofs, paper windows, blossom, mist and drifting petals. When you come into a place its name appears with one true line about who is at work. Pick it under the view options.
- **Walking**: W walks and the mouse steers without a button. Hold the right button to walk to where you look. Space jumps, Shift runs, and a click walks there by itself.
- **Out in the street**: ride a bike or the open car, and eat something at the tea cart. The gardener, the letter carrier and the others live in town. They are not agents, and what they tell you about your agents comes from the records only.
- **Furniture works**: walk up to a sofa, a chair or the coffee and press E, or click it. Walk on to stand up.
- **The whiteboard** on every project floor shows who needs you, who is doing what and what is done, taken from what your agents really do. Reception shows how much of your Claude plan is used, asked from Claude Code only while you look.
- **New project** turns an idea into its own folder next to the project it came from, with a short README.
- **A whole team** for any of the 20 professions can be added in Chats, under New chat. You see every file before it is saved as an ordinary Claude Code helper.
- **Messages** shows the messages and daily reports that the Control Center app has collected on this computer. It is off until you switch it on for a space, and it only reads.
- **Ideas** suggests what could come next in a project, only when you press the button. You first see every line that would be sent. It uses a little of your Claude plan, with a monthly limit per space.
- **Back office** shows how Claude Code is set up: instructions, skills, team members, schedules, connectors and permissions. Names and one-line descriptions only, and nothing can be changed there yet. Scheduled jobs are only counted, because a job can belong to one space.
- **Your own names and groups** for projects and agents. Folders keep their names.
- **Find anything** with Ctrl+K, or open the list, which shows the same facts without the city.
- **Talk to an agent.** A question goes to a separate copy of its session, so the running work is never disturbed.

## What it reads

| What | Why |
| --- | --- |
| Folder names and dates, git branch names and the titles of saved changes | To find projects and show what changed |
| Claude Code's own session logs | Names, models, states and a short description of the work |
| The databases of Codex and OpenCode, if you switch them on | Names, models, states and titles. They are opened for reading only |
| Claude Code's settings | Names of what is set up. Commands and addresses are never shown |

It does not open your project files. Prompts, commands, file contents and secrets are left out of the picture.

## Where your settings are

Your answers and your ticks are in `~/.config/dev-factory`, not in this folder. Ticks are kept in a separate file for each space. The invented names of your agents are in `data/names.json`, which git ignores.

| Setting | Meaning |
| --- | --- |
| `DEV_FACTORY_HOME` | Another place for your settings |
| `DEV_FACTORY_PORT` | Another port than 4880 |

## Which AI tools

Claude Code works fully. OpenCode works in Chats: pick it in the setup, then choose the company and the model for each new chat. Before anything is sent, you confirm that this company may read it. Routines, ideas and documents still run on Claude Code only. Agents of Codex are shown, and you talk to them in their own app. Codex and OpenCode need Node 22.13 or newer.

A project that brings its own OpenCode settings (`.opencode`, `opencode.json` or `opencode.jsonc`, also in a folder above it) can't be opened from here. Those settings can start programs before you are asked, and OpenCode has no switch that stops all of them.

OpenCode does not ask about everything it does, so Dev Factory checks for itself: a command runs only when you allowed exactly those words, and an edit or a search goes ahead unasked only when every file it touches is an ordinary file of that folder.

Others are recognised during the setup and named as not supported yet. A new tool needs an adapter that follows `server/adapter/types.ts`.

## For developers

```bash
pnpm types
```

```bash
pnpm test
```

## Credits

- People and movements: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) through [rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs), MIT.
- Cats: [vinish.dev](https://vinish.dev/free-3d-models/cats), CC BY 4.0.
- Typeface: [Rubik](https://fonts.google.com/specimen/Rubik), SIL Open Font License.
