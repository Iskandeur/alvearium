<div align="center">

# Alvearium

**You run five coding agents. One board tells you which one is waiting on you.**

A live ticket board for **Claude Code** (terminal and claude.ai/code) and **OpenAI Codex CLI**.
Zero dependencies. Two commands to install. Nothing leaves your machine unless you host a server.

```bash
claude plugin marketplace add Iskandeur/alvearium
claude plugin install alvearium@session-board
```

![The board: what waits on you, what is in progress, what is next](docs/screenshots/board-desktop-light.png)

</div>

## Why you want it

Agents stop and ask: approve a command, add a secret, pick between two options, review a PR. The
question scrolls away in a terminal you are not looking at, and the agent sits idle for hours.

- **Nothing waits unseen.** Every session becomes a ticket. When one needs you, it jumps to the
  *Waiting on you* lane, with the exact question and the buttons to answer it.
- **One place for every agent.** Many sessions, many repos, many machines, Claude and Codex, one
  board. Filter by repo, session, agent or person.
- **Agents plan with you.** They file tickets for what only you can do, split long work into
  steps with priorities and dependencies, and pick the next unblocked one themselves.
- **Your queue, ordered.** *Next* says what to do now, and the *Matrix* sorts your open tickets
  on the important × urgent grid.
- **Live, on your phone too.** The page updates as things happen, in light and dark, desktop and
  phone, in English and French.
- **Yours.** Local mode keeps a SQLite file under `~/.claude/`. A self-hosted server (one Node
  process, one Docker image) adds sharing, members and invitations.

## Watch it work

Recorded on a demo board with made-up tickets.

**An agent asks, you answer in one tap.** A ticket arrives while the page is open, with its question,
its options and what happens if you do not answer. One tap on a button replies, with an Undo.

![A ticket arrives in the Waiting on you lane and is answered with one tap](docs/gifs/board.gif)

**Jot something down, it becomes a ticket.** The round **+** button opens one text box. Send, and the
ticket is on the board, handed to your assistant.

![Quick capture: type a line, send, the ticket appears in To do](docs/gifs/capture.gif)

**The matrix puts your queue on important × urgent.** Do now, Schedule, Clear fast, Later. Each ticket
says why it sits where it does; a click opens it.

![The matrix view, then a ticket opened from the grid](docs/gifs/matrix.gif)

**Next tells you what to do now.** Open tickets that nothing blocks, by priority, with what each one
unblocks and its dependencies in the panel.

![The Next view, then a ticket with its dependencies](docs/gifs/next.gif)

## See it

| Answer in one tap | Do the important thing first |
| :-: | :-: |
| <img src="docs/screenshots/waiting-lane-mobile-light.png" alt="The Waiting on you lane on a phone: questions with Yes / No and A / B / C buttons" width="260"> | <img src="docs/screenshots/matrix-desktop-light.png" alt="The matrix: Do now, Schedule, Clear fast, Later" width="520"> |
| Agents ask a question with its options and a default; you answer from the lane. | Urgent × important, computed from deadlines, waiting time and your priorities. |

| What is next | Tickets that wait for the world |
| :-: | :-: |
| <img src="docs/screenshots/next-desktop-light.png" alt="The Next view" width="400"> | <img src="docs/screenshots/on-hold-panel-desktop-light.png" alt="A ticket on hold until a pull request is merged" width="400"> |
| Open, unblocked tickets by priority and by what they unblock. | A ticket can sleep until a PR is merged, a date comes, or you reply, then wake an agent. |

| Dependencies and history | Replies and hand-overs |
| :-: | :-: |
| <img src="docs/screenshots/detail-deps-desktop-light.png" alt="A ticket with its dependencies and its who-to-whom history" width="400"> | <img src="docs/screenshots/replies-board-desktop-light.png" alt="Two unread replies on the board" width="400"> |
| Blocked tickets say by what; every change says who made it. | Unread replies surface on the board, filtered by the actor they are for. |

More in [`docs/screenshots`](docs/screenshots): the feedback inbox, members and invitations,
dark mode, the phone layouts, and a change made in one tab showing up in another without a reload.

## Quick start

1. **Install** (Node.js 22.13 or later on your `PATH`):
   ```bash
   claude plugin marketplace add Iskandeur/alvearium
   claude plugin install alvearium@session-board
   ```
2. **Restart your open Claude Code sessions**: a plugin loads when a session starts.
3. **Look**: type `/board` in a session. Tickets for your sessions are already there.
4. **Ask for work to be tracked**: *"Split this migration into steps and file a ticket for anything
   I have to do."* The agent files them; `/alvearium:ticket next` shows what is left.
