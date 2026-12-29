# Study: glass panels, and following every agent

Written 24 December 2026. Question: how should the panels look and work, so one person can follow many agents without effort?

## What the sources say
1. **Glass is for controls, not for content.** Apple uses Liquid Glass for the layer that floats above (bars, menus, panels) and warns against glass on the content itself or glass on glass. Where there is much text, use the "regular" kind that blurs and evens out what is behind. [Apple, Materials](https://developer.apple.com/design/human-interface-guidelines/materials.md), [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219)
2. **Glass can hurt reading.** Nielsen Norman Group criticised it: whatever lies on top of something else gets harder to see. People can ask their system for less transparency, and the app must listen. [NN/g](https://nngroup.com/articles/liquid-glass)
3. **Following agents is about attention, not chat.** Tools for this sort work by "what needs me", keep questions in one place, and keep progress apart from alarms. The evidence is experience from makers, not formal research. [Parallel agents need a dashboard](https://dev.to/tl77/parallel-agents-need-a-dashboard-not-chat-4ic3), [Agent management interface patterns](https://www.goodreads.com/author_blog_posts/25825518-agent-management-interface-patterns), [How do you stay aware](https://www.producthunt.com/p/pushary/how-do-you-stay-aware-of-what-your-ai-coding-agents-are-doing)
4. **A dashboard nobody opens is worthless.** What matters must also come to you: the waiting card and the red light already do that here.

## What was wrong here
- The list sorted by project. With 30 projects, the one agent waiting for you could be far down.
- It said what someone does now, but not since when, or how the day went.
- Panels were flat white and covered the town like stickers.

## Decisions
| Question | Decision |
|---|---|
| Which parts are glass? | Bar, room buttons, brief, person panel, menus, search, hints. Never glass on glass. |
| Full pages? | A thick, almost solid sheet over the blurred town. Rows on it are plain. |
| Reading | Text on glass has at least 4.5:1 contrast even over a black scene. Tested by calculation in `tests/glass.test.ts`. |
| Less transparency, slow computer | Solid panels by the system setting or when you choose the lighter mode. When the computer is only busy for a moment, the glass stays and blurs less. |
| Order of work | Needs you, at work, waiting for a helper, finished today, quiet today. Longest wait first. |
| How the day went | One line per agent over the last 12 hours, from the first to the last sign of life. It does not claim they worked all that time. |
| Projects | Still one click away: "By project". |

## Later
Steer several agents at once, a phone view that starts with "Needs you", and saved filters.