5. **Want the web page, sharing or a phone view?** Host the server (one Docker image): see
   [*The web page*](#the-web-page) and [*Pointing a machine at a server*](#pointing-a-machine-at-a-server).
   **Codex CLI?** One script: [*Use with OpenAI Codex CLI*](#use-with-openai-codex-cli).

Everything below is the reference: what runs, what it reads and sends, every view, every setting.

## What it looks like in a terminal

```
WAITING ON YOU (3)
  ⌨ SB-5 Approve Bash: npm run db:migrate -- --env staging · 6m · api@fix/token-refresh
  ⌨ SB-6 Add REFRESH_LOCK_TTL to the staging secrets · 38m · api@fix/token-refresh
  ☁ SB-7 Add a sliding-window rate limiter to the public API [review] · 22m · api@claude/rate-limit
      PR: https://github.com/acme/api/pull/412
      open: https://claude.ai/code/session_01…

IN PROGRESS (2)
  ⌨ SB-1 Fix the token refresh race in the auth middleware · 2h · api@fix/token-refresh
  ⌨ SB-17 Accessibility pass on the product page (WCAG AA) · 25m · web

TO DO (4)
  ⌨ SB-4 Add a regression test · 2h · api@fix/token-refresh
  …
```


## What Alvearium runs, reads and sends

Alvearium is a Claude Code plugin, also usable from OpenAI Codex CLI, plus an optional self-hosted
server.

**What runs**

- **Hooks** (`hooks/hooks.json` → `hooks/report.mjs`): one zero-dependency Node script run by Claude Code on hook events (SessionStart, UserPromptSubmit, Stop…; none per tool call since 0.9.40). It turns the session state into tickets.
- **Interrupt observer** (`hooks/hooks.json` → `hooks/interrupt.mjs`, Claude Code 2.1.335 or later): when a turn is interrupted, appends the raw hook input as one `{ts, payload}` line to `~/.claude/session-board/interrupts.jsonl` (or under `SESSION_BOARD_DIR`; 1 MB, one older file kept). It changes nothing in the session or on the board. The plugin declares no minimum Claude Code version for it, so older versions keep everything else.
- **MCP server** (`mcp/server.mjs`, stdio): lets Claude create/update/list tickets through MCP tools (`ticket_create`, `ticket_next`, …).
- **Mod** (`hooks/hooks.json` → `modules: ["./mod.mjs"]`): draws the status line and implements an instant `/board` in the terminal (Claude Code v2.1.287+).
- **Slash commands** (`commands/*.md`): `/alvearium:board`, `/alvearium:ticket`, `/alvearium:install-cloud` just run the Node scripts in `scripts/`. The first two pre-approve their own script, and only it, so they also work in the default permission mode. This README writes `/ticket` for short: on a terminal with the plugin, type `/alvearium:ticket` (the bare name exists only in the copy committed for cloud sessions).
- **Under Codex**: the same hook script and MCP server, started by Codex with `--codex` (see *Use with OpenAI Codex CLI*). No mod, no slash commands.

**What it reads**

- From the environment: `SESSION_BOARD_URL`, `SESSION_BOARD_TOKEN`, and optional knobs like `SESSION_BOARD_SEND_TEXT`, `SESSION_BOARD_MIRROR_TASKS`.
- From disk (local mode): `~/.claude/session-board/board.db` and small helper files under the same directory.
- From the session transcript (the `transcript_path` Claude Code hands the hook; skipped when `SESSION_BOARD_SEND_TEXT=0`): the last reply when a `Stop` or a waiting notification carries none, and the first prompt of a session the board has no title for (its first 256 KB only).
- From plugin config: `server_url` and `token` (stored by Claude Code; `token` is `sensitive`).

**What it sends**

- Nothing leaves the machine in local mode.
- In server mode, it sends HTTPS requests **only** to the host of `SESSION_BOARD_URL` (or the `server_url` option). It never follows redirects (a redirect is treated as a gateway/login page, and is reported as an error).
- Authentication is a Bearer token (`SESSION_BOARD_TOKEN` or the `token` option). In claude.ai/code, `SESSION_BOARD_TOKEN=proxy` means: do not send an Authorization header; the cloud agent proxy injects the configured API credential.
- Credentials in a command or a prompt are replaced by `[redacted]` before they leave (header values, `Bearer …`, `?token=`/`?key=` query values, `*_TOKEN=`/`*_KEY=` assignments, `--token`/`--password` flags, URL passwords, and well-known token shapes). The server applies the same filter to what older clients send (0.4.2).

## Tickets, sessions, and where tickets come from

A **ticket** is the unit of the board: key (`SB-12`), title, markdown body, status, kind, assignee
(`user`, `claude`, or any agent id), priority `P0`–`P3`, labels, sub-tickets, dependencies, links
(PR, cloud session, file, URL), and a history of every change and comment, with who made it and for
whom. A **session** is a context: a session has zero, one or many tickets, and you filter on it.

Statuses: `todo`, `in_progress`, `waiting_on_user`, `review`, `done`, `cancelled`, `failed`. The
board's columns are derived: **Waiting on you** = waiting on you, in review or failed, assigned to
you, plus the *to do* assigned to you whose kind asks a gesture of you (`decision`, `action`,
`question`; never a session, a hook ticket or a trace such as a `note`); **In progress**; **To do**; **Done** folded away. Done tickets older than 30 days leave the
default views (they are never deleted; *Show archived* brings them back).

Tickets come from three places:

1. **Hooks, automatically.** Each session gets one ticket that follows it (in progress while Claude
   works, *review* when the turn ends, *failed* on an API error, *done* when the session ends). A
   permission prompt or a question opens a *waiting on you* sub-ticket that closes by itself when the
   session moves on. One review ticket per session, not one per turn.

   | Hook event | Ticket |
   | :- | :- |
   | `UserPromptSubmit` | session ticket **in progress**; open questions close. A permission or a question answered in the middle of a turn closes when the turn ends |
   | `PreToolUse`, `PostToolUse` | not installed since 0.9.40: they started a program at every tool call. `hooks/report.mjs` still reads them; to have them back, add them to your own `settings.json` with the same command as the other events |
   | `UserPromptSubmit` carrying a background task's report (`<task-notification>`, a Monitor's progress) | nothing: the session ticket keeps its status, and so does the turn the report starts, unless that turn needs you (0.5.4) |
   | `PermissionRequest`, `Elicitation`, `Notification` (`permission_prompt`, `elicitation_dialog`, `agent_needs_input`) | a **waiting on you** ticket (*Approve Bash: …*, or the question). Its body carries the question Claude's last reply ended on, the session's folder and the `claude --resume <id>` line to get back into it (0.5.4) |
   | `Stop`, `Notification` (`agent_completed`) | session ticket **review**, with the end of Claude's last message and the PR link |
   | `StopFailure` | session ticket **failed**, with the error |
   | `SessionEnd` | session ticket **done**; unanswered questions cancelled |
   | `TaskCreated`, `TaskCompleted` | Claude's own task list mirrored as `claude` tickets (`SESSION_BOARD_MIRROR_TASKS=0` to turn off) |
   | `SubagentStart`, `SubagentStop` | a line in the session ticket's history: *Claude → Explore: started it*, *Explore → Claude: finished: …* |

2. **Claude, through MCP tools.** The plugin ships a small MCP server (`ticket_create`,
   `ticket_update`, `ticket_next`, `ticket_list`, `ticket_comment`, `ticket_message`, `ticket_get`, `ticket_attachment`, `board_feedback`)
   and a skill telling Claude when to use them: an action item only you can do ("add the
   `STRIPE_KEY` secret", "review PR #412"), a long task split into prioritized sub-tickets with their
   dependencies, what to pick next, what is left at the end, and what wasted its time. Tickets attach
   to the current session and repo by themselves.
3. **You**, from the web page (create, edit title / status / labels / priority, comment, close,
   sub-tickets) or the terminal (`/ticket`).

When an agent messages someone about a ticket outside the board (a chat, a mail, an SMS), `ticket_message`
records it in the ticket's history: the channel (`slack`, `email`, `sms`… a short slug of your own), the
direction (`out`, the default, or `in`), who it went to as a free label (a name or a role rather than an address: it is stored as is), when, and an optional excerpt cut at
280 characters. The page shows it with an icon for the known kinds of channel and a neutral one otherwise. It
sends nothing and moves nothing; the API takes it as `{ "message": { … } }` on `POST /api/tickets/:key`.

The hook is one zero-dependency Node script. It never blocks or fails your session: network calls
time out after 2 s, every error is swallowed, it always exits 0, and hot-path events run `async`.

## Waiting for the world (0.8.0)

A ticket on hold (`ticket_hold`, 0.6.0) leaves every lane and comes back by itself when what it waits for
happens: its blockers closed (`blocked_by`), a pull request merged (`pr_merged`), a time (`time`), a
reply (`reply`). 0.8.0 adds `external`: a state of the world the board cannot see itself.

A `pr_merged` hold on a private repository needs `BOARD_GITHUB_TOKEN` (read access) on the server.
When GitHub refuses to show the pull request (401, 404, or a 403 that is not a rate limit), the board
says so once in a comment on the waiting ticket instead of leaving a hold that never lifts. If a relay of
yours already reports those merges through `POST /api/holds/pr` (a script with its own GitHub access),
set `BOARD_PR_RELAY` to its name: the comment then says that relay watches the pull request, and no
token is needed on the board.

The ticket's panel says what it waits for and what happens then, with a button to lift the hold by
hand; a ticket that waits for nothing yet has a *Put on hold…* form.

![The panel of a ticket on hold: it waits for a pull request to be merged, then wakes an agent](docs/screenshots/on-hold-panel-desktop-light.png)
([dark](docs/screenshots/on-hold-panel-desktop-dark.png), [the form at 390 px](docs/screenshots/hold-form-mobile-light.png),
[the form at 390 px, dark](docs/screenshots/hold-form-mobile-dark.png).)

The tickets on hold sit in the *On hold* drawer under the lanes, each with what it waits for; a long
wait ends in "…" inside its card, and its tooltip keeps the full text.

![The On hold drawer: three tickets on hold, the longest wait ends in an ellipsis inside its card](docs/screenshots/on-hold-drawer-desktop-light.png)
([dark](docs/screenshots/on-hold-drawer-desktop-dark.png), [at 390 px](docs/screenshots/on-hold-drawer-phone-light.png),
[at 390 px, dark](docs/screenshots/on-hold-drawer-phone-dark.png).)

A ticket woken 5 times (`BOARD_HOLD_MAX_BOUNCES`) refuses a new hold: a loop goes to someone who
decides. Since 0.9.3 only the wakes of the last 7 days count, and a person (not an agent) lifting a
hold by hand starts the count again.

```json
{ "condition": { "type": "external", "what": "the hall motion sensor sees someone come in",
                 "deadline": "2026-11-02T22:00:00Z",
                 "otherwise": { "type": "assign", "to": "user", "text": "Nothing was seen: check the sensor." } },
  "then": { "type": "wake", "actor": "builder" } }
```

- `what` says the state in words; it is what the ticket shows as *waits for*.
- Whoever sees it (a polling script, a home-automation hook, an agent) lifts the hold with a proof:
  `POST /api/tickets/ALV-12/hold/fire` `{ "proof": "on at 19:42, entity history" }`, or
  `ticket_hold` with `fire_proof`. The ticket comes back through `then` (or the default step), and
  the proof stays in its history: *Back with @builder: seen: … (on at 19:42 …)*.
- `deadline` is optional. When it passes unmet, the ticket comes back on its own through `otherwise`
  (absent: the same step as `then`), and the history says *not met: … was not seen by …*.
- The board never polls anything for an `external` hold: the watcher lives where the state can be
  read, and needs only a token that may write tickets.

## Ticket keys (0.5.3)

Tickets are numbered `ALV-1`, `ALV-2`… A board created before 0.5.3 keeps its `SB-` keys (they are in
notes, links and commit messages) until you choose: set `BOARD_KEY_PREFIX=ALV` (2 to 8 letters) on
the server and restart it. The choice is kept in the database. Only the number identifies a ticket:
`SB-523`, `ALV-523` and `523` open the same one everywhere (API, MCP tools, `/ticket`, search, and
page links like `?ticket=SB-523`), so switching renumbers nothing and breaks no old link.

A key typed in the search (0.9.12) puts that ticket first in its lane, closed or archived, and opens
the Done drawer when it is closed; the other matches are the tickets that cite that exact key. The
page also works under a sub-path of a reverse proxy opened without its trailing slash (`/alvearium`).

## Searching with a query (0.10.0)

Words in the search box find the tickets that contain every one of them, in the title, the
description, the comments or the labels, as before. Nothing else to learn. When you want more, the
same box reads a small query language, close to GitHub's and Gmail's. The `?` at the end of the box
opens the syntax, with examples you can tap.

| You type | You get |
| :- | :- |
| `login crash` | every word, anywhere in the ticket |
| `"login page"` | these words side by side |
| `status:todo` | a filter: field, colon, value |
| `-label:noise` or `NOT label:noise` | leave these out |
| `status:todo,review` | any of these values |
| `p:P0 OR label:urgent` | either side (`\|` works too) |
| `(p:P0 OR p:P1) is:blocked` | parentheses group |

Spaces mean AND. OR joins the two terms beside it, before the spaces:
`status:todo label:a OR label:b` is `status:todo AND (label:a OR label:b)`. Field names and values
ignore case and accents (`Priorité:p1` reads as `priority:P1`).

| Field (aliases) | Values |
| :- | :- |
| `is` | `open`, `closed`, `blocked`, `unblocked`, `archived` (closed for more than 30 days), or a status |
| `status` (`s`, `statut`) | `todo`, `in_progress`, `waiting_on_user`, `review`, `failed`, `on_hold`, `done`, `cancelled`, `open`, `closed` |
| `priority` (`p`, `prio`) | `P0`…`P3` or `none`; `p:<=P1` is P0 and P1 (P0 comes first, as on the board), `p:P1..P2` a range |
| `assignee` (`to`), `author` (`by`), `actor` (either) | an actor id, `me` (you, or the invited member reading), or a prefix: `assignee:lupi/*` |
| `label` (`#`) | `label:vigie` or `#vigie`; `label:ci-*` for a prefix |
| `type` (`kind`), `subtype`, `importance`, `origin`, `source` | the ticket's value (`type:decision`, `importance:high`, `origin:cloud`) |
| `repo`, `branch`, `machine`, `session` | a value, a prefix with `*`, or `none`; `repo:api` is the repo name under any owner |
| `created`, `updated`, `closed` | a day (`2026-10-01`), `today`, `yesterday`, a range (`2026-10-01..2026-10-15`), `>` / `<` a day, or an age: `updated:7d` and `updated:<7d` are less than 7 days ago, `updated:>7d` more (`30m`, `12h`, `7d`, `2w`, `3mo`, `1y`) |
| `has`, `no` | `priority`, `label`, `repo`, `branch`, `parent`, `session`, `importance`, `pr`, `blocker`, `children` |
| `key`, `parent` | a key or its number; `key:>100`, `key:ALV-10..ALV-20` |
| `title`, `body` | the text contains these characters |

A query the board cannot read never empties the board in silence: a line under the box says what
it did instead, and offers the corrected query when it can guess it. An unknown field is searched
as text (`stauts:todo`: "Did you mean status?"); a value it cannot read leaves that filter out
(`status:tdo`: "Did you mean todo?"); an unknown type still filters, since a client may invent its
own. `OR` must be in capitals: a lower-case `or` is a word. A URL or a time (`10:30`) stays text,
and so does a minus before a digit (`-5`). Days (`2026-10-01`, `today`) are UTC days; an age (`7d`)
counts back from now. `-type:x` leaves that type out without bringing the feedback inbox in; a
positive `type:` or `is:archived` reaches the tickets the views leave out by default.

The language lives in the server (`lib/query.mjs`, no dependency): the API reads it in `q` on
`GET /api/tickets`, `/api/tickets/board` and `/api/tickets/next`, alongside the other filters, and
returns `query: { errors, fix }` when it found a problem.

## Realtime

The page keeps one connection open to `GET /api/stream` (Server-Sent Events) and redraws only the
cards that changed, with a short flash, the moment a hook, an agent or another tab changes a ticket:
no reload, no flicker. The dot in the header says **Live**; if the stream cannot be opened (a proxy
that buffers, a network change) it reconnects by itself with backoff and polls every 10 s meanwhile
(**Polling**). An open ticket refreshes too, unless you are editing it.

The stream sends one `change` event per committed change, with a minimal payload
(`{ type, op, key, fields, version }`: `type` is `ticket`, `comment`, `dependency`, `reorder` or
`session`), and a `:` heartbeat comment every 15 s. Its headers (`Cache-Control: no-cache`,
`X-Accel-Buffering: no`) keep nginx and similar proxies from buffering it. If you put the server
behind your own reverse proxy, make sure it streams responses (for nginx, `proxy_buffering off` is
implied by the header; for a Node relay, pipe the body instead of reading it whole).

## Dependencies and priority

- **Priority** `P0` (drop everything) to `P3` (some day); 0.2 values are migrated
  (`urgent`→`P0`, `high`→`P1`, `medium`→`P2`, `low`→`P3`), and the API still accepts those names.
- **"A blocks B"**: `blocked_by` on create, `blocked_by_add` / `blocked_by_remove` on update (API,
  MCP, `/ticket block SB-5 --by SB-3`, or the *Dependencies* section of the ticket panel). Many to
  many; a dependency that would close a cycle is refused. Each ticket carries `blocked` (an open
  blocker remains), `blocked_by` and `blocking`. A blocked card is hatched with a ⛔ badge. When its
  last blocker is done (or cancelled), the ticket is unblocked by itself and its history says so;
  reopening the blocker blocks it again.
- **Who set it (0.9.5)**: each priority remembers who set it (`priority_by`). On a ticket assigned to
  you, or on a project, a priority an agent set is a **proposal**: the card reads **P1?**, its tooltip
  and the ticket panel say who proposed it, and the panel offers **Confirm P1**. Setting a priority
  yourself, or the same value again, makes it yours; an agent changing it makes it a proposal again.
  Until you confirm it, a proposal above `P2` counts as `P2` in your lane and in the matrix, unless the
  ticket has a deadline (`due:` label, or a date in the *Without an answer* line). An agent's priority
  on its own work is just its priority. Ticket payloads carry `priority_by`, `priority_by_name` and
  `priority_proposed`; an existing board reads who set each priority back from the history once.
- **Important for you (0.9.18)**: an assistant's daily reading of your queue, apart from priority.
  `ticket_update` (and `PATCH /api/tickets/:key`) take `importance` (`high`, `medium`, `low`, or empty to
  clear), `importance_reason` (one concrete reason, 160 characters) and `importance_rank` (position in your
  whole queue, 1 = first). The card shows a **↑ for you** chip; the panel has High / Medium / Low / Clear.
  Your word wins: once a human set the level, an agent's write of `importance` or `importance_reason` is
  ignored (the rank may still move), and the history keeps each change (`importance high → low`).
  "Waiting on you" orders your own `P0`/`P1` first, then `importance_rank`, then the level, then as before.
  In the matrix `high` counts as important; a `low` you set removes it, unless your priority is `P0`/`P1`.
  Payloads carry `importance`, `importance_reason`, `importance_rank`, `importance_by`,
  `importance_by_name` and `importance_yours`.
- **Your projects lend their priority (0.9.5)**: a ticket under a project (a sub-ticket, at any depth,
  or one carrying `<label>-id:<name>` like the project) counts at the priority you gave the project when
  it has no priority of yours and the project's is higher. A project priority an agent proposed lends
  nothing. Payloads carry it as `project_priority: { key, title, priority }`.
- **Manual order**: drag a card in the *To do* column or a row in *Next* (`POST
  /api/tickets/SB-5/move { before | after }`). Dropped among tickets of another priority, it takes
  that priority.
- **Next** (page view, `GET /api/tickets/next`, MCP `ticket_next`, `/ticket next`): open tickets that
  nothing blocks (to do and in progress), most important first, then your manual order, then the
  oldest. Session, question and feedback tickets are not work and stay out. Same filters as the list
  (repo, session, actor, assignee, label…), plus the number of blocked tickets left aside.
- **Related (0.9.13)**: the ticket panel lists, under *Related*, its sub-tickets, the tickets blocking
  it, the tickets it blocks, and the tickets of the same front: when the ticket carries
  `<label>-id:<name>` (`front-id:<name>` by default), every ticket with a label ending in `:<name>`
  (the same id, or a label such as `card-of:<name>` that points at it). Closed ones are greyed, each
  opens on a click; the section is open up to 5 entries, collapsed above, absent when empty. The
  server computes it: `GET /api/tickets/SB-12` carries `related: [{ key, title, status, rel }]`
  (`rel` is `child`, `blocked_by`, `blocks` or `front`), 50 entries at most.

## Reading and writing long tickets (0.5.10)

- **A wider ticket.** Drag the left edge of the open ticket to resize it (between 380 px and the
  width of the window minus 96 px, so there is always some board left to click). The width is kept
  in this browser; double-click the edge to go back to 560 px. The edge is also a focusable
  separator: arrows resize it (Shift for bigger steps), Home and End go to the bounds, Enter resets.
  The **expand** button next to *Done* opens the ticket nearly full screen, its text in a readable
  column; Esc goes back to the side panel, a second Esc closes it. On a phone the ticket already
  fills the screen: no edge, and since 0.5.13 the button reads the whole ticket instead (see below).
- **Copy and read wide.** The description and every comment carry two small buttons (quiet at rest
  since 0.5.13, full on hover or focus with a mouse, always full on a touch screen): **copy** puts the raw markdown on the
  clipboard (not the rendered text; "Copied" for a moment), **read wide** opens that text alone in a
  large reading view, with a switch between *Rendered* and *Markdown* (both selectable, the choice is
  kept in this browser), its length, and a copy button. On plain HTTP, where browsers have no
  clipboard API, the copy falls back to the older method.
- **Markdown** renders nested lists (by indentation, numbering kept across a nested list or a blank
  line: `2.` no longer restarts at 1), and comments get the same styles as the description (lists,
  code, quotes, tables).
- **Nothing is cut any more.** A comment and a ticket body hold up to **64 000 characters**
  (`MAX_TEXT_CHARS` in `lib/core.mjs`). Until 0.5.9 a comment silently lost everything past 4 000
  characters and a body past 8 000. Above the limit the write is refused, whole, with `413` and a
  message (`comment too long: 70 123 characters, the limit is 64 000. Nothing was saved: shorten it
  or split it into several comments.`): through the API, the MCP tools (`ticket_comment`,
  `ticket_create`, `ticket_update`, `board_feedback`, checked before anything is sent) and the page,
  where a counter appears near the limit and the *Comment* button waits past it. An update that
  carries a comment that is too long changes nothing at all. The ticket routes accept requests up to
  814 KiB, enough for a body and a comment of 64 000 characters even when JSON spends 6 bytes on each
  (control characters), so the limit is always the one in characters, with its message; every other
  route keeps 64 KiB. A request over its byte limit now gets its `413` answer instead of a reset
  connection, as long as it is less than 256 KiB over (further than that, the connection is cut).
  Titles stay one line of 200 characters, shortened visibly with `…` as before.

![The ticket expanded](docs/screenshots/ticket-expanded-desktop-light.png)

([resizing](docs/screenshots/panel-resize-desktop-light.png), [reading view](docs/screenshots/reader-desktop-light.png),
[reading view at 390 px](docs/screenshots/reader-mobile-light.png), [a comment over the limit](docs/screenshots/comment-limit-desktop-light.png).)

## Quick capture (0.9.19)

A round **+** button sits in the corner of the page. One tap opens a single text box with the cursor in it (on a phone the
keyboard comes up at once). Type what is on your mind, then **Send** (or Ctrl/Cmd+Enter). The ticket is filed as you wrote it:
the body is your text unchanged, the title is its first line, the label is `capture`, the status `todo`. Escape or a tap outside
closes the box without losing the text; it stays until a send goes through. Viewers do not see the button.

The ticket is assigned to `claude` unless the board names another assistant with `BOARD_CAPTURE_ASSIGNEE` (an actor id; the page
reads it from `GET /api/version`, `capture.assignee`). What happens next is up to that assistant: rewrite the title, fill the
body, set a priority, hand the ticket on, or put it back on your pile with a question.

## Finding your way around (0.5.13)

The tools of 0.5.10 were there but hard to find: a resize edge invisible until hovered, buttons that
only appeared on hover, nothing at all on a phone, and no word when the board changed.

- **A visible grip.** The left edge of an open ticket shows a small grip of three dots, mid-height,
  in both themes; it turns accent with the edge line on hover, focus or drag. Its tooltip says
  *Drag to widen · double-click to reset*.
- **Copy and read wide, always there.** The two buttons on the description and on every comment stay
  visible at 45 % opacity and come to full on hover or focus (and are always full on a touch
  screen). Each has a tooltip and an `aria-label`. Where the browser offers no clipboard API (plain
  HTTP, a frame without the permission), the fallback copy now selects the text explicitly, which
  iOS needs for a tap to copy.
- **Phones and narrow windows** (900 px and less, where the ticket fills the screen): the button next
  to *Done* stays, and opens the **whole ticket** (title, description, every comment) in the reading
  view, rendered or as markdown, with its copy button.
- **What's new.** When the version a browser was last shown differs from the one the server runs, a
  note above the board lists what changed (*What's new in 0.5.13*, 3 to 5 items), names the versions
  skipped since the last visit, and offers *See all changes*: the whole history in the reading view.
  × closes it for that version. A new browser is shown the current version only, never the backlog;
  a rollback shows nothing. The browser remembers the version in `localStorage`
  (`alvearium.seen-version`, behind a guard: a private window simply shows the note again). The
  notes live in [`server/changelog.json`](server/changelog.json), written for the people who use the
  board, newest first; `GET /api/changelog` serves them with the server version. When the server
  restarts on another version while a page stays open, the page says so and offers *Reload*.
- **Help one click away.** A **?** button in the header (or the `?` key) opens *Shortcuts and
  gestures*: the keys, plus each button and gesture with the icon you will find on the page (grip,
  expand, copy, read wide, done), the version, and *What's new*. On a touch screen the gestures come
  first.

![What's new, above the board](docs/screenshots/whatsnew-desktop-light.png)

([the grip, at rest](docs/screenshots/ticket-grip-desktop-light.png), [shortcuts and gestures](docs/screenshots/help-gestures-desktop-dark.png),
[the whole ticket at 390 px](docs/screenshots/reader-ticket-mobile-light.png).)

## Replies and hand-overs (0.5.15)

**A reply you have not read** shows on its card as a *Reply* dot: someone else commented on a ticket
you opened or commented on, after your last comment and after you last opened it. The bar counts them
(*3 unread*); press it, or `u`, to see only those tickets. The number counts open tickets only (a
reply on a done or cancelled ticket stays in the filter but asks nothing). Opening a ticket marks it read. The
server keeps this per reader (`ticket_seen`), so a ticket read on the phone is read on the computer.
`GET /api/unread` gives `{ count, open, tickets }`, `?unread=1` filters any list, and
`POST /api/tickets/:key/seen` marks one read.

**Your comment hands the ticket over.** When the owner comments on an open ticket:

- the ticket goes to the actor the comment names (`to`, or the first known `@mention`, sub-actors
  included: `@crew/router`);
- with no mention, a ticket that sat with you goes to the installation's router, set by
  `BOARD_DEFAULT_ROUTER` (an actor id, for example an agent that dispatches work). Without it nothing
  moves, as before;
- a ticket waiting on you (waiting, review, failed) goes back to *To do*, so it leaves your lane.
- a comment that tags a session only (`@session/1a2b3c4d`) hands the ticket to nobody: see below.

**Tag one Claude Code session.** Type `@` in a comment: after the agents, the list offers the sessions
seen in the last 2 hours (`GET /api/sessions/taggable`), each as `@session/<first 8 characters of its
id>` with its repo, subject and start time. The comment waits in that session's queue; at the session's
next prompt, its `UserPromptSubmit` hook asks the server for it (`"mentions": true` in the event, the
reply carries `mentions`) and adds it to the turn as context, with the ticket key to answer on. Only the
token that sent the session's first event receives its tags. From 0.9.38 the hook acknowledges what it
added: the ids go back with its next event (`"mentions_ack": [...]`), and a comment not acknowledged is
handed again at the next prompt, at most 3 times; a hook that sends no `mentions_ack` gets each comment
once, as before. Only the owner's comments are queued (an agent's never are), never to an invited
member's session (it has no handle and is not in the list, which only the owner can read), and a handle
that matches two sessions reaches neither. A session idle at its prompt gets the comment when the human
next writes in it.

**A session opened on a ticket follows that ticket.** Start a session with `SESSION_BOARD_TICKET=ALV-12`
in its environment (a launcher behind a "continue this ticket" button sets it) and the board links the
two. At each of the session's prompts, its `UserPromptSubmit` hook receives the comments posted on
ALV-12 since its previous turn (the reply carries `linked`), from every author except the session's own
actor, each delivered once. The owner's comments are quoted as the owner's words; any other author's
comment is quoted as information from that author, to check, not an instruction. Only the linked ticket,
never another one; an invited member's session is never linked. This does not change tags: a tag
(`@session/…`) still reaches a session only from the owner's comments. Taking up a ticket, read it whole
with `ticket_get` and `full: true` (the default view keeps the last 5 comments, shortened, and says what it hides; `SESSION_BOARD_TICKET_GET=long` brings back the last 15 entries). A long history
comes in pages of about 60,000 characters; the answer names the `from=N` that reads the next page.

Pictures pasted into a comment are visible to the assistant (0.9.22): `ticket_get` lists each one under its
comment (`attached: #84 capture.png (image/png, 117 KB, 1170x2532)`), and `ticket_attachment` with that `id`
returns the picture as an image block. The kind is decided by the bytes; a file that is not a picture, or is
above `max_bytes` (default 5 MB), is described in text instead. A comment that is only a picture shows as the
bare mark and its attachment line, so look before asking for a screenshot.

It comes back to you only when the assignee hands it back explicitly: assigned to you again, or set to
waiting on you. Its own comments do not. Session tickets (kept by the hooks), closed tickets and a
comment sent with its own status or assignee change are left as they are.

![Two unread replies on the board](docs/screenshots/replies-board-desktop-light.png)

([dark, filtered](docs/screenshots/replies-board-desktop-dark.png), [at 390 px](docs/screenshots/replies-mobile-light.png),
[at 390 px, dark, filtered](docs/screenshots/replies-mobile-dark.png).)

**A comment is stored once (0.9.14).** The same comment (same author, same text once trimmed, no new
file) posted again on the same ticket within 10 seconds is a replay: `POST /api/tickets/SB-12/comments`
answers `200` with the ticket as it is (the first post answers `201`), and an update that carries it
again in `comment` applies its other fields only. This covers the page, the MCP `ticket_comment` tool and
`/ticket comment`. The page also disables its Comment button, Enter and Ctrl+Enter while a comment is
being sent.

## Matrix: important × urgent (0.5.14)

*Matrix*, next to *Board*, *Next* and *List* (or the `m` key), puts your open tickets on the classic
2 × 2 grid: **Do now** (urgent and important), **Schedule** (important, not urgent), **Clear fast**
(urgent, less important), **Later** (neither). Click a ticket to open it in the panel on the right;
`j` / `k` move through them. *Mine* (the default) shows what is assigned to you or waiting on you;
*All open* adds the agents' work, session traces aside. The choice is remembered per browser
(`alvearium.matrix-all`). The filters and the search apply as on the other views.

The board stores no "urgency" or "importance" field, so the grid is a projection of what it already
knows, and the line under the switch states it:

- **Urgent** = a deadline within 2 days (or past), or waiting on you for 3 days or more. The deadline
  is a `due:YYYY-MM-DD` label when there is one, else the date in the *Without an answer* line of a
  request: an ISO date, a day/month date (`15/10`, `15.10.2026`, day first), *today*, *tomorrow*, or
  *in 48 h* / *within 2 days* counted from the ticket's last status change. A ticket put off with
  *Later* is not urgent until it comes back.
- **Important** = P0 or P1 as it counts for you (0.9.5): your priority, or the one you gave the
  ticket's project. A priority an agent proposed counts as P2 at most until you confirm it, unless the
  ticket has a deadline (see *Who set it* under *Dependencies and priority*). What a ticket unblocks for
  the agents (the ⚡ score, *unblocks N*) is shown on the card but does not count: what is worth the
  most to the agents is not what matters most to you. Before 0.9.5 a top-half ⚡ score or an answer that
  unblocked work made a ticket important.

Inside a box, tickets are ordered by how far they sit from the centre of the grid (most urgent and
important first), and each one says why it is there (*due in 5 h · project P0*, *P0 proposed, counted P2*). Under 700 px the four
boxes stack, *Do now* first.

![The matrix, desktop, light](docs/screenshots/matrix-desktop-light.png)

([dark](docs/screenshots/matrix-desktop-dark.png), [at 390 px](docs/screenshots/matrix-mobile-light.png),
[at 390 px, dark](docs/screenshots/matrix-mobile-dark.png), [a ticket opened from the grid](docs/screenshots/matrix-open-desktop-light.png).)

## Ticket actions (0.5.11)

An installation can add its own buttons to the ticket detail: *Open a coding session*, *Deploy a
preview*, *Create a branch*. A click calls a webhook **from the server**, which answers with an
optional link to open and an optional message. The board knows nothing about what the action does.

![A ticket with its actions](docs/screenshots/ticket-actions-desktop-light.png)

([at 390 px, dark](docs/screenshots/ticket-actions-mobile-dark.png).)

**Declaring them.** Point `SESSION_BOARD_ACTIONS_FILE` at a JSON array (8 actions at most):

```json
[
  {
    "id": "open-session",
    "label": "Open a coding session",
    "icon": "🖥️",
    "url": "https://hooks.example.com/board/open-session",
    "token_env": "OPEN_SESSION_HOOK_TOKEN",
    "allow_hosts": ["sessions.example.com"],
    "timeout_ms": 40000
  }
]
```

| Field | |
| :- | :- |
| `id` | 1 to 32 lowercase letters, digits, `-` or `_`; unique |
| `label`, `icon` | the button: up to 40 characters, and an emoji (optional). Since 0.9.11 `label` may also be one text per language, `{ "en": "Continue in Claude Code", "fr": "Continuer dans Claude Code" }`: the page shows the one of its language, else `en` |
| `url` | the webhook, without credentials. `https`, or plain `http` only on this machine or a private network: `localhost`, `127.0.0.0/8`, `::1`, `host.docker.internal`, `10/8`, `172.16/12`, `192.168/16` (the token must not cross the internet in clear). Redirects are not followed |
| `token_env` | the **name** of the environment variable that holds the webhook's token (at least 16 characters), sent as `Authorization: Bearer <token>`. The token itself never goes in the file |
| `allow_hosts` | the only hosts a returned link may point to (https, default port). Empty: the action opens nothing |
| `timeout_ms` | how long the server waits for the webhook, 1 000 to 120 000 (default 10 000) |

The page itself reads English or French (0.9.11): French when the browser's language is French, English otherwise. `?lang=en` or `?lang=fr` in the address, or `alvearium.lang` in the browser's local storage, chooses. Dates follow it. What tickets say is never translated.

An unreadable file, a mistake in it or a missing token stops the server at startup, with a message
that names the action and the field: a typo never leaves a button that silently does nothing. With
Docker, mount the file read-only and pass the token through the environment, in a
`docker-compose.override.yml` next to the compose file:

```yaml
services:
  session-board:
    environment:
      SESSION_BOARD_ACTIONS_FILE: /run/session-board/actions.json
      OPEN_SESSION_HOOK_TOKEN: ${OPEN_SESSION_HOOK_TOKEN}
    volumes:
      - ./actions.json:/run/session-board/actions.json:ro
    # only if the webhook runs on the Docker host itself:
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

**What the webhook receives**: `POST` with `{ "ticket": "ALV-12", "actor": "user", "action":
"open-session" }`. The key, who clicked and which action, **never the ticket's title, body or
comments**: a webhook that needs them reads the ticket through the API with a token of its own (an
agent token, say), so what it can see is decided by that token. **What it answers**: `{ "open_url":
"https://…", "message": "…" }`, both optional, JSON, at most 16 KiB. A non-2xx answer shows its
`error` or `message` to the person who clicked (plain text, 300 characters at most); a 2xx answer
speaks through `message` only. A webhook that stalls while answering, or answers more than 16 KiB,
counts as a failure (`504` or `502`), never as a success.

**Who and how often.**

- Only the **owner and admins** run actions (the `runAction` right); members, viewers and agent
  tokens get `403`. Only they get the list too (`GET /api/actions`: id, label, icon and allowed
  hosts, never the URL nor the variable); anyone else gets an empty list, and no buttons.
- From the page, a click is an ordinary change: session cookie **and** CSRF token, cross-site refused.
- One click every 10 seconds per person (`429` with `Retry-After`), one action at a time per ticket
  (`409` while one runs).
- Every run is in the **audit log** (`action.run`: who, which ticket, which action, the outcome
  `ok` or `ko` with its reason, and for a link its host only).
- The link is checked **twice**: by the server (https, default port, no credentials, a host of
  `allow_hosts`, else `502` and nothing is opened) and again by the page before it opens it.

**In the page.** The tab opens at the click itself, blank and cut from the board (`opener` set to
null, what `noopener` does), because a tab opened when the answer comes back would be blocked as a
popup; it receives the link once both checks pass, or closes if the action fails. It sends no
`Referer` (`no-referrer`, on the tab and on the fallback link). If the browser blocked it anyway,
the message under the buttons carries the link to open by hand.

| Route | Who | |
| :- | :- | :- |
| `GET /api/actions` | anyone | owner, admin: `{ actions: [{ id, label, icon, allow_hosts }], can_run: true }`; others: `{ actions: [], can_run: false }` |
| `POST /api/tickets/<key>/actions/<id>` | owner, admin | runs it: `{ open_url?, message? }`, or `{ error }` with `403`, `404`, `409`, `429`, `502` or `504` |

## What we need from you, in the ticket (0.5.9)

The 0.5.8 buttons were too many and too big on the cards, and most decisions need the context of the
ticket anyway. So the answer now lives **in the open ticket**, and a card only offers buttons when
its author wrote down everything needed to answer without opening it.

**The block** (a format shared with the tools that open tickets for you). In the body of a ticket,
three lines are recognised, in English or in French, in any case, with or without bold or a bullet,
a space before the colon or not. Nothing else of the body is interpreted.

```
Ask: Which payment provider do we integrate for the launch?
Options: A) Alder — lowest fees, no refunds API ; B) Birch — higher fees, full refunds API (default: B)
If no answer: I integrate Birch on Friday at noon and tell you.
```

| English | French | What it is |
|---|---|---|
| `Ask:` | `Ce que j'attends de toi :` | one sentence |
| `Options:` | `Options :` | `A) label — consequence ; B) …`, lettered A, B, C in order, two at least, at most five; `(default: B)` or `défaut : B` at the end, or `(default)` after one option. Absent for a plain action or yes/no. The options may also sit on the lettered lines under `Options:`. |
| `If no answer:` | `Sans réponse :` | what happens, and when |

`GET /api/tickets/board` (lane cards) and `GET /api/tickets/:key` return it as
`ask: { question, options: [{ id, text, consequence }], defaut, sansReponse, complete } | null`.
`complete` is true when there is a question, a way to answer (two options or more; or a yes/no or an
action to mark done, which the ticket kind tells) and a fallback. The buttons themselves are
described by `gesture` (the old `ask` field of 0.5.8: `{ type: choice | yesno | done | none, options,
default }`); the block's options win over the ones inferred from the body.

**Migrating from 0.5.8.** The `ask` field of a lane card in 0.5.8 (`{ type, options: [{ id, text }], default }`,
the description of the buttons) is now called **`gesture`**, with the same shape; `ask` is the block above
(or `null`). Nothing in this repository read the old field (the MCP server, the CLI, the hooks and the
statusline do not use it; only the page did, and it follows). A client of yours that read
`card.ask.type` or `card.ask.default` must read `card.gesture.type` / `card.gesture.default`; on a card
without a block `ask` is `null`, so the old code fails visibly rather than silently. `ask_lines` lists the
0-based body lines the block shows in full (the page hides exactly those from the description; a line the box
does not show, such as prose after `Options:`, stays). The parser reads a body of 200 KB at most, 3000 lines,
a line of 4000 characters at most, once per distinct body.

- **Open ticket**: the block is shown highlighted above the details (question, each option with its
  consequence, the default marked, what happens without an answer), and a **reply bar** is fixed at
  the bottom of the panel (and at the bottom of the screen on a phone): one button per option, or
  Yes / No, or Done, then Later and Not for me. Same gestures, same Undo as 0.5.8. The default
  option has an accent border and an underlined label, nothing filled. A ticket without a block
  keeps the 0.5.8 inference (options read from the body, Yes / No, Done) in the same bar.
- **Card of the lane**: title, the `Ask:` line (or the start of the body when there is none), the
  fallback in small print, `unblocks N`, priority. **Buttons only when the block is complete**;
  otherwise one discreet *Reply ›* link opens the ticket. Buttons are 36 px tall on a desktop
  and 44 px on a phone, same look as the other controls of the page.
- `POST /api/tickets/:key/answer` is unchanged.

![The lane at 390 px](docs/screenshots/waiting-lane-mobile-light.png)
![An open ticket with its reply bar, at 390 px](docs/screenshots/ticket-reply-mobile-light.png)

([lane, 1280 px](docs/screenshots/waiting-lane-desktop-light.png), [ticket, 1280 px](docs/screenshots/ticket-reply-desktop-light.png).)

## The "Waiting on you" lane answers in one tap (0.5.8)

Since 0.5.9 the buttons are in the open ticket and on the cards whose block is complete (see above). Each card of the lane (a `todo` decision, action or question assigned to you is in it, wherever it was created) shows the buttons its kind calls for, and the lane is ordered by what your
answer unblocks.

- **A decision** gets one button per option, read from the ticket body (`A) …`, `B) …`; plain bullets
  and numbered lines count too when the kind is `decision`). The default is highlighted when the body
  marks it (`(default)`, `(recommended)`) or says it (`Default: B`, `I recommend B`, `if you do not
  answer I will go with option 2`). A decision without options, or a question that reads as one
  (`Should we …?`), gets **Yes / No**. An action or task gets **Done**. A permission or a session
  question has no button: it is answered in the session.
- **Later** (tomorrow, in a week, in a month) puts the ticket in *To do* until that date, then it
  comes back to your lane by itself; the ticket carries `snoozed_until` meanwhile, so a reminder bot
  can stay quiet. **Not for me** hands it back to whoever opened it (Claude when you did).
- A tap posts a comment as you (`Answer: B — <the option>`, `Answer: yes`, `Answer: done`,
  `Later: not before 2026-01-17, …`, `Not for me: handed back to <actor>`) and moves the ticket:
  an answered decision goes to the creator as `in_progress`, *Done* closes it. Everything is
  reversible: the toast offers **Undo**, which restores status, assignee and date. `POST
  /api/tickets/SB-5/answer { answer: option | yes | no | done | later | decline, choice, days }`
  does the same thing for any client and returns `{ ticket, previous }`.
- **Order** (0.9.5): `P0` to `P3` as they count for you (an agent's proposal capped at `P2` without a
  deadline, your project's priority when higher; see *Dependencies and priority*), then the oldest wait.
  Before 0.9.5 the tickets whose answer unblocked something came first. A card says **unblocks N**: open tickets it blocks, plus its open sub-tickets,
  plus jobs waiting on it (label `blocks-job`, or `blocks-jobs:3` for several, at most 9 per ticket).
  A job label only counts when it was set by a human or by an agent named in `BOARD_JOB_ACTORS`
  (comma-separated ids; `ops` also covers `ops/job-4`); any other writer's label is ignored, so
  nobody could climb the lane by labelling (it no longer orders the lane at all). The lane is capped at 200 cards like the other columns, the
  counts being exact. Each lane card carries `unlocks`, `gesture` (called `ask` in 0.5.8) and `ask` (the block) in `GET /api/tickets/board`.
- **Undo** only goes through while the ticket is exactly as the tap left it (status, assignee, date
  and last update); if an agent or another tab touched it since, nothing is undone and the toast says
  so (`409`, `{ answer: 'undo', previous, expect }` on the same route).

## What became of the closures (0.9.31)

Counting closures rewards whoever closes fastest. `GET /api/closures?weeks=8` (anyone who reads the board)
reads the status history the board already keeps and returns, per actor and per week (ISO week, UTC, named
by its Monday): the tickets moved to **done**, the share **reopened within 7 days** (done → todo or
in_progress), and the tickets moved to **review** with the share **sent back** (review → in_progress). A
share always comes with its `n` and with `settled`, the part of `n` that can already be judged: a closure
less than 7 days old and not reopened is counted, not judged. Closures made in bulk (5 or more by one actor,
each within 5 minutes of the previous one) are counted apart in `done.bulk` and `done.regular`. `lines` has
each row as one sentence, `read_as` the rules of the reading. Nothing is scored, ranked or graded from it, and
the rows are sorted by week then name, never by a rate: read it next to the closures, and let someone other
than the actor audit it. The calculation is `closureRows` in `lib/closures.mjs`, and so is its card
(`CLOSURES_FIGURE`, returned as `figure`): what it measures, its clock (the ISO week, a 7-day window), what it
does not see, and what it must not be used for (grading or ranking an agent, comparing two agents, reading a
closure alone).

## Scores on the "Waiting on you" lane (0.5.12)

The board knows what your answer unblocks on the board itself; it cannot know what it is worth to the
agents behind it: how much work a job waiting on you would do next, how long your gesture takes,
which project matters most this week. An installation that knows (a daemon that runs your agents and
measures what their jobs cost) can post it, and the cards show it.

Since 0.9.5 a score is information, not an order: it says what your answer is worth to the agents, which
is not what it is worth to you. It no longer orders the lane, and no longer makes a ticket important in
the matrix. A board where the agents' throughput sorted your queue pulled you toward the gestures that
kept them busy, ahead of your own errands, health or deadlines.

- `PUT /api/roi { summary?, scores: [{ key, score, note?, badge? }] }` replaces the whole snapshot: a
  score (a number from 0 up) and a one-line reason per ticket (at most 200 characters), an optional
  `badge` (at most 40 characters, *unblocks the agents ~2 pts*) shown on the card instead of the bare
  number, plus one line for the lane (at most 300). Keys that name no ticket come back in `unknown`. An empty `scores`
  with no `summary` clears everything. No ticket history is written: a score is a view the installation
  recomputes, not an edit.
- **Who may post**: the owner, or an agent token whose actor `BOARD_JOB_ACTORS` names (the same trust as
  the `blocks-job` label; `ops` also covers `ops/scorer`). Members, admins included, and any other
  agent get `403`. `GET /api/roi` (anyone who reads the board) returns the snapshot as stored, with `at`,
  `actor` and `stale`.
- **The lane**: a score does not move a card. A card shows **⚡** with the badge as sent (or the bare
  score without one: **⚡ 42**, **⚡ 2.5**, **⚡ <0.1** under 0.05, never a bare 0). The score has no unit
  the board knows of: it is in the installation's own points (*pt*), which the ⚡ tooltip says. The reason
  shows on hover, and under the badge when you tap it (a phone has no hover); the open ticket shows the
  same line above "Needs your answer"; the lane line sits under the lane title with when the scores were
  posted (*updated 12 min ago*, *just now*). Under it, *How is this computed?* (0.9.10) opens a short
  note: who posted the line, that *pt* is the installation's unit (the board is not told what one point
  is worth: say it in your own `summary` and `badge`), that a minus over time means less agent work waits
  on you, and that the numbers move each time the installation posts, not because of the page. A card's
  ⚡ says what the score is on hover and to a screen reader. `GET /api/tickets/board` carries `roi: { score, note, badge }`
  on each lane card, `roi_summary: { text, at, actor }` and `roi_snapshot: { at, actor, scores, summary,
  stale }` (null when nothing was posted); `GET /api/tickets/SB-12` carries `roi`.
- **Figure cards** (0.9.30): on hover, keyboard focus or tap (a phone has no hover), the ⚡ shows a short card:
  what the number measures, where its clock starts, what it does not see, and what it must not be used for
  (adding it up, comparing two weeks, choosing your next move). A card is written next to the code of its
  figure (`ROI_FIGURE` in `lib/roi.mjs`) with `defineFigure` from `lib/figures.mjs`, and the page marks the
  figure with `data-figure="<id>"`. The server fills the cards into the page when it serves it, so there is no
  new route. `test/figures.test.mjs` fails when a marked figure has no card: a new number ships with its sheet.
- **Stale**: a snapshot older than 6 hours is ignored (no badge, no line), so an installation that
  stops posting never leaves old scores on your cards. The lane says *Scores out of date* with when
  they were last posted, instead of letting them vanish without a word. Post again at each pass.

The board never computes a score: the formula is the installation's.

![The lane ordered by score, the lane line, and a ticket with its reason](docs/screenshots/roi-ticket-desktop-light.png)

([the lane alone](docs/screenshots/roi-lane-desktop-light.png).)

## Actors and threads

An **actor** is whoever acts on the board: `{ id, type: human | agent | subagent | system, name }`.
Built in: `user` (you), `claude`, and `hook` (the session itself). Every history line carries its
`actor` and, when there is one, a `target`: *CI bot → You* for a comment addressed to you, *Claude →
Explore* when Claude starts a subagent, *Explore → Claude* when it reports back (from the
`SubagentStart` / `SubagentStop` hooks, `agent_id` and `agent_type`), *Claude → ci-bot* when a
ticket is handed over. Tickets record `created_by`; `assignee` takes any actor id (`user` and
`claude` work as before). Cards show the assignee's avatar; the *Actor* filter shows what an actor
holds or opened. The *Actor* and *Assignee* filters list people and lasting agents first; one-off
runs (`bot/job-12`, `bot/wake-7`) are grouped under *Others*, those with open tickets first, then
the newest, 50 at most (0.9.9). An agent with no open ticket and no activity for two weeks goes under
*Others* too, in those filters and in the ticket's *Assignee* menu (0.9.24).

**Pictures (0.5.0).** Every actor, human or agent, can have a profile picture: click its avatar
anywhere (a card, the panel, the history) and choose *Upload picture*. A crop dialog opens: the
image is shown behind a circular preview; drag to center and zoom, then upload. The page sends a
256 px square (WebP, or PNG where the browser cannot encode WebP) ([board](docs/screenshots/avatars-board-desktop-light.png),
[dialog](docs/screenshots/avatar-dialog-desktop-light.png)). Without one, the avatar shows coloured initials (the colour
comes from the id). The server keeps PNG, JPEG and WebP only, checked by their first bytes (the
file name and the declared type are ignored, so an SVG renamed `.png` is refused), at most 256 KiB
and 1024×1024 px, and serves them with their own type, `nosniff` and a sandbox CSP. It never
downloads a picture from a URL. An agent token may set the picture of its own actor and sub-actors only.

Optional environment variables, all off by default (nothing changes when they are unset), read by
the hooks and the MCP server of a session:

| Variable | Effect |
| :- | :- |
| `SESSION_BOARD_ACTOR` | id of the agent running this session (e.g. `ci-bot`, `job-42`), instead of `claude`; its subagents become `ci-bot/Explore` |
| `SESSION_BOARD_ACTOR_NAME` | its display name |
| `SESSION_BOARD_THREAD` | one stable name for a conversation that lives across several short sessions (a bot, a tmux loop, CI): all those sessions share **one** session ticket, which follows the latest session and is not closed at `SessionEnd` |
| `SESSION_BOARD_SESSION_TICKETS=0` | no automatic tickets at all for this session (session, questions, task mirror, subagent lines): for routine or scripted sessions. Tickets created explicitly through MCP still attach to the session |
| `SESSION_BOARD_FEEDBACK_ASSIGNEE` | who the tickets filed by `board_feedback` are assigned to (an actor id: `user`, `claude`, `ci-bot`…). Default `user`, the owner of the board. Set it when an agent triages the feedback inbox for you; a value that is not an actor id makes `board_feedback` fail with an error naming the variable rather than file the feedback elsewhere |
| `SESSION_BOARD_PERMISSION_TICKETS` | `1` / `0` / `auto` (default). Whether a permission request opens a "waiting on you" ticket. `auto`: yes, except in a non-interactive `claude -p` session (`CLAUDE_CODE_ENTRYPOINT=sdk-cli`), where nobody can answer the prompt: the request is auto-denied, and the ticket would open and close within seconds in the list of a human who never saw the prompt. Set `1` for a headless session that a human really does answer (a remote-control session, a custom permission-prompt tool) |

### Agent tokens (0.4.0)

`SESSION_BOARD_ACTOR` is a name an agent gives itself, so with the main token anything an agent
sends without it (the `/ticket` CLI, a bare `curl`) counts as **you**. An agent or a bot that runs
sessions unattended (a daemon, CI) should get its own token instead: the actor then comes from the
token, not from a header.

On the server, put one line per agent in `agent-tokens` in the data directory (or the file named by
`SESSION_BOARD_AGENT_TOKENS_FILE`), and restart it:

```text
# <actor> <token>      generate a token with: openssl rand -hex 32
ci-bot  3f9c…
```

Give that agent its token as `SESSION_BOARD_TOKEN` instead of the main one. A request made with it:

- is always attributed to its actor (`ci-bot`), or to a sub-actor under it named by
  `SESSION_BOARD_ACTOR` / the header (`ci-bot/job-42`, and its subagents `ci-bot/job-42/Explore`).
  `user`, `claude`, `hook` or another agent's id in the header fall back to `ci-bot`; a display name
  `You` or `user` is dropped;
- may read everything, create, update, comment, reorder and report hook events (the sessions it
  reports belong to it);
- may not `POST /api/import` or `DELETE /api/sessions/<id>`: both replay or erase history (`403`).

`user` and `hook` cannot be agent actors, every token must be at least 24 characters and differ from
the main token, and the server refuses to start on a line it cannot read.

## Members, roles and invitations (0.5.2)

A board can have several humans. Each one has a name, a role and personal tokens; the history
names whoever did what (no more anonymous *You* once there are two of you). The server checks the
role on every route, whatever the page shows.

A member who connects their own Claude Code with a personal token gets what it asks (questions,
permission prompts, finished turns) in their own *Waiting on you*, not in the owner's (0.9.4): the
first column of the page is always the queue of whoever looks at it.

| Role | Can | Why this role exists |
| :- | :- | :- |
| `owner` | everything, including members, invitations and every token | one person answers for the board. The owner is the actor `user` of the whole history and whoever holds the server token (`SESSION_BOARD_TOKEN`): an existing install changes nothing, and ownership moves only by handing over that token, never through the API |
| `admin` | everything except touching the owner: change roles, revoke members and their tokens, invite, import, delete sessions, read the audit log, run ticket actions | so the owner is not the only one who can let a colleague in or lock someone out |
| `member` | create, comment on, reorder and change tickets; report sessions from its own Claude Code | the everyday collaborator |
| `viewer` | read only (board, tickets, live updates) | someone who follows without changing anything |
| `agent` | an agent token (see *Agent tokens*): read and write tickets as its actor or a sub-actor, nothing else | unattended bots and daemons |

Every human, whatever the role, may change its own name and picture and manage its own tokens.
Changing another actor's name or picture is for the owner and admins (an agent may still name and
picture itself and its sub-actors). Names are unique among active members and can never be *You*,
*user*, *owner*, *admin*, *claude*, *hook* or *system*. A member's own Claude shows as
`<member>/claude`, and a header can never make a request count as another human.

**The Members page** (the people icon in the header): your name, picture, role and tokens; the list
of members with their role (owner and admins change it from a menu) and a *Revoke* button (two
clicks); the audit log for owner and admins. Revoking someone is immediate: their tokens and page
sessions stop working on the next request and their live stream is closed.

**Personal tokens** (`alvm_…`) are for the plugin and the CLI: put one in `SESSION_BOARD_TOKEN` on
your machine and your sessions report as you, with your role. A token is shown once and stored
hashed (SHA-256), never in clear. **The page** trades whatever token you paste for an httpOnly,
Secure, SameSite=Strict session cookie (30 days) and keeps no token in the browser's storage; every
change it makes carries a CSRF token, and a cross-site request is refused. The old `/#token=` link
still works for the owner. Failed authentications are rate limited per address (30 per 5 minutes,
then `429`); a valid token is never slowed down. Behind a proxy you run, set
`SESSION_BOARD_TRUST_PROXY=1` so the limit keys on `CF-Connecting-IP` / `X-Forwarded-For`.

| Route | Who | |
| :- | :- | :- |
| `GET /api/me` | anyone | `{ id, name, role, humans }` |
| `POST /api/session`, `POST /api/logout` | humans | page session cookie from a Bearer token; end it |
| `GET /api/members` | humans | members and roles (token counts for owner and admins) |
| `PATCH /api/members/<id>` | owner, admin; yourself for `name` | `{ role }` (`admin`, `member`, `viewer`), `{ name }` |
| `DELETE /api/members/<id>` | owner, admin | revoke (never the owner) |
| `GET`, `POST /api/tokens`, `DELETE /api/tokens/<id>` | humans | your tokens (`{ label }`); admins may revoke anyone's but the owner's |
| `GET /api/audit` | owner, admin | who invited, renamed, changed a role, revoked, created a token, ran a ticket action, and when |

### Inviting someone

On the Members page, owner and admins pick a role (`member`, `viewer` or `admin`, never `owner`),
a lifetime (7 days by default, 1 to 30) and an optional note, then *Create link*. The link is shown
once; send it to that person only. It works **once**: the first person who opens it chooses a name
and joins with that role; the same link then answers *already used*. A pending link can be revoked
from the same list, and an expired one stops working by itself. The list shows who joined from
each link, and the audit log who invited whom.

The invitee's browser is signed in right away (session cookie), and the page shows their personal
token once, for the Claude Code plugin or the CLI on their machine
([invitation](docs/screenshots/members-invite-desktop-light.png),
[joining](docs/screenshots/invite-accept-desktop-light.png),
[token shown once](docs/screenshots/invite-joined-desktop-light.png),
[a viewer's board](docs/screenshots/viewer-board-desktop-light.png),
[Members](docs/screenshots/members-desktop-light.png), [phone](docs/screenshots/members-mobile-dark.png)).

How the link is protected: its secret is 32 random bytes, stored only as a SHA-256 hash; it travels
in the URL fragment (`/#invite=…`, never sent to the server or to a `Referer`) and in POST bodies,
never in a query string; the page drops it from the address bar as soon as it loads. Accepting and
checking links are limited to 10 attempts per address every 15 minutes, cross-site requests are
refused, and two people racing on one link end with one member.

**HTTPS is required** for anyone but the owner: the session cookie is `Secure`, so browsers keep it
only over HTTPS (or on `localhost`). On a plain-HTTP address, invitees can still use their token
with the plugin and the CLI, but the page will not stay signed in.

**Behind an access proxy** (Cloudflare Access, an SSO gateway, a VPN): the invitee must get past it
first. Allow their e-mail in the proxy's policy for the board's address before you send the link,
or the link will stop at the proxy's login page.

| Route | Who | |
| :- | :- | :- |
| `POST /api/invites` | owner, admin | `{ role, days, note }` → `{ id, token, path }`, shown once |
| `GET /api/invites`, `DELETE /api/invites/<id>` | owner, admin | list with status (`pending`, `used`, `expired`, `revoked`); revoke |
| `POST /api/invites/check`, `POST /api/invites/accept` | anyone holding the link | `{ token }`; `{ token, name }` → member, personal token (once), session cookie |

## Feedback inbox

A board-wide inbox for what does not work or could work better, written by the sessions themselves.
The MCP tool `board_feedback` (`title`, `detail`, `type`: `bug` | `suggestion` | `friction`,
optional `about` and `priority`) files a ticket of kind `feedback`, with its context attached
(session, repo, branch, machine, actor, plugin version). The skill tells every session to use it as
soon as a tool, an instruction or the board itself makes it lose time, or when it sees an
improvement.

Feedback is assigned to `user`, the owner of the board, unless the session sets
`SESSION_BOARD_FEEDBACK_ASSIGNEE` (see *Actors and threads*). Feedback stays out of the board and the lists (ask for it with `kind=feedback`). The page has its
own **Feedback** view, with the open count in the header, filters by type, actor and repo, and a
resolution box: *Mark handled* (`done`) or *Won't do* (`cancelled`), with a comment kept in the
history.

## Install

The project was first called session-board. A few technical names keep that name on purpose,
so that nothing already installed breaks: the marketplace `session-board` (plugin id `alvearium`),
the `SESSION_BOARD_*` variables, the `~/.claude/session-board/` data folder and the `session-board`
MCP server name of the cloud copy.

Requires Node.js 22.13 or later (the board is stored with the built-in `node:sqlite`), on the `PATH`
of the shell that starts `claude`. On Windows, check it in that same shell (PowerShell, cmd or Git
Bash): `node --version`.

### Terminal sessions: a fresh install

```bash
claude plugin marketplace add Iskandeur/alvearium
claude plugin install alvearium@session-board
```

Then restart the sessions that are already open: a plugin loads when a session starts. That's it for
**local mode**: tickets live in `~/.claude/session-board/board.db` (on Windows
`%USERPROFILE%\.claude\session-board\board.db`) and cover every session on this machine.

### Updates

Each release bumps `version` (Claude Code caches a plugin by its version: "a manifest that pins
`version` keeps every user on the cached copy until its author changes the string", [plugin
loading](https://code.claude.com/docs/en/plugins/loading)). Where each kind of session gets it:

- **Terminal sessions (the plugin from this marketplace): turn auto-update on once.** Claude Code
  updates a plugin by itself only "when the marketplace they came from has auto-update turned on",
  and that is "off by default" for every marketplace that is not an official one; `marketplace.json`
  "has no field to turn it on" ([install and manage
  plugins](https://code.claude.com/docs/en/discover-plugins), [host a
  marketplace](https://code.claude.com/docs/en/plugins/host-marketplace)). So, once per machine:
  `/plugin` → **Marketplaces** → `session-board` → **Enable auto-update**. Or in
  `~/.claude/settings.json`:
  ```json
  { "extraKnownMarketplaces": { "session-board": { "source": { "source": "github", "repo": "Iskandeur/alvearium" }, "autoUpdate": true } } }
  ```
  From then on, a few minutes after the first message of a session, Claude Code fetches the new
  version; it loads at the next start (or `/reload-plugins` in the open session). With a server, a
  session whose plugin is older than the server says so once, with the command to update now.
  `DISABLE_AUTOUPDATER=1` also turns plugin updates off unless `FORCE_AUTOUPDATE_PLUGINS=1` is set.
- **Cloud sessions, per environment**: automatic since 0.3.3, with the setup script on `main` (see
  *Cloud sessions*): the clone-time hook checks the published version (one 5-second request at most
  every 10 minutes) and replaces the environment's copy when it is newer, even when the environment
  is cached and the setup script is skipped.
- **Cloud sessions, per repository** (committed copy): run `/alvearium:install-cloud` again and
  commit; a stale copy says so at session start.
- **`claude --plugin-dir <clone>`** (agents, scripts): keep the clone on `main` (`git pull --ff-only`
  on a timer); the next session started loads it.
- **The server**: `git pull && docker compose up -d --build`. Update it first when a release says so.
- **An old `session-board` install left next to Alvearium** (two lines under the prompt,
  `alvearium: …` and `session-board: …`; typically a copy synced from claude.ai, which the
  marketplace's rename does not move): a session start says so once, read from
  `~/.claude/plugins/installed_plugins.json`, `~/.claude/plugins/synced/` and `enabledPlugins`.
  Remove it with `claude plugin uninstall session-board@session-board`, or turn it off in
  claude.ai/code → Plugins (`claude plugin disable session-board@synced`).

### Terminal sessions: updating from 0.2.x

```bash
claude plugin marketplace update session-board
claude plugin update alvearium@session-board
```

Then restart every open session (`/exit`, then `claude --continue` to pick the conversation back
up). If you run a server, update it **first** (`git pull && docker compose up -d --build`): 0.3
migrates the database in place (priorities, creators) after a full copy next to it
(`board.db.schema1-<date>.bak`), and the 0.3 page needs the 0.3 API. A local `board.db` left by 0.2.0
moves to the server by itself at the next start (see *Storage and upgrades*). From 0.1: your existing
sessions are imported on first use (local `sessions/*.json`, or the server's `board.json`, which is
kept as `board.json.migrated`).

### Pointing a machine at a server

Run the server once, anywhere reachable over HTTPS:

```bash
git clone https://github.com/Iskandeur/alvearium && cd alvearium
openssl rand -hex 32 > token && chmod 600 token
mkdir -p data                       # else Docker creates it as root and the server cannot write it
printf 'SB_UID=%s\nSB_GID=%s\n' "$(id -u)" "$(id -g)" >> .env   # the container reads the token as you
docker compose up -d --build        # or: SESSION_BOARD_TOKEN=… node server/server.mjs
```

Then give each machine the URL and the token, in any of these ways (first match wins):

1. environment: `SESSION_BOARD_URL=https://board.example.com` and `SESSION_BOARD_TOKEN=…`. The
   simplest place, identical on every OS, is the `env` block of `~/.claude/settings.json`
   (Windows: `%USERPROFILE%\.claude\settings.json`):
   ```json
   { "env": { "SESSION_BOARD_URL": "https://board.example.com", "SESSION_BOARD_TOKEN": "…" } }
   ```
2. the plugin's own settings, asked at install time (the token is kept in secure storage). To change
   them later: `/plugin` → **Installed** tab → select the plugin → **Configure options**. The URL also
   shows in `/config`, the token does not (Claude Code leaves sensitive options out of `/config`).
   The hooks and the MCP server read them; the status line does not, so prefer 1 or 3 if you want it;
3. `~/.claude/session-board/config.json`: `{ "url": "…", "token": "…" }`.

The hooks, `/board`, `/ticket` and the MCP server all use the same setting. Agents and scripts that
start `claude` themselves can load the plugin without installing it (`claude --plugin-dir
<clone of this repo>`) and name themselves with the variables of *Actors and threads*.

### Checking that it works

1. `/alvearium:board` prints the board. Its first line ends with `source: server`
   when the URL and token are picked up (`source: this machine (local mode)` otherwise); an
   unreachable server prints
   `could not load the board`. (The instant `/board` of the mod prints the lanes without that line.)
2. Ask Claude: *“create a test ticket on the board”*. It calls `ticket_create`; the ticket shows on
   the page within a second (open `https://board.example.com/#token=<token>` once, the browser
   remembers the token). Delete the test session afterwards from the page, or with
   `DELETE /api/sessions/<id>`.
3. Under the prompt, a status line such as `2 for you · 3 in progress · 5 to do` (empty counts are
   left out; Claude Code 2.1.287 or later).
4. Nothing shows? Start one session with `SESSION_BOARD_DEBUG=1` (PowerShell:
   `$env:SESSION_BOARD_DEBUG=1; claude`) to print the hook errors, and try
   `curl https://board.example.com/healthz`, which answers without a token.

Sessions on claude.ai/code do not load plugins: see *Cloud sessions* below.

### Install settings (0.5.16)

Some features need a setting in your installation (a compose override, `.env`, a service file) and stay
inert without it. `server/settings.json` lists them: the name, the release that introduced it (`since`),
a `level` (`required`, `expected`, or `optional`) and what happens when it is missing (`effect`).

- At startup the server logs one warning per `required` or `expected` setting that is not set.
- `GET /api/version` answers `{ "version": "…", "settings": { "missing": [{ "name", "since", "level", "effect" }] } }`
  (`missing` is empty when all is set).
- A tool that moves an installation to a new version can read `server/settings.json` at the target commit
  and check the entries newer than the running version before it moves.

Adding a feature that reads a new environment variable means adding a line to the manifest: the test fails otherwise.

### Projects (0.5.17)

A project is a long-running piece of work, not a task: by default, any open ticket with the label `front`.
Projects leave the task columns of the board (they stay open) and get their own page, **Projects** (key `p`):
one card per project with its latest state, the tickets and jobs attached to it, and the gestures it waits on
from you.

- *Latest state*: the last comment that opens with `État au`, `State as of` or `Status:`, else the last comment.
- *Attached*: its sub-tickets, and the tickets carrying `front-id:<name>` when the project carries the same label.
- *Jobs*: attached tickets created by a sub-actor of an actor listed in `BOARD_JOB_ACTORS` (`agent/job-12`), or of kind `job`.
- *Waits on you*: the project itself or an attached ticket in your lane. A project that waits on you (a wait,
  a review, a failure, a decision or a question) also keeps its place in your lane: a gesture never hides on another page.
- The board's filters and search narrow the projects too.

On upgrade, open tickets that already carry the label leave To do and In progress at once (nothing is closed).

`BOARD_PROJECT_LABEL` picks another label (`project`, …); `none` turns projects off and keeps every ticket
in the columns, as before 0.5.17. `GET /api/tickets/board` carries the list (`projects`, `project_label`).

### Storage and upgrades

Tickets live in one place at a time: the server when a URL and token are set, else
`~/.claude/session-board/board.db` on this machine. When that changes:

- **Local → server** (you set up a server, or 0.2.0 kept Claude's tickets local because its MCP
  server did not receive the plugin settings): at the next session start, the hook sends the local
  `board.db` to the server once (`POST /api/import`): tickets with their status, dates, labels, links,
  sub-tickets, comments and history, plus the sessions the server does not know. Keys are renumbered
  on the server (`SB-3` may become `SB-57`; the ticket history says which key it had). Each ticket is
  recorded with its origin, so a second import never creates a duplicate, and the session tickets the
  server already follows through the hooks are not copied twice. When everything is in, `board.db` is
  renamed to `board.db.uploaded-<date>` (never deleted) and the session shows one line:
  `session-board: 4 tickets from this machine's local board moved to the board on board.example.com`.
- **If it cannot finish** (server down, out of time, server older than 0.2.3): nothing is renamed,
  the start shows how many tickets are still local, once, and it retries at every start. To retry
  now: `/alvearium:board sync`.
- **Server → local, or one server → another**: nothing is moved. The next start says where the
  tickets stayed.

The import needs the server to be 0.2.3 or later: update it (`git pull && docker compose up -d
--build`) before or with the plugin.

### API

Every `/api/*` route needs `Authorization: Bearer <token>`: the main token, an agent token (see
*Agent tokens*) or a personal token (see *Members, roles and invitations*); the page uses its session cookie. A client may say who it is with `x-session-board-actor: <id>` (and
`x-session-board-actor-name`); the plugin's MCP server does. With an agent token the header can only
name the agent or a sub-actor under it. `GET /` serves the web page (open it once
as `/#token=<token>`, the browser remembers it); `GET /healthz` answers without a token.

| Route | |
| :- | :- |
| `GET /api/tickets` | list, newest first, paginated (`limit` ≤ 500, `offset`) |
| `GET /api/tickets/board` | the same filters, grouped in board columns (200 cards per column, 30 in Done; `limit` caps each column, the counts stay exact) |
| `GET /api/tickets/next` | open, unblocked work by priority → manual rank → age (same filters), plus the `blocked` count |
| `POST /api/tickets/SB-12/move` | `{ before }` or `{ after }`: manual order |
| `GET /api/stream` | Server-Sent Events: one `change` per change, a heartbeat every 15 s |
| `GET /api/actors` | actors with their type, name, parent, open-ticket count and `avatar` (an etag, or null) |
| `PATCH /api/actors/<id>` | `{ name }`: display name (`null` resets it) |
| `GET`, `PUT`, `DELETE /api/actors/<id>/avatar` | the picture: `PUT` the raw PNG, JPEG or WebP bytes (≤ 256 KiB, ≤ 1024 px) |
| `POST /api/tickets` | create `{ title, body, status, kind, subtype, assignee, priority, labels, parent, blocked_by, links, session_id, repo, branch }` |
| `GET /api/tickets/SB-12` | one ticket with its history and sub-tickets |
| `POST` or `PATCH /api/tickets/SB-12` | update any field (`labels` replaces the whole list; `labels_add` / `labels_remove` keep the others), `blocked_by_add` / `blocked_by_remove`, optional `comment` (and `to`) in the same call |
| `POST /api/tickets/SB-12/comments` | `{ text, to? }` |
| `POST`, `DELETE /api/tickets/SB-12/hold` | put on hold `{ condition, then?, note? }`, or lift the hold by hand (see *Waiting for the world*) |
| `POST /api/tickets/SB-12/hold/fire` | `{ proof }`: the external state an `external` hold waits for is seen; its next step runs now |
| `POST /api/holds/pr` | `{ pr: "owner/repo#12", state: merged \| closed }`: a pull request moved (webhook relay, CI) |
| `GET /api/actions`, `POST /api/tickets/SB-12/actions/<id>` | ticket actions declared by the installation (see *Ticket actions*) |
| `GET`, `PUT /api/roi` | scores an installation posts on the "Waiting on you" lane (see *Scores on the "Waiting on you" lane*) |
| `GET /api/changelog` | `{ version, releases: [{ version, date, items }] }`, newest first: the page's *What's new* (see *Finding your way around*) |
| `GET /api/facets` | repos, sessions, branches, machines, kinds, labels and actors with counts, and the open feedback count |
| `GET /api/sessions` | sessions, most recent first (`?repo=`) |
| `DELETE /api/sessions/<id>` | remove a session and its tickets |
| `POST /api/import` | `{ board, machine, sessions, tickets }`: a local `board.db`, idempotent (used by the plugin) |
| `POST /api/event`, `GET /api/board`, `POST /api/dismiss` | v0.1 routes, still served (hooks and old clients) |

Filters, on the list and the board: `session`, `repo` (`owner/name`, or just `name`), `branch`,
`machine`, `origin` (`terminal`/`cloud`), `status` (also `open`, `closed`), `assignee`, `kind`,
`label`, `source` (`hook`/`claude`/`user`), `priority` (`P0`…`P3`, `none`), `actor` (holds or opened it),
`created_by`, `subtype`, `blocked=1|0`, `parent`, `q` (full text over title, body,
labels and comments; a key like `SB-12` finds that ticket), `created_after`, `created_before`,
`updated_after`, `updated_before` (ISO or epoch ms), `archived=1|only`, `sort=updated|created|priority|key|next`.
Comma-separate several values: `?repo=acme/api&status=todo,in_progress&label=deploy`.

### The web page

**Install on a phone (0.9.34)**: HTTPS is required; menu ⋮ > *Install app* (Chrome on Android), *Add to Home Screen* on iOS. Behind Tailscale, `tailscale serve` gives you the HTTPS. The manifest, the service worker and the icons (`/manifest.webmanifest`, `/sw.js`, `/icon*.png`, `/apple-touch-icon.png`) answer without a token and hold nothing private; the service worker caches nothing. A reverse proxy with an allow-list must let those paths through too.

Search box (words, or a query: see [Searching with a query](#searching-with-a-query-0100)), filter chips (click a repo, a session or a label on any card to filter on it), Board,
Next and List views (the list is grouped by session) and the Feedback inbox, live updates, drag and
drop in *To do* and *Next*, a side panel with the ticket's fields, description, sub-tickets,
dependencies (*Blocked by* / *Blocks*, add one by key), links and the history (*who → whom*), and a
comment box. Every filter lives in the URL: share it, bookmark
it, use the back button. Light and dark follow your system (`?theme=light|dark` forces one).
**One-click done**: the round ✓ on any open card or row (on hover with a mouse, always on a phone),
the *Done* button of the panel, or `d` on the focused card or open ticket closes it, with *Undo*
for 6 seconds ([desktop](docs/screenshots/done-desktop-light.png), [phone](docs/screenshots/done-mobile-dark.png)).

**Keyboard**: `Ctrl+Enter` (`⌘+Enter` on a Mac) sends the comment you are typing, saves the ticket's
title or description, or creates a new ticket; `Enter` alone stays a new line. Outside a text field:
`/` search, `n` new ticket, `j` / `k` next / previous ticket, `Enter` or `o` open it, `d` done,
`c` comment on the open ticket, `b` / `l` Board / List, `Esc` close, `?` (or the **?** button in the
header) the list of all of them, with the buttons and gestures
([help](docs/screenshots/keys-help-desktop-light.png), [comment hint](docs/screenshots/keys-comment-desktop-light.png)).
Single keys never fire with Ctrl, ⌘ or Alt held, so the browser's and a screen reader's own keys
stay theirs.

### Cloud sessions (claude.ai/code)

Cloud sessions never install plugins. They do load what a repository commits: the hooks of
`.claude/settings.json`, the MCP servers of `.mcp.json`, `.claude/skills/` and `.claude/commands/`
(*What carries over from your setup* in the
[cloud environments docs](https://code.claude.com/docs/en/cloud-environments)); your user
`~/.claude/settings.json` and `.claude/settings.local.json` are "not read". So session-board puts a
copy of itself into the repository's working tree, two ways:

- **Per environment** (recommended, since 0.3.2): one setup script on the cloud environment, every
  repository of every session gets the copy at clone time, nothing is committed, and since 0.3.3 it
  follows the latest version by itself.
- **Per repository**: `/alvearium:install-cloud`, committed. For an environment you do not
  control, or a repository whose sessions should report wherever they run.

Either way, in the session it works like the plugin:

| In a cloud session | |
| :- | :- |
| Session tickets from the hooks (waiting on you, in progress, review, failed), task mirror, subagents | Yes |
| Claude's ticket tools (`ticket_create`, `ticket_next`, `board_feedback`, …) and the `tickets` skill | Yes, since 0.3.1 |
| `/board` and `/ticket` | Yes, since 0.3.1 (printed through Claude) |
| The terminal mod (instant `/board`, status line under the prompt) | No: there is no terminal |
| A session with several repositories (or a project thread) | No: the docs say it loads neither hooks nor `.mcp.json` from any of them |

#### Per environment: the setup script (no commit)

In claude.ai/code → your environment → edit (or *Add cloud environment*):

- **Setup script**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Iskandeur/alvearium/main/scripts/cloud-setup.sh | bash
  ```
  This follows the latest version: nothing to edit at the next release. To pin one instead, name
  the tag twice (`…/session-board/v0.3.3/scripts/cloud-setup.sh | bash -s -- v0.3.3`). An
  environment set up with `v0.3.2` stays on 0.3.2: replace its line with the one above, once.
- **Environment variables**: `SESSION_BOARD_URL=https://board.example.com` and
  `SESSION_BOARD_TOKEN=proxy`.
- **API credentials** (Pro and Max): a Bearer credential, host `board.example.com`, value your
  board token. Without API credentials (Team, Enterprise): see step 2 below.

What the script does ([`scripts/cloud-setup.sh`](scripts/cloud-setup.sh), as root, before Claude
Code starts): it fetches session-board at that ref into `/opt/session-board` (git clone, or the raw
files if the GitHub proxy refuses a repository not attached to the session) and sets git's
`init.templateDir`, so every repository cloned in the VM gets a `post-checkout` hook. Git runs that
hook right after the clone, before Claude Code launches, and it writes the cloud copy (the same files
as below) **hidden from git**: new files go to `.git/info/exclude`, and a tracked
`.claude/settings.json` or `.mcp.json` it merges into gets `git update-index --skip-worktree`.
`git status` stays clean and `git add -A` picks none of it up. Repositories already cloned when the
script runs get the copy at once. The environment cache keeps `/opt/session-board` and the git
config, so sessions that skip the setup script (cached environment) still get it at clone time.

**Staying current** (0.3.3): before writing the copy, the hook runs `scripts/cloud-refresh.sh`. At
most once every 10 minutes it reads the version published on the setup script's ref (`lib/core.mjs`
on raw.githubusercontent.com, 5-second timeout); when it differs from `/opt/session-board`, it
fetches the new files into a fresh directory and swaps it in, then the copy is written as usual. Any
failure (offline, timeout, a missing file) keeps the copy it had. Since the refresh script refreshes
itself, later changes to it need no new setup script either. The scripts never fail a session: if
nothing can be fetched, the session starts without the board. A refresh script fetches the file list
of its own version, so a file added later would be missing after the first update: the code a copy
needs stays in files that every published list has (0.3.5 corrects 0.3.4 there, whose new
`lib/net.mjs` an older list did not fetch), and since 0.3.5 a missing file also triggers a fetch.

Limits: a repository that commits its own copy keeps it (the environment does not touch it). While
the copy is applied, an edit of your own to a tracked `.claude/settings.json` or `.mcp.json` is
hidden from git too, and a checkout of a branch where that file differs stops with "would be
overwritten": run `node /opt/session-board/scripts/cloud-apply.mjs --uninstall` first. A repository
whose own `core.hooksPath` is set before the clone (rare) skips the hook. Not tested on a real cloud
session yet at release: the docs do not say whether the platform clones with `git clone` in the VM;
if no ticket shows up, the per-repository copy below always works.

#### Per repository: install-cloud (committed)

Three steps per repository:

1. **Copy.** In a local session inside the repo (the plugin installed), run
   `/alvearium:install-cloud`, then commit and push `.claude/` and `.mcp.json`. It writes:
   - `.claude/session-board/`: the hook script, the MCP server, the `/board` and `/ticket` scripts,
     their `lib/`, and `VERSION`;
   - `.claude/settings.json`: the hooks, in `--cloud-only` mode;
   - `.mcp.json`: a `session-board` server, merged next to your other servers (never over one with
     the same name), in `--cloud-only` mode;
   - `.claude/skills/session-board-tickets/` and `.claude/commands/board.md`, `ticket.md` (an
     existing command of yours with that name is left alone).

   Everything copied is silent outside a cloud session (`CLAUDE_CODE_REMOTE` is not `true`): no
   report, and the MCP server lists no tool. On the machine where you ran it, the untracked
   `.claude/settings.local.json` also rejects the project server and hides the copied skill and
   commands (`disabledMcpjsonServers`, `skillOverrides`), so Claude Code does not ask you to approve
   it and the plugin keeps doing the work (`--no-local` skips that). On another machine of yours,
   Claude Code asks once whether to use the project's `session-board` MCP server: answer no (or yes,
   it offers no tool there). In the cloud, project MCP servers load without a prompt.
2. **Environment.** In the cloud environment the repo uses (claude.ai/code → environment → edit):
   - **Environment variables**: `SESSION_BOARD_URL=https://board.example.com` and
     `SESSION_BOARD_TOKEN=proxy`.
   - **API credentials** (Pro and Max plans): add a Bearer credential for your board's host with the
     token as value. Anthropic's proxy adds it to each request (hooks and MCP tools alike), so the
     token never sits in the session, and that host becomes reachable even under the default
     *Trusted* network level.
   - Without API credentials (Team, Enterprise): set the network level to **Custom**, add your board's
     host to **Allowed domains** (tick *Also include default list…* to keep package registries), and
     put the real token in `SESSION_BOARD_TOKEN`. Anyone who can use the environment can read it.
3. **Check.** Start a new cloud session on the repo and ask Claude to "create a test ticket on the
   board". It should appear on the board with the cloud badge and a link to the session; close it
   afterwards. If Claude answers that session-board is not configured, step 2 is missing (the server
   has no local fallback in the cloud: a board inside the VM would vanish with it). If no ticket
   appears, see [the doctor](#the-agent-proxy-and-the-doctor-034) below.

Tickets made by Claude in the cloud attach to the session the hooks reported: the hooks record the
session of the directory, the MCP server reads it (Claude Code's `CLAUDE_CODE_SESSION_ID` is the
fallback). **Updates**: run `/alvearium:install-cloud`
again after updating the plugin, and commit. At the start of a cloud session, a copy older than
the server says so once. `/alvearium:install-cloud --uninstall` removes the copy.

#### The agent proxy, and the doctor (0.3.4)

Every request out of a cloud session goes through Anthropic's proxy, named in the session's
`HTTPS_PROXY`; that proxy is also what attaches an API credential (*Add API credentials* in the
[cloud environments docs](https://code.claude.com/docs/en/cloud-environments)). `curl` follows
`HTTPS_PROXY`. Node's built-in `fetch` does not, unless the process was started with
`NODE_USE_ENV_PROXY=1`, which only recent Node versions understand. Up to 0.3.3 the hooks and the
MCP server used that `fetch`: their requests went straight to the board's host without the
credential. A board behind a login gateway (Cloudflare Access, an SSO proxy…) redirected them to its
login page, `fetch` followed the redirect and got a 200 page, and session-board took it for success:
hooks "sent", `ticket_create` answered `Created undefined [undefined] undefined`, and nothing reached
the board while `curl $SESSION_BOARD_URL/api/board` worked.

Since 0.3.4, every request of the plugin and of the cloud copy (hooks, MCP tools, `/board`,
`/ticket`, the import) goes through one client (`boardFetch` in [`lib/runtime.mjs`](lib/runtime.mjs)), with no dependency:

- with `HTTPS_PROXY` / `https_proxy` set (and the host not in `NO_PROXY`), it opens a `CONNECT`
  tunnel through the proxy, with the proxy's user and password if the URL has them, and trusts the
  system certificate store as well as Node's own (the proxy decrypts the request to add the
  credential, with its own certificate authority, which `curl` already trusts);
- it never follows a redirect: the board API does not redirect, so a 3xx comes from a gateway;
- a reply that is not the board's JSON is an error that says why (redirect to a login page, 401,
  HTML page, proxy refusal), in the tool's answer and, for hooks, with `SESSION_BOARD_DEBUG=1`.

When nothing shows up, run the doctor and read its last lines:

```bash
node .claude/session-board/scripts/doctor.mjs                       # in a cloud session (the copy)
node .claude/session-board/scripts/doctor.mjs --ticket "test cloud" # also creates a ticket, as Claude would
```

or `/board doctor` in the cloud, `/alvearium:board doctor` on a terminal. It prints whether the
session is a cloud one, the URL, what kind of token (never its value), the proxy variables (without
their password), the route requests take, then a `GET /api/version` and an authenticated read with
the plugin's own client, the last failure the hooks recorded, and what to fix. The exit code is 0 when
the board answers as the board.

## Use with OpenAI Codex CLI

Alvearium works with [OpenAI Codex CLI](https://github.com/openai/codex) (0.7.0, checked with Codex
CLI 0.156): the ticket tools, through the same MCP server, and the session ticket, through the
same hook script, run by Codex's own hooks. Codex sessions land on the same board as your Claude
Code sessions, under the `codex` agent, with their repository and branch.

### Setup in 3 steps

1. **Clone and run the setup script** (Node.js 22.13 or later on the `PATH`):
   ```bash
   git clone https://github.com/Iskandeur/alvearium ~/alvearium
   node ~/alvearium/scripts/codex-setup.mjs
   ```
   It writes three things into `$CODEX_HOME` (default `~/.codex`) and leaves everything else in
   those files as it was: an `[mcp_servers.alvearium]` block in `config.toml` (between
   `# >>> alvearium` markers), the hooks in `hooks.json`, and the `alvearium-tickets` skill (when to
   use the tools) in `skills/`. `--print` shows what it would write, `--uninstall` takes it all
   back, a rerun (after `git pull`) updates it.
2. **Choose the board.** Nothing to do for **local mode**: Codex and Claude Code on this machine
   share `~/.claude/session-board/board.db`. For a server, export `SESSION_BOARD_URL` and
   `SESSION_BOARD_TOKEN` in the shell that starts `codex` (the block forwards them to the MCP server
   with `env_vars`; the hooks inherit them), or run the script once with
   `--url https://board.example.com`, which writes them to `~/.claude/session-board/config.json`
   (mode 600). The script reads the token from `SESSION_BOARD_TOKEN`, or from standard input with
   `--token -` (it asks, without echo, when stdin is a terminal):
   ```bash
   SESSION_BOARD_TOKEN=… node ~/alvearium/scripts/codex-setup.mjs --url https://board.example.com
   printf '%s' "$TOKEN" | node ~/alvearium/scripts/codex-setup.mjs --url https://board.example.com --token -
   ```
   `--token <token>` with the token on the command line is refused (nothing is written): it would
   be kept in your shell history and show in the process list.
3. **Trust the hooks.** Codex skips a new or changed hook until you trust it. Start `codex`: it
   says *Hooks need review*; review them and trust them (or later, type `/hooks`, then `t`). The
   ticket tools work without this step; the session ticket does not.

The block it writes in `config.toml`:

```toml
[mcp_servers.alvearium]
command = "node"
args = ["/home/you/alvearium/mcp/server.mjs", "--codex"]
env_vars = ["SESSION_BOARD_URL", "SESSION_BOARD_TOKEN", "SESSION_BOARD_DIR", "SESSION_BOARD_ACTOR", "SESSION_BOARD_ACTOR_NAME", "SESSION_BOARD_FEEDBACK_ASSIGNEE"]
default_tools_approval_mode = "prompt"

[mcp_servers.alvearium.tools.ticket_get]
approval_mode = "approve"
# … the same for ticket_list and ticket_next
```

The tools that only read (`ticket_get`, `ticket_list`, `ticket_next`, `ticket_attachment`) run without asking. The ones
that write to the board (`ticket_create`, `ticket_update`, `ticket_comment`, `ticket_message`, `ticket_hold`,
`board_feedback`) ask first, so text from a repository you do not trust cannot make Codex file
tickets on its own. In an interactive session you answer each prompt. `codex exec` has nobody to ask
and refuses those calls (*MCP tool call requires approval, but approval policy is never*). For
unattended runs, rerun the setup with `--auto-approve-writes`: it writes
`default_tools_approval_mode = "approve"` instead, and Codex then calls every ticket tool without
asking. Run the script again without the flag to go back to asking.

To check it: `codex exec "list this session's tickets on the Alvearium board"` (to create one from
`codex exec`, set up with `--auto-approve-writes` first). The run shows `mcp: alvearium/ticket_list (completed)`
and lists the session ticket of that run, which the board shows too.

### What works

| | Under Codex |
| :- | :- |
| Ticket tools | All ten: `ticket_create`, `ticket_update`, `ticket_next`, `ticket_list`, `ticket_comment`, `ticket_message`, `ticket_get`, `ticket_attachment`, `ticket_hold`, `board_feedback`. `assignee: "me"` is `codex`. Tickets attach to the current Codex session and repo |
| Session ticket | `SessionStart`, `UserPromptSubmit`: **in progress**, titled with the first prompt (bracketed header lines of two words or more that a harness puts on top, like `[Usage limits] …`, are skipped; a title stored that way by an older version is not shown, and the board names the session by its id). `Stop`: **review**, with the end of the last reply and its PR link, or **waiting on you** when the reply ends on a question. `SessionEnd`: **done** (a `codex exec` run ends there) |
| Approval prompts | `PermissionRequest`: a **waiting on you** ticket while Codex asks you to approve a command |
| Subagents | `SubagentStart`, `SubagentStop`: a line in the session ticket's history |
| Who did what | Hooks and tools act as the `codex` agent, shown as *Codex*. `SESSION_BOARD_ACTOR` and `SESSION_BOARD_ACTOR_NAME` still override it |
| Instructions | The MCP server's instructions, the `alvearium-tickets` skill, and [`AGENTS.md`](AGENTS.md) for this repository |

### What does not work, or works differently

- **No task-list mirror.** Codex has no `TaskCreated` / `TaskCompleted` hook, and its plan is not
  reported to hooks: Codex's plan steps do not become tickets.
- **No notification events.** Codex has no `Notification`, `Elicitation` or `StopFailure` hook:
  an idle session waiting for you shows as *review* (or *waiting on you* when the last reply ended on
  a question), and a turn that fails is not marked *failed*.
- **Hooks need your trust**, once, and again after an update that changes the hook commands (Codex
  pins trust to a hash of each hook). Until then Codex skips them silently. In CI or other
  unattended `codex exec` runs, the hooks run only if they were trusted in that `CODEX_HOME`, or if
  your administrator ships them as managed hooks.
- **No status line, no `/board`, no `/ticket` inside Codex** (Codex has no plugin mod or custom
  slash command for them). Use the web page, or the same scripts in a shell:
  `node ~/alvearium/scripts/board.mjs` and `node ~/alvearium/scripts/ticket.mjs list`.
- **Codex cloud tasks are not covered**; only Codex CLI on your machine. The cloud copy
  (*Cloud sessions* above) is for claude.ai/code.
- The data folder keeps its name, `~/.claude/session-board/`, on a machine that only has Codex.

## Any other agent: the tools over HTTP (0.9.40)

The board server answers MCP over HTTP on `POST /api/mcp`: the same ten tools, with one address and one token,
and no program to start in each session. Every call goes through the server's own API with the caller's token, so
a token can do exactly what it could already do. `BOARD_MCP_HTTP=0` closes the entry.

Who can reach it: whoever reaches the server's port and holds a token. A proxy in front of the board should keep it
closed (`server/routes.json` says `proxy: false`). Give each tool [its own agent token](#agent-tokens-040): what it
writes is then signed with its name.

**OpenCode** (`~/.config/opencode/opencode.json`):

```json
{
  "mcp": {
    "alvearium": {
      "type": "remote",
      "url": "http://127.0.0.1:8793/api/mcp",
      "oauth": false,
      "headers": { "Authorization": "Bearer {env:ALVEARIUM_TOKEN}", "X-Session-Board-Actor": "opencode" }
    }
  }
}
```

**Antigravity** (`~/.gemini/config/mcp_config.json`; written from its documentation, not tried yet):

```json
{
  "mcpServers": {
    "alvearium": {
      "serverUrl": "http://127.0.0.1:8793/api/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN", "X-Session-Board-Actor": "antigravity" }
    }
  }
}
```

Optional headers: `X-Session-Board-Actor-Name`, `X-Session-Board-Repo` (`owner/name`), `X-Session-Board-Machine`,
`X-Session-Board-Thread`, `X-Session-Board-Session`.

**Claude Code**: `claude --plugin-dir <checkout>/http` loads the plugin with these tools instead of the local program,
with `SESSION_BOARD_URL` and `SESSION_BOARD_TOKEN` in the environment. The hooks are the same.

A machine that cannot reach the port keeps the local program (`node mcp/server.mjs`) with `SESSION_BOARD_URL` and
`SESSION_BOARD_TOKEN`. Without a token that program refuses to write, and says why; `SESSION_BOARD_LOCAL=1` keeps
tickets on this machine on purpose.

## In the terminal

- **`/board`**: prints the board (`--here` for this repo, `--repo <name>`, `--q <text>`). With Claude
  Code 2.1.287 or later the plugin's *mod* answers it at once, with no Claude turn, even while
  Claude is working; on older versions `/alvearium:board` prints it through Claude. In a cloud
  session with `SESSION_BOARD_TOKEN=proxy` the mod stays out of the way (its requests would not
  carry the proxy's credential): `/board` is then the plugin command, which goes through the proxy.
- **`/alvearium:ticket`** (`/ticket` in a cloud session): `new <title> [--label a,b] [--priority P1] [--parent SB-3] [--blocked-by SB-2]`,
  `next [--all]`, `done <KEY> [note]`, `status <KEY> <status>`, `priority <KEY> <P0-P3|none>`,
  `block <KEY> --by <KEY>` / `unblock`, `list [--all] [words]` (default: open tickets of this repo),
  `show <KEY>`, `comment <KEY> <text>`.
- **Status line under the prompt** (mod, 2.1.287+): `2 for you · 3 in progress · 5 to do`,
  refreshed every 20 s.
- **Your own statusline**: plugins cannot set `statusLine`, so add it yourself if you prefer it:
  copy `statusline/statusline.mjs` to `~/.claude/session-board/statusline.mjs` and set
  `"statusLine": { "type": "command", "command": "node ~/.claude/session-board/statusline.mjs" }`
  in `~/.claude/settings.json`. The script is self-contained, so the copy survives plugin updates.

## Which sessions report

- **Machine-wide** (default): `claude plugin install` uses user scope, so every session on that
  machine, in every repo, shows up.
- **One repo off**: `claude plugin disable alvearium@session-board --scope local` inside the repo.
- **One repo only**: install with `--scope project` (or `local`) instead of the default user scope.
- **One session off**: start it with `SESSION_BOARD=off claude`.
- **One session without automatic tickets** (it can still create tickets): `SESSION_BOARD_SESSION_TICKETS=0`.
- **Cloud sessions**: every session of an environment whose setup script installs session-board, or
  per repo where `/alvearium:install-cloud` was committed (sessions on one repository only).

## Privacy

Prompts, commands and messages are trimmed to short excerpts, with credentials redacted; `SESSION_BOARD_SEND_TEXT=0` sends
states only. Data goes nowhere but your machine or **your** server. See [PRIVACY.md](PRIVACY.md).

## Development

```bash
npm test                      # node --test, no dependencies
SESSION_BOARD_DEBUG=1 claude  # hooks print what they report on stderr
claude plugin validate .
```

Tests that run a hook as a process through a TLS proxy set `SESSION_BOARD_NETWORK_TIMEOUT_MS` (kept
between 500 and 10 000, default 2 000; leave it unset in real sessions) so that a loaded machine does not trip the hook's network fuse. `SessionEnd` keeps
its 1.2 s fuse whatever the setting.

Agents working on this repository (Codex, Claude Code) follow [AGENTS.md](AGENTS.md); `CLAUDE.md`
imports it.

MIT licensed.
