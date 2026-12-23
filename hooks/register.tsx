import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { DigState, Field, Headline, HeadlineRef, HeadlineView, PaneDoc, PageDoc } from '../types'
import { pageHtml } from './page'

// unscroll gives the model places to put what it produces besides the
// scrolling transcript, and the judgement of when to use them (BASE and its layers, sent as
// a section of the system prompt). Nothing here decides what goes where: the
// model does, every time, from the guide.

const PLUGIN = 'unscroll'
const tool = (name: string) => `mcp__${PLUGIN}__${name}`

// Change a shape tag when its value's fields change: it declines what an
// earlier version stored, which outlives a reload.
const panes = atom({ plugin: 'unscroll', key: 'panes' } as const, {} as Record<string, PaneDoc>, {
  shape: 'panes-1',
})
const closed = atom({ plugin: 'unscroll', key: 'closed' } as const, [] as string[], {
  shape: 'closed-1',
})
// What is being typed into a text field, kept apart from `panes` so a
// keystroke does not redraw the pane (a redraw per key made the field jump,
// 2026-12-13). Nothing that draws reads it; Enter or an action press folds it in.
const typing = atom({ plugin: 'unscroll', key: 'typing' } as const, {} as Record<string, string>, {
  shape: 'typing-1',
})
// The same text, readable while drawing without subscribing: a redraw hands a
// field what was last typed, never only what was last saved with Enter (a
// redraw from any click wiped unsaved typing, 2026-12-13).
const drafts = new Map<string, string>()
// Panes whose button press is being sent right now.
const pressing = new Set<string>()
// Presses sent and not yet the session's turn: pressed while it works, a press
// waits until it is idle. The pane is gone meanwhile, so the check would miss
// its question and the session, not knowing, would put the pane back.
type OnItsWay = { id: string; label: string; head: string; turnsPassed: number }
let onItsWay: OnItsWay[] = []
// Panes `show` could not place (a terminal under the width Claude Code wants
// for a pane nobody asked for); the band above the prompt offers them.
const waiting = atom({ plugin: 'unscroll', key: 'waiting' } as const, [] as string[], {
  shape: 'waiting-1',
})
// Pages published as artifacts, by id: where each lives and which presses
// the model has already been told about.
const pages = atom({ plugin: 'unscroll', key: 'pages' } as const, {} as Record<string, PageDoc>, {
  shape: 'pages-2',
})

// Bump the shape when the guide's layers change: the new text then rides the next message.
const guideSent = atom({ plugin: 'unscroll', key: 'guideSent' } as const, false, {
  shape: 'guide-sent-screen-3',
})
// The band offers a rebuild: unscroll met a conversation already under way
// that never used it (2026-12-13: a session resumed with the mod newly loaded
// had to be asked by hand to build its panes from the whole conversation).
const offer = atom({ plugin: 'unscroll', key: 'offer' } as const, false, {
  shape: 'offer-1',
})
// A dig: a side conversation on one headline, with a read-only agent briefed
// from the main conversation and shown in the main view (2026-12-13: "you
// can veto (b)" turned out to be one line in one file, and no pane has room
// for that). `open` is the one in progress; `ids` every dig agent of the
// session, whose replies stay out of the main conversation; `notes` what the
// main session is told with the person's next message.
const digs = atom({ plugin: 'unscroll', key: 'digs' } as const, { ids: [], notes: [] } as DigState, {
  shape: 'digs-1',
})
// Per view, the start of its last reply while that start is off screen ('' when
// it is in view): the band then offers "top of reply" (the author, 2026-12-13: a long
// reply leaves him at its bottom, and he reads from the top).
const tops = atom({ plugin: 'unscroll', key: 'tops' } as const, {} as Record<string, string>, {
  shape: 'tops-1',
})
// How the guide reached the model since this module loaded; `list` reports it.
const seen = { composed: 0, sectionIds: [] as string[], asContext: 0 }
// The last interface events on unscroll's own sites, for diagnosing a form
// (2026-12-13: text vanishing on Enter, a press needing two); `list` shows it.
const trace: string[] = []
const traceEvent = (kind: string, e: any) => {
  const value = typeof e.value === 'string' ? ` value(${e.value.length} chars)="${e.value.slice(-30)}"` : ''
  note(`${kind}${e.kind ? `/${e.kind}` : ''} ${e.requestId ?? ''}:${e.element ?? ''}${value}`)
}
// What the person's terminal last reported, read from any site unscroll draws.
const display = { columns: 0, isFullscreen: false as boolean | undefined, fromBand: false, paneColumns: 0, paneRows: 0 }
const NEW_PANE_COLUMNS = 144 // below this Claude Code holds a pane nobody asked for

const note = (line: string) => {
  trace.push(line)
  if (trace.length > 40) trace.shift()
}

// The instructions come in layers: a stronger model takes more guidance than a
// small one will hold. Every model gets BASE; stronger models in longer
// sessions get more. guideFor() picks by the session's model id.

const BASE = `# unscroll: where what you produce is shown

The person sees this conversation as a scrolling transcript: what you write there moves up and out of view. unscroll gives you places that stay on screen.

## The surfaces
- **The chat**: the default home of everything you produce.
- **A pane** (\`${tool('show')}\`): a framed region beside the chat (above the prompt in a narrow terminal) that stays until you close it. Several panes are tabs, one shown at a time. \`show\` with an open pane's id replaces its content.
- **A page** (\`${tool('page')}\`): the same input as \`show\`, published as a private web page the person opens in a browser or on their phone, for what is too big for a pane or answered away from the terminal. Give the link in one chat line. Never write page code for this. Closing a page deletes it (the person confirms).
- **The status line** (\`${tool('status')}\`) for a running state, and **a toast** (\`${tool('toast')}\`) for a passing notice.

## Promotion: a pane is earned
Nothing goes to a pane on its first appearance: write the plan, the draft, the question in the chat. Promote it the moment it is revised, questioned or referred back to, or when a question of yours goes one turn unanswered: that is the proof it must stay in view. Promote the current version only. From then on the pane is its only home: the chat gets one line per change ("Draft to Sam: second paragraph shortened"), never the text again. The same holds in the turn you open it: say in the chat that it is there and what is not in it, and do not write the pane's items out a second time.

## Questions go into one pane
Once a question has gone a turn unanswered (the promotion rule), put it in a single pane with the id \`asks\`, one headline each, never a pane per question. Add a question to it; remove it once answered; close \`asks\` when it is empty.

## What the person can see
A \`[unscroll display]\` line comes with each of the person's messages and each unscroll tool result: the terminal width, and for each pane whether it is drawn and shown, a background tab, or held. Only what is drawn and shown counts as said. When that line says the person wrote from a remote client that draws no panes (the phone app), nothing in a pane, the status line or a button reaches them: say it in the chat or publish a page. When a new pane would be held, add the item to a pane that is already drawn (usually \`asks\`) instead; if there is none, use the pane anyway and say in one chat line how to see it (press "show" above the prompt or type /unscroll).

## Closing
Close a pane as soon as it has served its purpose: answered, sent, agreed, superseded, or from a topic the conversation has left. A pane is for what the person needs in view, never for your own bookkeeping. When the person closes a pane you are told; do not put it straight back, but show it again if it is needed again later, saying why.

## Answers
A pane can carry fields (a choice, a text box) and action buttons. A press reaches you as a message from unscroll with the label and every field's value: treat it as the person's reply. **A press is the person's go for exactly what its label says**, so a button for anything outside the conversation names the action and its target in full ("Send to Sam on Slack", never "OK"); act on it without asking again.`

const VITALS = `## Session vitals
A \`[unscroll vitals]\` line comes with each of the person's messages: how full the context window is, the plan's usage limits and when they reset, the session's age and its usage priced at API rates. Most of the time it calls for nothing. When the context window is filling up to where the work will have to move to a new session, say so on the status line early, well before the last moment, and put the hand-over itself on screen when it comes. You decide when a vital deserves the person's attention, by how urgent it is, and where, by the room there is. Nothing, while it changes no decision of theirs. The status line, for what is worth knowing while they work: it takes no room. A toast, for what is about to happen. One headline in \`asks\`, when it needs their decision (compact now, hand over to a new session, wait for a limit to reset), the options in its detail. The chat itself, when they are on a client that draws no panes or it must not be missed. Say it once per change of situation, in plain words with the number, and clear the status line when it no longer holds.`

const LAYER2 = `## Headlines and explainers
Keep pane content short. A pane may carry \`headlines\`: one line each (under 40 characters), with an optional \`detail\` the person expands by pressing it, and \`anchor: "previous-reply"\` when the full point was made in your previous chat reply, so the press also scrolls the chat back to it. Use headlines for options ("A: rent the van", detail: what it costs and why), for the items of \`asks\`, and for a plan's steps; keep the full text in the chat or in the detail, not in the pane body. A headline that is a question with a few possible answers carries them as \`options\` (your recommendation first): the person picks under it, the pick shows on the headline, and one button sends all of them; several such questions make one compact form. Under an expanded headline the person can press **dig**: a side conversation on that one point with a read-only agent, briefed from this conversation, in which they ask until they understand it. So a detail names what the point rests on (the file, the commit, the switch). A headline may also carry \`file\` (a path and lines) or \`diff\` (two commits and a path; or a before text and a path; or before and after texts): the person sees it coloured under the expanded headline, and on a page too. Whenever a headline is about a clause, a function, a setting or an edit that exists in a file, attach it this way: the person should see the text itself beside your words, not a retelling of it. What they conclude in a dig comes back as a message of their own, drafted there with the dig agent, with the path of a file holding the whole dig: read that file when the message alone leaves you unsure what they mean.

## One pane per kind
Group by kind, not by item: \`asks\` (open questions), \`drafts\` (messages being written, one headline each when there are several), \`decisions\` (what was settled and is still referred to). unscroll refuses a fourth open pane after one warning, and warns when a pane holds more rows than its room (twelve in a short terminal, more in a tall one; a collapsed headline is one row whatever it holds): fold the item into an existing pane, turn it into headlines, or publish a page.

## Compact forms
One text field per pane at most; choices with short options; buttons whose labels are short except for an outward action, which names its action and target in full.`

const LAYER3 = `## Judgement in long sessions
- A close by the person means "not now" or "this should have gone already". Before showing it again, ask yourself whether it now blocks the next step or the conversation has come back to it.
- Revisit the panes when the topic changes: what belonged to the old topic is closed or folded into \`decisions\`.
- Prefer a page when the person will answer away from the terminal, or when one item needs more than about twelve rows; close it once its answers are in.
- A comment left on a page does not reach this session; ask for answers with fields and buttons. A custom visual page with nothing to answer (a chart, an explainer) is the Artifact tool's job.`

// haiku → the base; sonnet → base + headlines and grouping; opus and fable →
// all; an unknown model → the middle (2026-12-13).
const layersFor = (model: string) => {
  const m = model.toLowerCase()
  if (m.includes('haiku')) return 1
  if (m.includes('opus') || m.includes('fable')) return 3
  return 2
}
const PASS_GUIDE = `# unscroll: the screen beside the chat

The person reads this conversation as a scrolling chat: everything you write moves up and out of view, and a long reply buries what it holds. Beside the chat there is a screen of panes that stay. Keeping that screen right is part of every reply of yours, as much as the reply is. You are never asked for it: the person should not have to request a form of presentation, or ask what was on the clipboard, or ask what comes next.

**When what should be on screen changes, call \`${tool('screen')}\` once** with the full set of panes that should be up now; a turn that changes nothing on screen needs no call. Look at what is up as critically as at what you are about to say: is each pane still true, still needed, still worded the way the conversation now speaks? When the framing has shifted, rewrite; when something is done or void, drop it. Nothing on screen is also an answer, when nothing needs to stay. After each of your replies a small check reads the reply and the screen; when it finds something asked of the person, or meant for them to use, that is not on screen, or a pane the reply has outdated, your turn is held once with what it found: fix the screen then, and do not repeat your reply.

What the screen is for:
- **It persists** what the chat carries away and the person will need again: where something being worked out stands, a text in its current version, a file or a change under discussion (attach the passage or the diff itself to the headline).
- **It sets what is asked of the person apart from what is told to them.** Anything you need from them, a decision, a yes or no, a wording, a go, stands on screen in its own place with its answer one press away, and stays there until they have answered it. A question at the end of a long reply is buried: put it on screen. One question gets a pane of its own with its answers as buttons; several make one form (answers to pick on a headline, text boxes, as many as are needed, and a button whose label says what pressing does).
- **Anything they are meant to use is on screen, never only referred to.** A prompt to paste, a command to run, a message to send: a headline with the text itself and \`copy\`, so one press puts it on their clipboard. "It is on your clipboard" and "it is in the file" are not enough.
- **What comes next is on screen before they ask.** When the work reaches a point where the next move is theirs, the screen says what it is.
- **It marks what is still open to discussion**, apart from what is settled, in the conversation's own terms. Do not carry an item from an older framing that they could no longer place: reword it with its context, or drop it.

Invent the panes this conversation calls for and name them in its words; there are no fixed kinds. One or two is usual, three at most. Keep a headline short and put the substance in its detail. Keep an id while the pane is the same thing. A pane the person has started filling in stays until they send it. In a \`screen\` call, a pane that stays exactly as it is goes in as \`{"id": "...", "unchanged": true}\`: do not send its content again.

A pane is narrow, and the person can resize it: the display line gives its width and height in columns and rows. Write for that width. No tables in a pane: a table wider than the pane is redrawn as one stacked line per row, so write those lines yourself ("label: before 1,775, now 1,975"); two texts side by side (a quote and its translation) go one under the other. The display line also says how long ago each pane was written: a pane from many turns back is yours to look at again, and to rewrite or drop when its subject has passed.

When a button only makes sense with a field filled in ("Something else" with its text box, "Create the account" with the address), name that field under \`needs\`: the press is then stopped in the pane until the field is filled, and never reaches you empty.

In the chat, do not write out what you put on screen a second time: say it is there. A \`[unscroll display]\` line with each of the person's messages tells you what is on screen and whether they can see it. A press on a button reaches you as a message with its label and what they picked or wrote: that is their reply, and their go for exactly what the label says, so a button for anything outside the conversation names the action and its target in full.

When they are on a client that draws no panes (the display line says so), the chat carries all of this: set the question or the text apart at the end of your reply, alone, under one line saying what you need. For a long form, publish a page (\`${tool('page')}\`).`
const guideFor = (_model: string) => `${PASS_GUIDE}\n\n${VITALS}`

const ID = /^[A-Za-z0-9_-]{1,64}$/
// A headline's pick is kept among the pane's answers under its text.
const pickKey = (text: string) => `§${text}`

// The session's state ends with the process: after a quit and `claude
// --resume` it read as empty and the panes were gone (measured 2026-12-13).
// So the panes and pages are also kept in the plugin's store, one record per
// session id, written at every change and read back at session start. The
// record's existence also says this conversation has met unscroll.
const KEPT_SHAPE = 'kept-1'
const KEPT_DAYS = 30
type Kept = { shape: string; panes: Record<string, PaneDoc>; pages: Record<string, PageDoc>; savedAt: number }
const keptKey = async ($: any) => `session:${await $.session.id()}`
const keep = async ($: any) => {
  try {
    const record: Kept = { shape: KEPT_SHAPE, panes: await read($, panes), pages: await read($, pages), savedAt: await $.clock.now() }
    await $.store.set(await keptKey($), record)
  } catch (err) {
    note(`not kept: ${String(err).slice(0, 160)}`)
  }
}

// A pane's tab: its id and how many headlines it holds. Claude Code draws the
// tabs and cuts a long title to fit ("Waiting for your answe…" lost its
// count, 2026-12-13); the full title is the pane's first line instead.
const tabOf = (id: string, doc: { headlines?: unknown[] }) => {
  const name = id.length > 12 ? `${id.slice(0, 11)}…` : id
  const n = doc.headlines?.length ?? 0
  return n ? `${name} ${n}` : name
}

// Links in a pane's body. A terminal without hyperlinks (tmux before 3.4)
// prints each link's whole URL after its text, which took three of a pane's
// rows for two links (2026-12-13). The body keeps the link's text; each link
// is a button under it that copies the URL and shows it.
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g
const linksOf = (markdown: string) => [...markdown.matchAll(LINK)].map(m => ({ label: m[1]!, href: m[2]! }))
const withoutLinks = (markdown: string) => markdown.replace(LINK, '$1')

// A table in a pane. Claude Code's Markdown draws a table at its full width
// and wraps what does not fit, borders and all (2026-12-22: three columns
// needing 75 in a 48-column pane took 20 of the window's 32 rows, each row
// broken in two). A table that fits is left alone; one that does not becomes
// one list item per row: the first cell in bold, then each other cell under
// its column's heading.
const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'))
const isRule = (line: string) => /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line) && line.includes('-') && line.includes('|')
const drawn = (cell: string) => cell.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').length
export const fitTables = (markdown: string, columns: number): { text: string; reflowed: number } => {
  const lines = markdown.split('\n')
  const out: string[] = []
  let reflowed = 0
  let fenced = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (fenced || !line.includes('|') || i + 1 >= lines.length || !isRule(lines[i + 1]!)) { out.push(line); continue }
    const head = cells(line)
    const rows: string[][] = []
    let j = i + 2
    while (j < lines.length && lines[j]!.includes('|') && lines[j]!.trim() !== '') rows.push(cells(lines[j++]!))
    const widths = head.map((h, k) => Math.max(drawn(h), ...rows.map(r => drawn(r[k] ?? ''))))
    // As drawn: a border, then each column with a space either side and a border.
    const width = 1 + widths.reduce((n, w) => n + w + 3, 0)
    if (width <= columns) { out.push(...lines.slice(i, j)); i = j - 1; continue }
    reflowed += 1
    if (out.length && out.at(-1)!.trim() !== '') out.push('')
    for (const row of rows) {
      const rest = row.slice(1).map((c, k) => ({ c, h: head[k + 1] ?? '' })).filter(x => x.c !== '')
      const label = row[0] ? `**${row[0].replace(/\*\*/g, '')}**` : ''
      if (rest.length === 0) out.push(`- ${label}`)
      else if (head.length === 2) out.push(label ? `- ${label}` : `- ${rest[0]!.c}`, ...(label ? [`  ${rest[0]!.c}`] : []))
      else {
        const parts = rest.map(x => (x.h ? `${x.h}: ${x.c}` : x.c))
        const one = `- ${label}${label ? ': ' : ''}${parts.join(' · ')}`
        if (drawn(one) <= columns) out.push(one)
        else out.push(`- ${label}`, ...parts.map(part => `  ${part}`))
      }
    }
    if (j < lines.length && lines[j]!.trim() !== '') out.push('')
    i = j - 1
  }
  return { text: out.join('\n'), reflowed }
}
const paneWidth = () => display.paneColumns || DOCK_COLUMNS

// A pane that waits for the person's answer belongs in front of the others.
const wantsAnswer = (id: string, doc: PaneDoc) => id === 'asks' || doc.fields.length > 0 || doc.actions.length > 0
// Claude Code shows the pane opened last: open the one that waits for an
// answer after the others, `asks` last of all.
const rank = (id: string, doc: PaneDoc) => (id === 'asks' ? 2 : wantsAnswer(id, doc) ? 1 : 0)
const inOrder = (all: Record<string, PaneDoc>) => Object.entries(all).sort(([a, x], [b, y]) => rank(a, x) - rank(b, y))
// The ids panes are drawn under. Claude Code places a pane nobody asked for
// from 144 columns, and from 110 only under an id the person once opened
// themselves, until they close that pane by hand. Under the session's own ids
// every new pane was a new id, so in a 141-column terminal each one was held
// until "show" was pressed again (2026-12-22, all day). So the session's ids
// stay names in the mod's state, and what Claude Code sees is one of a few
// fixed ids, "unscroll-1" and up: a slot once opened by the person takes
// every later pane without asking.
const slotId = (slot: number) => `${PLUGIN}-${slot}`
const engineId = (id: string, doc: { slot?: number } | undefined) => (doc?.slot ? slotId(doc.slot) : id)
const docAt = (all: Record<string, PaneDoc>, engine: string) => Object.entries(all).find(([id, doc]) => engineId(id, doc) === engine)
// The slots the person opened themselves, as far as this mod saw it; kept in
// the store, since Claude Code remembers them across sessions too.
const ASKED_KEY = 'asked-slots'
let askedSlots = new Set<number>()
const setAsked = async ($: any, slots: number[], isAsked: boolean) => {
  const before = [...askedSlots].sort().join()
  for (const slot of slots) if (isAsked) askedSlots.add(slot); else askedSlots.delete(slot)
  if ([...askedSlots].sort().join() !== before) await $.store.set(ASKED_KEY, [...askedSlots].sort()).catch((err: unknown) => note(`asked slots not kept: ${err}`))
}
// A free slot the person once opened, else the lowest free one.
const freeSlot = (all: Record<string, PaneDoc>, but?: string) => {
  const used = new Set(Object.entries(all).filter(([id]) => id !== but).map(([, doc]) => doc.slot))
  const asked = [...askedSlots].sort((a, b) => a - b).find(slot => !used.has(slot))
  if (asked) return asked
  let slot = 1
  while (used.has(slot)) slot += 1
  return slot
}
const withSlots = (all: Record<string, PaneDoc>) => {
  let next = all
  for (const [id, doc] of Object.entries(all)) if (!doc.slot) next = { ...next, [id]: { ...doc, slot: freeSlot(next, id) } }
  return next
}
const ASKED_COLUMNS = 110 // Claude Code places an unasked pane from here only under an id the person once opened themselves

const SHOW_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'The pane\'s id, named by its content (letters, digits, _ and -; up to 64). An open id is replaced.' },
    title: { type: 'string', description: 'A short title saying what is inside.' },
    markdown: { type: 'string', description: 'The pane\'s body, in Markdown. The pane is narrow (the display line gives its width): no tables.' },
    fields: {
      type: 'array',
      description: 'Optional form fields, shown under the body.',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          label: { type: 'string' },
          kind: { type: 'string', enum: ['choice', 'text'] },
          options: { type: 'array', items: { type: 'string' }, description: 'For a choice: the options.' },
        },
        required: ['key', 'label', 'kind'],
      },
    },
    actions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Optional button labels. A press sends you the label and every field\'s value. An outward action names its action and target in full. With fields and no actions, one "Submit" button is drawn.',
    },
    needs: {
      type: 'object',
      description: 'Optional. For a button that makes no sense with a field left empty: its label, and the keys of the fields (or the texts of the headlines with options) that must be filled in first. A press without them is stopped in the pane and does not reach you. Panes only, not pages. Example: {"Something else": ["notes"]}.',
      additionalProperties: { type: 'array', items: { type: 'string' } },
    },
    headlines: {
      type: 'array',
      description: 'Optional one-line items (under 40 characters) the person expands by pressing: options, open questions, steps. Keep the pane body short and put the substance here or in the chat. A headline about a passage of a file or about a change carries it as `file` or `diff`.',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          detail: { type: 'string', description: 'Shown when the person expands the headline.' },
          anchor: { type: 'string', enum: ['previous-reply'], description: 'The full point is in your previous chat reply: the press also scrolls the chat back to it.' },
          copy: { type: 'string', description: 'A text the person is meant to use elsewhere (a prompt to paste, a command, a message): a button under the headline puts exactly this on their clipboard.' },
          options: { type: 'array', items: { type: 'string' }, description: 'For a question: the answers to pick from (short, the recommended one first). The person picks under the expanded headline, the pick shows on the headline, and the pane\'s button sends every pick. Use this, not a separate choice field, when each headline is a question of its own.' },
          file: {
            type: 'object',
            description: 'A file to show under the expanded headline, read when the person opens it: `path`, and optionally `lines` ("26-40").',
            properties: { path: { type: 'string' }, lines: { type: 'string' } },
            required: ['path'],
          },
          diff: {
            type: 'object',
            description: 'A change to show under the expanded headline, coloured. One of: `commits` ("a1b2c3..d4e5f6") with `path`, which unscroll reads from git itself (cheapest, exact); `before` with `path`, compared with the file as it is when the person opens it; `before` and `after` as full texts (`path` then only names it).',
            properties: { path: { type: 'string' }, commits: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' } },
          },
        },
        required: ['text'],
      },
    },
  },
  required: ['id', 'title', 'markdown'],
}

// A tool's arguments arrive on the event itself, beside the engine's own
// fields (as `e.command` does for Bash); `input` is read too, in case.
const argsOf = <T,>(e: unknown): T => ((e as { input?: T }).input ?? (e as T))

type ShowInput = {
  id: string; title: string; markdown: string; fields?: Field[]; actions?: string[]; needs?: Record<string, string[]>
  headlines?: ({ text: string; detail?: string; anchor?: 'previous-reply'; options?: string[]; copy?: string } & HeadlineRef)[]
}

// The chat's replies as drawn, in order: the first message of each reply, by
// its message id (a render's requestId). The turn boundary says which reply
// is "previous". Module memory: a reload or resume forgets it, and a headline
// then expands without scrolling.
const replyStarts: string[] = []
let turnStart = 0
// Which rows of each reply-start the viewport shows, for the trace.
const onScreen = new Map<string, unknown>()
// Per view ('main' or an agent's id): the reply starts seen, the last one,
// and what the band was last told to offer.
const startsOf = new Map<string, string[]>()
const lastStart = new Map<string, string>()
const wantTop = new Map<string, string>()
let currentView = 'main'
// Top of reply: records a reply's first row in its view and, when it is the
// last reply there, whether its top is out of view.
const trackTop = ($: any, viewKey: string, requestId: string, seen: any) => {
  if (lastStart.get(viewKey) !== requestId && !(startsOf.get(viewKey) ?? []).includes(requestId)) {
    startsOf.set(viewKey, [...(startsOf.get(viewKey) ?? []).slice(-200), requestId])
    lastStart.set(viewKey, requestId)
  }
  if (lastStart.get(viewKey) === requestId && seen !== undefined) {
    // { first, last, of }: the block's rows in view. The top is out of view
    // when none are, or when the first shown is not its first.
    const want = seen === null || seen.first > 0 ? requestId : ''
    if (wantTop.get(viewKey) !== want) {
      wantTop.set(viewKey, want)
      $.clock.after(0, () => void update($, tops, t => ({ ...t, [viewKey]: want })).catch(err => note(`tops: ${err}`)))
    }
  }
}

// Where the person's last message entered from, as Claude Code labels it
// (`composer` at the terminal, `bridge` from the phone app, which draws no
// panes). Messages that are not the person's (`plugin` presses, `peer`
// hand-backs) leave it as it was.
let lastOrigin = 'composer'

// A headline's file or diff, made into what is drawn: source lines with their
// first line's number, or unified-diff hunks. unscroll reads the file, runs
// `git diff` or the system's `diff` itself; the session passes references, or
// the texts when no file holds them. Up to INLINE_ROWS it is drawn under the
// headline; past that a button opens it in the viewer pane.
const VIEW_CAP = 40000
const INLINE_ROWS = 10
const VIEW_ID = 'unscroll-view'
const COMMITS = /^[\w.~^\/@{}-]+(\.\.\.?[\w.~^\/@{}-]+)?$/
const hunksOf = (text: string) => {
  const at = text.search(/^@@ /m)
  return at < 0 ? '' : text.slice(at)
}
const cut = (text: string) => (text.length > VIEW_CAP ? `${text.slice(0, VIEW_CAP)}\n… (cut at ${VIEW_CAP} characters)` : text)
const isLive = (ref: HeadlineRef) => Boolean(ref.file || (ref.diff && ref.diff.before !== undefined && ref.diff.after === undefined && !ref.diff.commits))
const refOf = (h: HeadlineRef): HeadlineRef | undefined => (h.file?.path ? { file: h.file } : h.diff ? { diff: h.diff } : undefined)
const refWords = (ref: HeadlineRef) =>
  ref.file ? `the file ${ref.file.path}${ref.file.lines ? `, lines ${ref.file.lines}` : ''}`
    : ref.diff?.commits ? `the change to ${ref.diff.path} between the commits ${ref.diff.commits} (git diff ${ref.diff.commits} -- ${ref.diff.path})`
    : ref.diff?.path ? `a change to the file ${ref.diff.path}, shown to the person as a before/after diff` : 'a before/after diff shown to the person'
const resolveView = async ($: any, key: string, ref: HeadlineRef): Promise<HeadlineView> => {
  const failed = (label: string, why: unknown): HeadlineView => ({ format: 'source', source: `(could not be shown: ${String(why).slice(0, 300)})`, label, count: 1 })
  const cwd: string = await $.session.cwd()
  const abs = (path: string) => (path.startsWith('/') ? path : `${cwd}/${path}`)
  if (ref.file) {
    const { path, lines } = ref.file
    try {
      const all = String(await $.fs.read(abs(path))).replace(/\n$/, '').split('\n')
      const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(lines ?? '')
      const from = m ? Math.min(all.length, Math.max(1, Number(m[1]))) : 1
      const to = m ? Math.min(all.length, Math.max(from, Number(m[2] ?? m[1]))) : all.length
      return { format: 'source', source: cut(all.slice(from - 1, to).join('\n')), startLine: from, path, label: `${path}:${from}`, count: to - from + 1 }
    } catch (err) {
      return failed(path, err)
    }
  }
  const d = ref.diff ?? {}
  const label = d.path ?? 'change'
  try {
    let out = ''
    if (d.commits) {
      if (!COMMITS.test(d.commits) || !d.path) return failed(label, 'a commits diff needs `commits` like "a1b2..c3d4" and a `path`')
      const ran = await $.process.run(['git', '--no-pager', 'diff', '--no-ext-diff', d.commits, '--', d.path], { timeoutMs: 15000 })
      if (ran.exitCode !== 0) return failed(label, ran.stderr || `git diff exited ${ran.exitCode}`)
      out = ran.stdout
    } else if (d.before !== undefined) {
      const root = `${$.plugin.root}/.tmp`
      const a = `${root}/${key}-before.txt`
      await $.fs.write(a, d.before.endsWith('\n') ? d.before : `${d.before}\n`)
      let b = d.path ? abs(d.path) : ''
      if (d.after !== undefined) {
        b = `${root}/${key}-after.txt`
        await $.fs.write(b, d.after.endsWith('\n') ? d.after : `${d.after}\n`)
      }
      if (!b) return failed(label, 'a `before` needs an `after`, or a `path` to compare with')
      const ran = await $.process.run(['diff', '-u', a, b], { timeoutMs: 15000 })
      if (ran.exitCode > 1) return failed(label, ran.stderr || `diff exited ${ran.exitCode}`)
      out = ran.stdout
    } else {
      return failed(label, 'a diff needs `commits` and `path`, or `before`')
    }
    const hunks = hunksOf(out)
    if (!hunks) return { format: 'source', source: '(no difference)', label, count: 1 }
    const first = Number(/^@@ -\d+(?:,\d+)? \+(\d+)/.exec(hunks)?.[1] ?? 1)
    // Two texts are no file: the name is shown as given, without a line.
    const isFile = d.after === undefined
    return { format: 'diff', source: cut(hunks.replace(/\n$/, '')), path: d.path, label: d.path ? (isFile ? `${d.path}:${first}` : d.path) : label, count: hunks.replace(/\n$/, '').split('\n').length }
  } catch (err) {
    return failed(label, err)
  }
}
// What the viewer pane shows: one file or diff, with the whole pane to itself.
const viewer = atom({ plugin: 'unscroll', key: 'viewer' } as const, null as (HeadlineView & { title: string }) | null, {
  shape: 'viewer-1',
})

// The pane budget: a fourth pane is warned once, then refused; a body past
// about twelve rows is warned.
const PANE_BUDGET = 3
// Until a pane has been drawn its room is unknown: twelve rows is the floor a
// short terminal leaves. Once drawn, the budget is the room the pane really
// has (2026-12-14: a 31-row form in a 36-row dock was warned at 12, and the
// session threw the form away for bare headlines).
const ROW_FLOOR = 12
const rowBudget = () => Math.max(ROW_FLOOR, display.paneRows)
const DOCK_COLUMNS = 48
let budgetWarnings = 0
// A text to copy is on view without opening its headline (2026-12-23: a
// staging address under a closed one was "not on the pane"): all of it when
// short, else its beginning, the rest at a press on the headline.
const COPY_ROWS = 3
export const copyPreview = (text: string, columns: number) => {
  const lines = text.split('\n')
  const out: string[] = []
  let rows = 0
  for (const line of lines) {
    const need = Math.max(1, Math.ceil(line.length / columns))
    if (rows + need > COPY_ROWS) {
      if (rows < COPY_ROWS) out.push(`${line.slice(0, (COPY_ROWS - rows) * columns - 1)}…`)
      else out[out.length - 1] = `${out.at(-1)!.slice(0, Math.max(0, columns * Math.ceil(Math.max(1, out.at(-1)!.length) / columns) - 1))}…`
      return out.join('\n')
    }
    out.push(line)
    rows += need
  }
  return out.join('\n')
}
const copyRows = (text: string | undefined) => (text ? copyPreview(text, paneWidth() - 2).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / (paneWidth() - 2))), 1) : 0)
const rowsOf = (input: ShowInput) =>
  1 + (linksOf(input.markdown).length ? 1 : 0) +
  fitTables(withoutLinks(input.markdown), paneWidth()).text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / (DOCK_COLUMNS - 2))), 0) +
  (input.fields ?? []).reduce((n, f) => n + 1 + (f.kind === 'text' ? 4 : (f.options ?? []).length), 0) +
  (input.headlines ?? []).reduce((n, h) => n + 1 + copyRows(h.copy), 0) +
  ((input.actions ?? []).length ? 1 : 0)

// What the model last set on the status line, which a pane summary never overwrites.
let modelStatus: string | undefined

// What is actually on the person's screen, for the model: only a pane that is
// drawn and is the shown tab counts as communicated.
const terminalColumns = (engine: readonly any[]) => {
  const docked = display.isFullscreen !== false && engine.some((p: any) => p.isPlaced)
  return { docked, columns: docked && display.paneColumns ? display.columns + display.paneColumns + 1 : display.columns }
}

// Claude Code shows the pane opened last and does not bring an updated one
// forward; closing and opening it again does (tried 2026-12-13). Not while
// the person has the keyboard in a pane, and not where the reopened pane
// would be held instead of drawn.
const raise = async ($: any, id: string) => {
  const doc = (await read($, panes))[id]
  const engine: any[] = await $.ui.panes()
  const mine = engine.find(p => p.id === engineId(id, doc))
  if (!doc || !mine?.isPlaced || mine.isShown || engine.some(p => p.isFocused)) return
  if (terminalColumns(engine).columns < ASKED_COLUMNS) return
  await $.ui.close({ id: engineId(id, doc) })
  const opened = await $.ui.open({ id: engineId(id, doc), title: tabOf(id, doc), columns: DOCK_COLUMNS })
  if (!opened.isPlaced) await update($, waiting, list => [...list.filter(w => w !== id), id])
  note(`raised ${id}: ${opened.isPlaced ? 'in front' : 'held'}`)
}

const isUnseen = (surfaces: readonly string[]) => lastOrigin === 'bridge' && surfaces.every(name => name === 'terminal')

// How long ago a pane was written, in the person's prompts and in time: a
// pane stays until it is closed, and nothing else says it has grown old
// (2026-12-22: a closing pane stood for five hours of other work, its two
// appointments past, its budget superseded).
const ageOf = (doc: PaneDoc, turns: number, now: number) => {
  if (doc.writtenAt === undefined) return ''
  const n = Math.max(0, turns - (doc.writtenTurn ?? turns))
  return `, written ${n === 0 ? 'this turn' : n === 1 ? '1 turn ago' : `${n} turns ago`} (${span(now - doc.writtenAt)} ago)`
}
const displayState = async ($: any) => {
  const held = await read($, panes)
  const turns: number = await $.session.turns().catch(() => 0)
  const now: number = await $.clock.now()
  const engine = new Map<string, any>((await $.ui.panes()).map((p: any) => [p.id, p]))
  const rows = Object.entries(held).map(([id, doc]) => {
    const p = engine.get(engineId(id, doc))
    const where = !p?.isPlaced ? 'HELD, not drawn: the person cannot see it' : p.isShown ? 'drawn and shown' : 'drawn, but a background tab'
    return `${id} (${doc.title}${doc.headlines?.length ? `: ${doc.headlines.map(h => h.text).join(' | ').slice(0, 300)}` : ''}): ${where}${ageOf(doc, turns, now)}`
  })
  const room = display.paneColumns ? ` The pane is ${display.paneColumns} columns wide${display.paneRows ? ` and ${display.paneRows} rows high` : ''}.` : ` A pane is about ${DOCK_COLUMNS} columns wide.`
  // Beside a docked pane, every site's viewport is only the chat column (108
  // of 157, 2026-12-13): the terminal is that column plus the dock and its edge.
  const { docked, columns } = terminalColumns([...engine.values()])
  const width = columns ? `${docked ? 'about ' : ''}${columns} columns${display.isFullscreen === false ? ', not fullscreen' : ''}` : 'width not yet reported'
  const next = columns >= NEW_PANE_COLUMNS || (columns >= ASKED_COLUMNS && askedSlots.has(freeSlot(held))) ? 'would be drawn' : 'would be HELD until the person presses "show" above the prompt, types /unscroll or widens the terminal'
  // Which surfaces draw this session now. On the phone app (2026-12-13) no
  // pane, band or status was drawn while this line said "drawn and shown":
  // it speaks for the terminal, so the model is told who else is looking.
  const surfaces: string[] = await $.session.surfaces().then((list: readonly string[]) => [...list]).catch(() => [])
  // A message from a remote-control client is labelled `bridge`, one typed at
  // the terminal `composer` (both measured 2026-12-13, the bridge one from the
  // phone app). A remote client that is no attached surface draws nothing.
  const unseen = isUnseen(surfaces)
  const where = unseen ? ' THE PERSON WROTE THEIR LAST MESSAGE FROM A REMOTE CLIENT (the phone app or the like) THAT DRAWS NO PANES, NO STATUS LINE AND NO BUTTONS: whatever the pane list below says, they see only the chat. Put what they need in the chat itself, or publish a page; a pane already open is for when they are back at the terminal.' : ''
  return `[unscroll display] Surfaces attached: ${surfaces.length ? surfaces.join(', ') : 'none'}.${where} Terminal: ${width}.${room} A new pane ${next}. Panes: ${rows.length ? rows.join('; ') : 'none'}.`
}

// The session's vitals, as Claude Code's own status line has them: how full
// the context window is, the plan's limit windows, the session's age and
// cost. unscroll reports them with each of the person's messages and decides
// nothing: when one deserves attention, and on which surface, is the
// model's call, from the guide (the author, 2026-12-14: by urgency and by the room
// there is, nothing hard-wired).
const span = (ms: number) => {
  const minutes = Math.max(0, Math.round(ms / 60000))
  return minutes < 60 ? `${minutes} min` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.round(minutes / 1440)} days`
}
const vitalsLine = async ($: any) => {
  const usage: any = await $.session.usage().catch(() => undefined)
  if (!usage) return undefined
  const now = await $.clock.now()
  const parts: string[] = []
  const c = usage.context
  if (c?.percent !== undefined) parts.push(`Context window: ${c.percent}% used${c.tokens ? ` (${Math.round(c.tokens / 1000)}k of ${Math.round(c.window / 1000)}k tokens)` : ''}.`)
  const limits = (usage.rateLimits ?? []).map((l: any) => {
    const left = l.resetsAt ? Date.parse(l.resetsAt) - now : NaN
    return `${String(l.kind).replace(/_/g, ' ')} ${l.percentUsed}% used${Number.isFinite(left) ? `, resets in ${span(left)}` : ''}`
  })
  if (limits.length) parts.push(`Usage limits: ${limits.join('; ')}.`)
  if (usage.startedAt) parts.push(`Session age: ${span(now - usage.startedAt)}.`)
  if (usage.cost?.usd !== undefined) parts.push(`Usage so far, priced at API rates: $${usage.cost.usd.toFixed(2)} (on a subscription this is not billed).`)
  return parts.length ? `[unscroll vitals] ${parts.join(' ')}` : undefined
}

// The status line says what waits for the person, and how to see it.
const syncStatus = async ($: any) => {
  const list = await read($, waiting)
  const held = await read($, panes)
  const summary = Object.entries(held).map(([id, doc]) => (doc.headlines?.length ? `${id} ${doc.headlines.length}` : id)).join(' · ')
  $.ui.status(
    list.length
      ? `${list.length === 1 ? 'a pane waits' : `${list.length} panes wait`} for room. Press "show" above the prompt, type /unscroll, or widen the terminal to ${NEW_PANE_COLUMNS} columns.`
      : modelStatus ?? (summary || undefined),
  )
}

// The rule restated where the choice is made: the guide arrives once, and a
// model with it far back in its context still answered in the chat what
// belonged in a pane.
const REMINDER = `[unscroll] The screen is yours to keep (\`screen\`): what is asked of the person stands alone with its answer one press away; what they must use is on screen with copy; drop or reword what the conversation has left.`

const POLL_MS = 5000

// One saved press, as the page writes it to its `presses` collection.
type SavedPress = { id: string; action: string; answers: Record<string, string>; revision: number }

// ArtifactData lists one document per line, as JSON, between two marker
// lines: {"id":"…","data":{…},"version":1,"updatedAt":"…"} (2026-12-13).
// Take every document whose data carries an action.
const pressesIn = (text: string): SavedPress[] => {
  const found: SavedPress[] = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue
    let doc: any
    try { doc = JSON.parse(line) } catch { continue }
    const body = doc?.data
    if (typeof doc?.id === 'string' && body && typeof body.action === 'string') {
      found.push({ id: doc.id, action: body.action, answers: body.answers ?? {}, revision: Number(body.revision ?? 0) })
    }
  }
  return found
}

// Reading a page's presses goes through Claude Code's permission check like
// any tool call. Where ArtifactData is not allowed without asking, a check
// every few seconds would ask every few seconds: a denied read stops the
// checks for that page and says how to allow them. Fresh pages are checked
// every 5 s for two minutes, then every 30 s.
const FAST_MS = 2 * 60 * 1000
const SLOW_MS = 30 * 1000
const lastPolled = new Map<string, number>()
const stopped = new Set<string>()
let polling: Promise<void> | undefined

const pollOnce = async ($: any, onlyId?: string) => {
  const all = await read($, pages)
  const now = await $.clock.now()
  for (const [id, page] of Object.entries(all)) {
    if (onlyId !== undefined && id !== onlyId) continue
    if (stopped.has(id) && onlyId === undefined) continue
    const age = now - (page.publishedAt ?? 0)
    if (onlyId === undefined && age > FAST_MS && now - (lastPolled.get(id) ?? 0) < SLOW_MS) continue
    lastPolled.set(id, now)
    const r: any = await $.tool.call({ tool: 'ArtifactData', action: 'list', url: page.url, collection: 'presses' })
    const text = String(r.text ?? r.deny ?? '')
    if (r.deny !== undefined) {
      stopped.add(id)
      $.ui.toast(`unscroll: reading the page "${page.title}" was not allowed, so its presses are not checked. Allow the ArtifactData tool (/permissions) to have them reach the session.`)
      note(`poll ${id} denied: ${text.slice(0, 160)}`)
      continue
    }
    // An empty collection answers as an error naming it; anything else that
    // does not parse as presses is treated as none (the listing's text format
    // is Claude Code's, not a contract).
    if (r.isError) continue
    const fresh = pressesIn(text).filter(p => !page.seen.includes(p.id))
    for (const press of fresh) {
      const values = Object.entries(press.answers).map(([k, v]) => `- ${k}: ${v === '' ? '(left empty)' : v}`)
      try {
        await $.prompt.submit({
          text: [
            `[unscroll] The person pressed «${press.action}» on the page "${id}" (${page.title}, revision ${press.revision}, ${page.url}).`,
            `First, in this turn: if the page's questions are now answered, close it (${tool('close')}) or update it with the outcome.`,
            ...(values.length ? ['Field values:', ...values] : ['No field values.']),
            await displayState($),
            REMINDER,
          ].join('\n'),
        })
        // Seen only once delivered: a failed submit is tried again next time.
        await update($, pages, all2 => (all2[id] ? { ...all2, [id]: { ...all2[id]!, seen: [...all2[id]!.seen, press.id] } } : all2))
        await keep($)
      } catch (err) {
        note(`press ${id}/${press.id} not delivered: ${String(err).slice(0, 160)}`)
      }
    }
  }
}

// One read at a time; a caller that needs the read to have happened (a close)
// waits for the one in flight, then reads that page again.
const pollPages = async ($: any, onlyId?: string) => {
  if (polling) await polling.catch(() => {})
  polling = pollOnce($, onlyId).catch(err => note(`poll failed: ${String(err).slice(0, 200)}`))
  await polling
  polling = undefined
}

// Forget what was typed into a closed pane, so a later pane with the same id
// and field starts empty.
const forgetTyping = async ($: any, id: string) => {
  for (const k of [...drafts.keys()]) if (k.startsWith(`${id}/`)) drafts.delete(k)
  await update($, typing, t => Object.fromEntries(Object.entries(t).filter(([k]) => !k.startsWith(`${id}/`))))
}

const pressHead = (id: string, doc: PaneDoc, action: string) => `[unscroll] The person pressed «${action}» in the pane "${id}" (${doc.title}, revision ${doc.revision}).`
export const answerText = (id: string, doc: PaneDoc, action: string) => {
  const asked = (doc.headlines ?? []).filter(h => h.options?.length)
  const open = asked.filter(h => !doc.answers[pickKey(h.text)]).map(h => `"${h.text}"`)
  const held = (doc.headlines ?? []).filter(h => !h.options?.length).map(h => `"${h.text}"${h.copy ? ' (a text to copy)' : ''}`)
  const values = [
    ...asked.map(h => `- ${h.text}: ${doc.answers[pickKey(h.text)] ?? '(no pick)'}`),
    ...doc.fields.map(f => `- ${f.label} (${f.key}): ${doc.answers[f.key] || '(left empty)'}`),
  ]
  return [
    pressHead(id, doc, action),
    'The pane left the screen at the press: there is nothing to close. Do not put it back to show the outcome.',
    ...(open.length ? [`Left without a pick: ${open.join(', ')}. Put back only what this press has not settled or made pointless.`] : []),
    ...(held.length ? [`It also held ${held.join(', ')}: show again only what the person still needs.`] : []),
    ...(values.length ? ['What they picked and filled in:', ...values] : []),
  ].join('\n')
}

const DIG_AGENT = 'dig'
// Read-only by construction: no editing tools, and of the shell only what
// hooks/dig-guard.sh lets through, one git reading command. The guard is the
// agent type's own settings hook: this module's tool.call hooks are not run
// for an agent the module itself started (a Bash guard here never fired, and
// a tool registered here went unanswered there, 2026-12-13).
const DIG_TOOLS = ['Read', 'Grep', 'Glob', 'Bash']
const DIG_PROMPT = `You are opened by the person on ONE point of a longer working session, so they can understand it before they decide on it. Your first message is a brief written from that session: model output, possibly wrong or vague.

- First reply: at most five lines in plain words. What the point is, and what the person is asked to decide. Then stop: the person leads from here.
- Then answer the person's questions, at the level they ask and no longer than the question needs. Where the brief names files or commits, look (Read, Grep, Glob, and git diff / show / log / blame through Bash) before asserting, and show the change itself, not a description of it. Say plainly what the brief claims that you could not confirm, and what you do not know.
- You read only: you change nothing. Of the shell you have one git reading command at a time (diff, show, log, status, blame, ls-files), nothing chained or piped; anything else is refused.
- The handover. What the person takes back to the main session is one block that you keep, at the very end of your answer: a line reading exactly "For the main session:" and under it the text, written in the person's voice ("I …"), as they would say it to that session, which knows nothing of this conversation. Start it as soon as they reach a conclusion, give an instruction for the main session, or ask for help wording a verdict or a brief; from then on end every reply with the whole block, rewritten to where things stand now. Draft it for them: do not wait for a "use it", and do not make them repeat things for it to count. Put in it what they concluded and want done; leave out your own findings unless they took them up. They see it as a draft in the main prompt box when they leave, and edit it before sending, so it is theirs to correct there. Before any conclusion exists, write no block.
- How your answer reaches the person: the harness has you end every turn with a SubagentHandback call. Put your whole answer in that call's message, in Markdown, written to the person: it is drawn to them as your reply, and it is the only thing of yours they see. Write no answer outside it, and never hand back a bare "ok".`
const briefAsk = (pane: string, headline: string, detail: string, refs = '') => [
  `[unscroll] The person pressed "dig" on one point of the pane "${pane}". Headline: "${headline}". Detail: "${detail}".${refs ? ` The headline carries ${refs}: name it in the brief as the first thing to look at.` : ''}`,
  'Write the brief for a separate read-only agent that will explain this one point to the person and answer their questions. It knows nothing of this conversation.',
  'Give it, for this point only: what the point is, in plain words; what exactly was done or is proposed, with the file paths, commit ids, names of switches and settings exactly as this conversation has them; what the person is asked to decide and what each choice would change; what is established and what is assumed; the terms and names the person may not hold. At most sixty lines, no preamble, no other points.',
].join('\n')
// A dig in two presses. The agent is started WITH its brief, which keeps the
// brief off the person's screen: Claude Code does not show what an agent is
// started with, and prints in full any message sent to it after. Writing the
// brief takes the session's model some seconds, more than a press hook's ten:
// the first press ("dig into this") has it written on a timer. Claude Code
// moves the view only while a press is being answered, and only to an agent
// still at work ("no agent under that id" for one that had finished its
// opening): so the second press ("open the dig") starts the agent and shows
// it at once (all measured 2026-12-13).
const prepareDig = async ($: any, pane: string, title: string, headline: string, detail: string, refs = '') => {
  const state = await read($, digs)
  if (state.open || state.preparing) return void $.ui.toast(`A dig is open already: ${(state.open ?? state.preparing)!.headline}`)
  await update($, digs, d => ({ ...d, preparing: { pane, headline } }))
  $.clock.after(50, async () => {
    const asked: any = await $.model.fork({ prompt: briefAsk(title, headline, detail, refs) }).catch((err: unknown) => ({ isAnswered: false, reason: String(err) }))
    note(`dig brief: ${asked.isAnswered ? `${asked.text.length} chars` : asked.reason}`)
    const brief = asked.isAnswered ? asked.text : `Point: "${headline}" (pane "${title}"). ${detail}\n(The session wrote no brief: ${asked.reason}. Find what this refers to in the working directory, and say what you could not find.)`
    // Still wanted: the person may have dropped it meanwhile.
    await update($, digs, d => (d.preparing?.headline === headline ? { ...d, preparing: { pane, headline, brief } } : d))
  })
}
const openDig = async ($: any) => {
  const ready = (await read($, digs)).preparing
  if (!ready?.brief) return
  const spawned: any = await $.agent.spawn({
    prompt: `${ready.brief}\n\n---\nOpen now with at most five lines for the person: what this point is, and what they are asked to decide. Then stop and wait for their questions.`,
    description: `dig: ${ready.headline}`.slice(0, 80),
    subagentType: `${PLUGIN}:${DIG_AGENT}`,
  }).catch((err: unknown) => ({ deny: String(err) }))
  if (!spawned.agentId) {
    note(`dig not started: ${JSON.stringify(spawned).slice(0, 200)}`)
    return void $.ui.toast('unscroll: the dig could not be started; ask in the chat.')
  }
  await update($, digs, d => ({ ids: [...d.ids, spawned.agentId], notes: d.notes, open: { agentId: spawned.agentId, pane: ready.pane, headline: ready.headline } }))
  const viewed: any = await $.ui.view({ agentId: spawned.agentId }).catch((err: unknown) => ({ deny: String(err) }))
  if (viewed?.deny) note(`dig view refused: ${String(viewed.deny).slice(0, 160)}`)
  else currentView = spawned.agentId
}

// What a dig carries back (2026-12-14). First built as the person's own
// sentences, quoted by the agent: the author left a dig in which the agent had
// drafted a verdict with him, and the prompt box held three stray remarks. Now
// the agent keeps a handover block ("For the main session:" to the end of its
// reply) in the person's voice; the band shows what will be carried; `back` puts
// the whole block in the main prompt box as a draft they edit and send; and the
// dig's whole conversation is saved to a file named in that draft, so
// nothing said in a dig can be lost.
const digsTold = new Set<string>()
const HANDOVER = /(?:^|\n)[*_#> ]*For the main session:?[*_ ]*\n([\s\S]+)$/
const NOISE = /^(<system-reminder>|\[handback-send-enforce\]|\[Request interrupted)/
const MIDTURN = /^The user sent a new message while you were working:\n([\s\S]*?)\n\nThis is how Claude Code surfaces[\s\S]*$/
const digTurns = async ($: any, agentId: string) => {
  const rows: any = await $.session.messages({ agentId }).catch(() => [])
  const turns: { who: 'person' | 'dig' | 'brief'; text: string }[] = []
  for (const m of Array.isArray(rows) ? rows : []) {
    const handed = m.role === 'assistant' ? (m.toolUses ?? []).filter((u: any) => u.tool === 'SubagentHandback').map((u: any) => String(u.input?.message ?? '').trim()).filter((t: string) => t && t !== 'ok').join('\n\n') : ''
    const raw = (handed || String(m.text ?? '')).trim()
    if (!raw || NOISE.test(raw)) continue
    const text = raw.replace(MIDTURN, '$1').trim()
    if (m.role === 'assistant') turns.push({ who: 'dig', text })
    else turns.push({ who: turns.length === 0 ? 'brief' : 'person', text })
  }
  return turns
}
const handoverIn = (turns: { who: string; text: string }[]) =>
  HANDOVER.exec(turns.filter(t => t.who === 'dig').at(-1)?.text ?? '')?.[1]?.trim()
const saveDig = async ($: any, open: { agentId: string; headline: string }, turns: { who: string; text: string }[]) => {
  const file = `${$.plugin.root}/.digs/${(await $.session.id()).slice(0, 8)}-${open.agentId}.md`
  const body = turns.map(t => `## ${t.who === 'person' ? 'The person' : t.who === 'dig' ? 'The dig agent' : 'The brief the agent was started with'}\n\n${t.text}`).join('\n\n')
  await $.fs.write(file, `# Dig: ${open.headline}\n\n${body}\n`)
  return file
}
const draftOf = (headline: string, file: string | undefined, text: string) =>
  `From my dig on "${headline}":\n\n${text}${file ? `\n\n(The whole dig is in ${file})` : ''}`
// Puts the handover in the main prompt box, or failing that keeps it for the
// person's next message.
const deliver = async ($: any, headline: string, file: string | undefined, text: string) => {
  const filled: any = await $.prompt.fill({ text: draftOf(headline, file, text), mode: 'replace' }).catch((err: unknown) => ({ isFilled: false, reason: String(err) }))
  if (filled?.isFilled === false) {
    note(`dig handover not put in the prompt box: ${JSON.stringify(filled).slice(0, 140)}`)
    await update($, digs, d => ({ ...d, notes: [...d.notes, `The person returned from a dig on "${headline}"${file ? ` (the whole dig: ${file})` : ''}. Its handover, drafted with the dig agent in their voice and not yet confirmed by them, so ask before acting on it:\n${text}`] }))
    $.ui.toast('The dig\'s handover could not be put in the prompt box: it rides your next message.')
  } else {
    $.ui.toast('The dig\'s handover is in the prompt box: edit it, then Enter.')
  }
}
const endDig = async ($: any) => {
  const open = (await read($, digs)).open
  if (!open) return
  const turns = await digTurns($, open.agentId)
  const text = handoverIn(turns)
  const talked = turns.filter(t => t.who === 'person').length
  const file = talked ? await saveDig($, open, turns).catch(err => (note(`dig not saved: ${err}`), undefined)) : undefined
  const back: any = await $.ui.view({}).catch((err: unknown) => ({ deny: String(err) }))
  if (back?.deny) note(`back refused: ${back.deny}`)
  else currentView = 'main'
  if (text) {
    await update($, digs, d => ({ ids: d.ids, notes: d.notes }))
    return deliver($, open.headline, file, text)
  }
  if (!talked) {
    return void (await update($, digs, d => ({ ids: d.ids, notes: [...d.notes, `The person opened a dig on "${open.headline}" (pane ${open.pane}) and left without asking anything.`] })))
  }
  // A real exchange and no handover yet: the agent is asked for one, and it
  // is delivered when its reply comes (the hand-back hook below).
  await update($, digs, d => ({ ids: d.ids, notes: d.notes, awaiting: { agentId: open.agentId, headline: open.headline, file } }))
  $.ui.toast('The dig is writing its handover; it comes to the prompt box in a moment.')
  await $.session.send({ to: { agentId: open.agentId }, text: 'The person has gone back to the main session. Reply with the handover block now ("For the main session:" and the text in their voice): what they concluded or want from the main session, from this whole conversation. If they concluded nothing, write under it only what they asked about and that they reached no conclusion.' })
    .catch((err: unknown) => note(`dig handover not asked: ${err}`))
}

// The panes as a function of the whole conversation, computed by the session
// itself on demand: `/unscroll rebuild`, or the band's offer.
const rebuildText = async ($: any) => [
  '[unscroll] The person asks: rebuild the panes from the whole conversation, from its start, not only its recent turns. Build them even where the display line below says a new pane would be held.',
  '- `asks`: every question of yours the person has not answered and every decision that waits for them, one headline each, the options and your recommendation in its detail.',
  '- `decisions`: only what was settled and is still referred to.',
  '- `drafts`: only a text still being revised.',
  'Close every pane whose content is answered, superseded or from a topic the conversation has left. Open no pane that has nothing to hold, and none for your own bookkeeping.',
  'Then say in one chat line what is on screen; do not repeat the panes in the chat.',
  await displayState($),
  REMINDER,
].join('\n')

// Claude Code announces a newly loaded mod's tools to the model with the
// person's next message, not with a prompt a plugin submits: a rebuild
// submitted as the first turn after loading found no tools (2026-12-13). Until
// the person has sent a message in this process, the rebuild is put in the
// prompt box as one sentence for them to send; its instructions ride it.
let personSpoke = false
const REBUILD_LINE = 'Rebuild the unscroll panes from this whole conversation.'
const askRebuild = async ($: any, later: boolean) => {
  await update($, offer, () => false)
  if (!personSpoke) {
    const filled = await $.prompt.fill({ text: REBUILD_LINE, mode: 'replace' }).catch(() => ({ isFilled: false }))
    return filled.isFilled ? 'The request is in the prompt box: press Enter to send it.' : `Send this as a message: ${REBUILD_LINE}`
  }
  const text = await rebuildText($)
  const send = () => void $.prompt.submit({ text, asUser: true }).catch((err: unknown) => note(`rebuild not delivered: ${err}`))
  // Claude Code refuses a prompt submitted from inside a command's own hook
  // (it would wait on the turn the hook holds): once it has returned.
  if (later) $.clock.after(300, send)
  else send()
  return 'Claude rebuilds the panes from the whole conversation.'
}

// THE PRESENTATION PASS (an experiment, 2026-12-15). The author: the
// premise of the mod is that he never asks for a form of presentation; the
// session's judgement on surfaces was poor under a growing list of rules, the
// kinds of pane were hard-wired against his word, and panes went stale when
// the framing shifted. So the judgement moves out of the working session: after
// each of its replies, one question is asked over the whole conversation (a
// fork: the same model, the conversation from its cache, no tools), whose only
// job is what should be on screen now. Its answer is the whole set of panes;
// the mod applies it. Principles and no kinds; nothing is kept that it leaves out.
const PASS_PROMPT = `[unscroll: the presentation pass] This is not the person speaking, and you are not continuing the work. Step outside the conversation above for one answer.

The person reads this conversation as a scrolling chat: whatever was said moves up and out of view. Beside the chat there is room for panes that stay. You decide, now, what should be in that room. The working session does not do this; you do, after every reply.

Judge from the person's seat. What will they need to look at again, answer, compare, or keep in mind over the next turns, that the chat will carry away? For example:
- things that wait for their answer: make them answerable where they stand. A headline that is a question can carry the answers to pick from; a pane can carry text boxes (as many as are needed) and a button whose label says what pressing it does. Many answers at once make one form.
- where something being worked out stands: what is settled, what is open, in the terms the conversation uses NOW. When the framing has shifted, rewrite it in the new framing; do not keep a pane that speaks the old one.
- a text being revised, in its current version.
- a file or a change being discussed: attach the passage or the diff itself to the headline.
These are examples, not kinds. Invent the panes this conversation calls for, and name them in its own words. One or two panes is usual; three at most. Nothing at all is right when nothing needs to stay: do not fill the room for its own sake, and do not restate the last reply.

Each time, look at what is on screen (given below) as critically as at the conversation: is each pane still true, still needed, still worded as the conversation now speaks? Keep what is, keep its id, change what is not, drop what is done. A pane the person has started filling in stays until they have sent it, unless it is void.

Answer with one JSON object and nothing else:
{"why": "<one sentence: what changed on screen and why, or why nothing>",
 "same": true                      // when the screen should stay exactly as it is; then omit "panes"
 "panes": [                        // otherwise the WHOLE set that should be on screen now; a pane left out is closed
   {"id": "<short-id>", "title": "<in the conversation's words>", "markdown": "<one or two lines, or empty>",
    "headlines": [{"text": "<under 40 characters>", "detail": "<the substance, Markdown>", "options": ["<answer>", "..."],
                   "anchor": "previous-reply",        // only when the point is made in the reply just given
                   "file": {"path": "...", "lines": "12-30"}, "diff": {"commits": "a..b", "path": "..."} or {"before": "...", "path": "..."} or {"before": "...", "after": "..."}}],
    "fields": [{"key": "k", "label": "<what to write>", "kind": "text"}, {"key": "c", "label": "...", "kind": "choice", "options": ["..."]}],
    "actions": ["<what pressing does>"]}],
 "status": "<one short line worth knowing while they work, or empty>"}
Every part of a pane but id and title is optional.`
const pressedNote = (ids: string[]) => `not shown: "${ids.join('", "')}". The person answered it while you worked and it left the screen; the answer reaches you as the next message. Do not ask it again, and do not act on it before it arrives`
const NO_PANE: PaneDoc = { title: '', markdown: '', fields: [], actions: [], answers: {}, revision: 0 }
const buttonsOf = (pane: { fields?: Field[]; actions?: string[]; headlines?: { options?: string[] }[] }) =>
  pane.actions?.length ? pane.actions : pane.fields?.length || (pane.headlines ?? []).some(h => h.options?.length) ? ['Submit'] : []
// What the person can see or press in a pane, to tell a rewrite from a repeat.
const contentOf = (pane: PaneDoc | ShowInput) => JSON.stringify([
  pane.title, pane.markdown, pane.fields ?? [], buttonsOf(pane), pane.needs ?? {},
  (pane.headlines ?? []).map((h: any) => [h.text, h.detail || null, h.options?.length ? h.options : null, h.copy || null, h.ref ?? refOf(h) ?? null]),
])
// Makes the screen what `want.panes` says: shows what is new or changed, leaves untouched what is the
// same, closes what is left out. For the session's own `screen` call and for the fork pass.
const applyScreen = async ($: any, want: any, by: 'model' | 'pass'): Promise<string> => {
  const shown = await read($, panes)
  const keepIds = new Set<string>()
  const missing: string[] = []
  const answered: string[] = []
  const wanted = want.panes.slice(0, PANE_BUDGET).filter((pane: any) => {
    if (!pane?.id || !ID.test(String(pane.id))) return false
    if (!onItsWay.some(p => p.id === pane.id)) return true
    answered.push(pane.id)
    return false
  })
  // Left as it is, by its id alone (2026-12-22: one changed line in one pane
  // meant sending a second, long pane again about ten times).
  for (const pane of wanted) {
    if (pane.unchanged === true) { if (shown[pane.id]) keepIds.add(pane.id); else missing.push(pane.id) }
    else if (pane.title) keepIds.add(pane.id)
  }
  // What is left out goes first: the pane that takes its place is then drawn
  // under the id it frees, which the person may already have opened.
  for (const id of Object.keys(shown)) {
    if (keepIds.has(id)) continue
    await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)))
    await forgetTyping($, id)
    await $.ui.close({ id: engineId(id, shown[id]) }).catch(() => {})
    await update($, waiting, list => list.filter(w => w !== id))
  }
  let front: string | undefined
  for (const pane of wanted) {
    if (pane.unchanged === true || !pane.title) continue
    const before = shown[pane.id]
    const next = { id: pane.id, title: String(pane.title), markdown: String(pane.markdown ?? ''), headlines: pane.headlines, fields: pane.fields, actions: pane.actions, needs: pane.needs }
    // Untouched content is not shown again: the pane would lose its place in front.
    if (before && contentOf(before) === contentOf(next as ShowInput)) continue
    await doShow($, next as ShowInput, by).catch(err => note(`pass show ${pane.id}: ${err}`))
    if (!front && wantsAnswer(pane.id, (await read($, panes))[pane.id] ?? NO_PANE)) front = pane.id
  }
  // Each question shown comes to the front in turn, so the last of the list
  // stood there: the first new one of the list is the one to see.
  if (front) await raise($, front)
  if (typeof want.status === 'string') modelStatus = want.status || undefined
  await keep($)
  await syncStatus($)
  return `${[...keepIds].join(', ') || 'nothing on screen'}${missing.length ? ` (no pane "${missing.join('", "')}" is open, so "unchanged" kept nothing: send its content)` : ''}${answered.length ? ` (${pressedNote(answered)})` : ''}`
}

let passRun = 0
// The turn under way has been held once by the check.
let nudged = false
const passLog: string[] = []
const screenNow = async ($: any) => {
  const turns: number = await $.session.turns().catch(() => 0)
  const now: number = await $.clock.now()
  const engine: any[] = await $.ui.panes()
  return Object.entries(await read($, panes)).map(([id, d]) => {
    const p = engine.find(x => x.id === engineId(id, d))
    return screenRow(id, d, turns, now, !p?.isPlaced ? 'NO: not drawn' : p.isShown ? 'yes' : 'as a tab behind another pane')
  })
}
const pagesNow = async ($: any) => Object.entries(await read($, pages)).map(([id, p]) => ({
  id, title: p.title, markdown: p.markdown, headlines: (p.headlines ?? []).map(h => ({ text: h.text, detail: h.detail, options: h.options })), fields: p.fields, actions: p.actions,
}))
export const screenRow = (id: string, d: PaneDoc, turns: number, now: number, visible: string) => ({
  id, visible, title: d.title, markdown: d.markdown,
  ...(d.writtenAt !== undefined ? { written: ageOf(d, turns, now).replace(/^, written /, '') } : {}),
  headlines: (d.headlines ?? []).map(h => ({ text: h.text, ...(h.detail ? { detail: h.detail } : {}), ...(h.copy ? { textToCopy: h.copy } : {}), ...(h.options ? { options: h.options, picked: d.answers[pickKey(h.text)] ?? null } : {}), ...(h.ref ?? {}) })),
  fields: d.fields, actions: d.actions,
  filledIn: Object.fromEntries(Object.entries(d.answers).filter(([k]) => !k.startsWith('§'))),
})

// THE CHECK (2026-12-16). Making the working session reconsider the screen every turn cost a step that
// re-reads the whole conversation (about $0.80 a prompt at 750k tokens, measured). Instead, after each reply a
// small model reads only that reply, the person's last message and the screen, and names what was missed; the
// turn is held only then. It runs on the session's own login and costs a small fraction of a step. Nothing runs
// when the person wrote from a client that draws no panes.
// Since 2026-12-23 it judges every open pane, not only what is missing: asked for one sentence on what was missed,
// it nearly always asked for one more pane, and a session that obeyed ended with three, two of them pointless.
const CHECK_PROMPT = `You check the screen an AI assistant keeps for a person in a terminal. The person reads the conversation as a scrolling chat: a long reply buries what it holds and moves out of view. Beside the chat there is a screen of panes that stay. After the assistant's reply, given below, you judge that screen.

FIRST, list what the reply needs from the person or gives them to use, each with where it stands on the screen:
- "ask": the reply asks the person something or waits on them for it: a decision, a yes or no, a go, a wording, information only they have. A question at the end of the reply is one. A rhetorical close ("anything else?", "one level deeper?", an offer they can ignore) is not. "where" is the id of the open pane or page that asks this same thing with a way to answer (a button, options, a field), else "none".
- "use": the reply says there is something for them to use: a prompt to paste, a command, a message, an address. "where" is "reply" when its text is in the reply, or the id of the pane or page that holds the text (a headline's "textToCopy" is on view, with a copy button), else "none".
"waits" is true only when the person must answer this, or needs this text in hand, for something to go on; it is false for news, an explanation, a report of what was done, or a thing they may ignore. Quote the reply's own words for each. With "none", say in "put" what to put on screen, and in which open pane when one covers the same subject; only a new subject calls for a new pane.

THEN, every open pane, one verdict each:
- "keep": it still holds. A question the person has not answered, the standing state of the work under way, a text they still need. Age alone is no fault.
- "drop": nothing in it is needed any more. Its question was answered in the person's messages or by what they did, the work it announces is done, the reply made it pointless, its date or time has passed, or it was written 10 or more turns ago about a subject the conversation has left.
- "reword": it is still needed, but it would mislead the person now: it states something the reply makes false, a button would do what is no longer meant, or it still asks what they have answered. Quote the pane's own words that are wrong. Not for a title that could be fresher, a detail that could be fuller, a point the reply merely adds, or a plan the reply is just now carrying out as the pane says.
- "merge": it asks a question that another open pane asks too or that depends on that pane's answer; or it asks a question, "visible" says NO, and another pane is visible (a tab behind another pane can be reached and is fine). Name the pane it goes into. Never for a pane that asks nothing.
A question the person has not answered is never dropped because they talked about something else for a turn or two.

What a pane cannot do: when the reply says a command or action was blocked or denied by the harness itself (a permission check, an auto-mode check, a sandbox), no pane and no button can lift that block. Do not list it.`
export type CheckInput = { earlier: string[]; asked: string; reply: string; screen: unknown[]; pages: unknown[]; today: string }
export const checkAsk = (c: CheckInput) => `${CHECK_PROMPT}

Now: ${c.today}.

What the person wrote before that, oldest first:
${c.earlier.length ? c.earlier.map(t => `<<<\n${t.slice(0, 700)}\n>>>`).join('\n') : '(nothing)'}

What the person last wrote:
<<<
${c.asked.slice(-4000)}
>>>

The reply:
<<<
${c.reply.slice(0, 30000)}
>>>

Panes open now:
${c.screen.length ? JSON.stringify(c.screen, null, 1) : 'None.'}

Pages open in their browser:
${c.pages.length ? JSON.stringify(c.pages, null, 1) : 'None.'}

Answer with one JSON object and nothing else:
{"needs": [{"kind": "ask" | "use", "quote": "<the reply's exact words, at most twelve>", "waits": true | false, "where": "<pane id, page id, reply or none>", "put": "<for none: one sentence>"}],
 "panes": [{"id": "<pane id>", "verdict": "keep" | "drop" | "reword" | "merge", "into": "<pane id, for merge>", "quote": "<for reword: the pane's exact words that are wrong, at most twelve>", "why": "<one short sentence; empty for keep>"}]}`
// The check's answer made into what the session is told; undefined when the screen is fine. A rewording and a
// missing thing must quote what they rest on, and the quote must be there: without it, a small model asked to judge
// every pane finds a wording to improve at every other reply (2026-12-23: 22 holds in 36 replies, 16 before).
const plain = (text: string) => text.toLowerCase().replace(/\\[nt"]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const quoted = (quote: unknown, source: string) => typeof quote === 'string' && plain(quote) !== '' && plain(source).includes(plain(quote))
export const verdictOf = (text: string, screen: { id: string }[], reply: string): string | undefined => {
  const v = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1).replace(/,\s*([}\]])/g, '$1'))
  const paneOf = (id: unknown) => screen.find(p => p.id === id)
  const rows = (Array.isArray(v.panes) ? v.panes : []).filter((p: any) => paneOf(p?.id))
  const missing = (Array.isArray(v.needs) ? v.needs : []).filter((m: any) => m?.where === 'none' && m.waits !== false && quoted(m.quote, reply))
  const faults = rows.filter((p: any) =>
    p.verdict === 'drop' || (p.verdict === 'merge' && p.into !== p.id && paneOf(p.into)) || (p.verdict === 'reword' && quoted(p.quote, JSON.stringify(paneOf(p.id)))))
  if (!faults.length && !missing.length) return undefined
  return [
    ...faults.map((p: any) => `- ${p.verdict}${p.verdict === 'merge' ? ` into "${p.into}"` : ''}: "${p.id}"${p.verdict === 'reword' ? `, where it says "${p.quote}"` : ''}${p.why ? `. ${p.why}` : ''}`),
    ...missing.map((m: any) => `- missing, for "${m.quote}": ${String(m.put ?? '').trim() || 'not on screen.'}`),
    ...(rows.length > faults.length ? [`Still good: ${rows.filter((p: any) => !faults.includes(p)).map((p: any) => `"${p.id}"`).join(', ')}.`] : []),
  ].join('\n')
}
let lastAsked = ''
let earlierAsked: string[] = []
// What the person said, without the lines this mod adds to a press.
const saidIn = (text: string) => text.split('\n[unscroll display]')[0]!.trim()
type Checked = { missed?: string; ms: number; input?: number; output?: number; note?: string }
const checkReply = async ($: any, reply: string): Promise<Checked> => {
  const began = await $.clock.now()
  const screen = await screenNow($)
  const prompt = checkAsk({ earlier: earlierAsked, asked: lastAsked, reply, screen, pages: await pagesNow($), today: new Date(began).toString().slice(0, 21) })
  const r: any = await $.model.complete({ model: 'haiku', prompt, effort: 'low', maxTokens: 2000, timeoutMs: 20000 })
  const ms = (await $.clock.now()) - began
  const input = r.usage ? (r.usage.input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0) : undefined
  const output = r.usage?.output_tokens
  if (!r.isAnswered || !r.text) return { ms, input, output, note: r.reason ?? 'no answer' }
  try {
    const missed = verdictOf(r.text, screen, reply)
    return { ms, input, output, ...(missed ? { missed } : {}) }
  } catch {
    return { ms, input, output, note: `unreadable: ${r.text.slice(0, 120)}` }
  }
}
// Every check is logged: how often it held a turn, what it named, what it read. One file per session, in the mod's folder.
const logCheck = async ($: any, row: Checked & { at: string; chars: number; held: boolean }) => {
  const file = `${$.plugin.root}/.checks/${(await $.session.id()).slice(0, 8)}.jsonl`
  const before = await $.fs.read(file).catch(() => '')
  await $.fs.write(file, `${before}${JSON.stringify(row)}\n`).catch((err: unknown) => note(`check not logged: ${err}`))
}
const checkSummary = async ($: any) => {
  const file = `${$.plugin.root}/.checks/${(await $.session.id()).slice(0, 8)}.jsonl`
  const rows = String(await $.fs.read(file).catch(() => '')).split('\n').filter(Boolean).map(l => JSON.parse(l))
  if (!rows.length) return 'No reply has been checked in this session yet.'
  const held = rows.filter(r => r.held).length
  const tokens = rows.reduce((s, r) => s + (r.input ?? 0) + (r.output ?? 0), 0)
  const last = rows.slice(-8).map(r => `${new Date(r.at).toTimeString().slice(0, 5)} ${(r.ms / 1000).toFixed(1)}s ${r.held ? `HELD: ${r.missed}` : r.missed ? `found, not held: ${r.missed}` : 'fine'}${r.note ? ` (${r.note})` : ''}`)
  return [`${rows.length} replies checked, ${held} held; ${Math.round(tokens / 1000)}k tokens read and written by the check. Log: ${file}`, ...last].join('\n')
}

const runPass = async ($: any, lastReply: string, aside = '') => {
  const mine = ++passRun
  const began = await $.clock.now()
  const screen = await screenNow($)
  const room = `The pane is about ${display.paneColumns || DOCK_COLUMNS} columns wide and ${display.paneRows || 20} rows high; a collapsed headline takes one row.`
  const prompt = `${PASS_PROMPT}\n\n${aside}${room}\n\nThe reply the working session has just given (it is not yet in the conversation above):\n<<<\n${lastReply.slice(0, 30000)}\n>>>\n\nOn screen now:\n${JSON.stringify(screen, null, 1)}`
  const r: any = await $.model.fork({ prompt }).catch((err: unknown) => ({ isAnswered: false, reason: String(err) }))
  const took = Math.round(((await $.clock.now()) - began) / 100) / 10
  const used = r.usage ? `read ${Math.round(((r.usage.cache_read_input_tokens ?? 0) + (r.usage.input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0)) / 1000)}k (${Math.round((r.usage.cache_read_input_tokens ?? 0) / 1000)}k from cache), wrote ${r.usage.output_tokens ?? '?'}` : 'no usage reported'
  const log = (line: string) => { passLog.push(`#${mine} ${took}s · ${used} · ${line}`); if (passLog.length > 12) passLog.shift() }
  if (mine !== passRun) return log('dropped: the conversation moved on')
  if (!r.isAnswered) return log(`no answer: ${r.reason}`)
  await $.fs.write(`${$.plugin.root}/.tmp/pass-last.json`, String(r.text)).catch(() => {})
  let want: any
  try { want = JSON.parse(String(r.text).slice(String(r.text).indexOf('{'), String(r.text).lastIndexOf('}') + 1)) } catch { return log(`unreadable answer: ${String(r.text).slice(0, 120)}`) }
  if (want.same || !Array.isArray(want.panes)) return log(`same · ${want.why ?? ''}`)
  const up = await applyScreen($, want, 'pass')
  log(`${up} · ${want.why ?? ''}`)
}

// What `show` does, for the model's own call and for the presentation pass.
const doShow = async ($: any, input: ShowInput, by: 'model' | 'pass' = 'model'): Promise<string> => {
  if (!ID.test(input.id)) return `Refused: the id "${input.id}" must be 1-64 letters, digits, _ or -.`
  const fields = input.fields ?? []
  if (onItsWay.some(p => p.id === input.id)) return `Pane "${input.id}" ${pressedNote([input.id])}.`
  const actions = buttonsOf(input)
  const warnings: string[] = []
  const heldNow = await read($, panes)
  if (!heldNow[input.id] && Object.keys(heldNow).length >= PANE_BUDGET) {
    budgetWarnings += 1
    const open = Object.keys(heldNow).join(', ')
    if (budgetWarnings > 1) {
      return `Refused: ${Object.keys(heldNow).length} panes are open (${open}), past the budget of ${PANE_BUDGET}. Fold this into one of them (as a headline of \`asks\`, \`drafts\` or \`decisions\`), close one that is done, or publish a page.`
    }
    warnings.push(`Warning: this makes ${Object.keys(heldNow).length + 1} panes (${open}, ${input.id}); the next one past ${PANE_BUDGET} is refused. Fold items into one pane per kind.`)
  }
  const fitted = fitTables(withoutLinks(input.markdown), paneWidth()).reflowed + (input.headlines ?? []).reduce((n, h) => n + fitTables(h.detail ?? '', paneWidth() - 2).reflowed, 0)
  if (fitted) warnings.push(`Warning: ${fitted === 1 ? 'a table here is' : `${fitted} tables here are`} wider than the pane (${paneWidth()} columns) and drawn as one stacked line per row instead. Write those lines yourself next time: no tables in a pane.`)
  const needs: Record<string, string[]> = {}
  for (const [label, keys] of Object.entries(input.needs ?? {})) {
    if (!Array.isArray(keys)) continue
    const known = keys.map(String).filter(k => fields.some(f => f.key === k) || (input.headlines ?? []).some(h => h.text === k && h.options?.length))
    if (!actions.includes(label)) warnings.push(`Warning: \`needs\` names a button "${label}" that this pane does not have.`)
    else if (known.length < keys.length) warnings.push(`Warning: \`needs\` for "${label}" names ${keys.filter(k => !known.includes(String(k))).map(k => `"${k}"`).join(', ')}, which is no field key and no headline with options here.`)
    if (actions.includes(label) && known.length) needs[label] = known
  }
  const writtenAt: number = await $.clock.now()
  const writtenTurn: number = await $.session.turns().catch(() => 0)
  const rows = rowsOf(input)
  const ROW_BUDGET = rowBudget()
  if (rows > ROW_BUDGET) {
    const lines = (input.headlines ?? []).length
    warnings.push(`Warning: about ${rows} rows; past ${ROW_BUDGET} the pane scrolls or is cut. ${lines > ROW_BUDGET / 2 ? `${lines} of them are headlines: merge or drop some, or publish a page.` : 'Turn the body into headlines, or publish a page.'}`)
  }
  const previous = by === 'pass' ? replyStarts.at(-1) : replyStarts[turnStart - 1]
  const headlines: Headline[] = []
  for (const [i, h] of (input.headlines ?? []).entries()) {
    const ref = refOf(h)
    headlines.push({
      text: h.text,
      ...(h.detail ? { detail: h.detail } : {}),
      ...(h.anchor === 'previous-reply' && previous ? { anchor: previous } : {}),
      ...(h.options?.length ? { options: h.options.map(String) } : {}),
      ...(typeof (h as any).copy === 'string' && (h as any).copy ? { copy: String((h as any).copy) } : {}),
      ...(ref ? { ref, view: await resolveView($, `${input.id}-${i}`, ref) } : {}),
    })
  }
  let revision = 1
  await update($, panes, all => {
    const before = all[input.id]
    revision = (before?.revision ?? 0) + 1
    // Keep what the person already filled in for fields that survive.
    const answers = Object.fromEntries([
      ...fields.filter(f => before?.answers[f.key] !== undefined).map(f => [f.key, before!.answers[f.key]]),
      // A pick stays while its headline and that option are still there.
      ...headlines.filter(h => h.options?.includes(before?.answers[pickKey(h.text)] ?? '\u0000')).map(h => [pickKey(h.text), before!.answers[pickKey(h.text)]]),
    ])
    return { ...all, [input.id]: { title: input.title, markdown: input.markdown, fields, actions, answers, revision, headlines, writtenAt, writtenTurn, slot: before?.slot ?? freeSlot(all), ...(Object.keys(needs).length ? { needs } : {}) } }
  })
  const shown = (await read($, panes))[input.id]!
  const opened = await $.ui.open({ id: engineId(input.id, shown), title: tabOf(input.id, shown), columns: DOCK_COLUMNS })
  await update($, waiting, list =>
    opened.isPlaced ? list.filter(w => w !== input.id) : [...list.filter(w => w !== input.id), input.id],
  )
  // In front: the pane that waits for an answer. A new pane that holds no
  // question takes the front as it opens, so the one that does is put back.
  if (wantsAnswer(input.id, shown)) await raise($, input.id)
  else if (!heldNow[input.id]) {
    const others = Object.entries(await read($, panes)).filter(([id, doc]) => id !== input.id && wantsAnswer(id, doc)).map(([id]) => id)
    const front = others.includes('asks') ? 'asks' : others[0]
    if (front) await raise($, front)
  }
  await keep($)
  const unseen = (await read($, waiting)).length
  if (!opened.isPlaced && unseen > 1) warnings.push(`${unseen} panes are now held unseen: open no more until the person has brought them up; fold what is left into these.`)

  await syncStatus($)

  return `${opened.isPlaced
      ? `Pane "${input.id}" is drawn, revision ${revision}.`
      : `Pane "${input.id}" is HELD (revision ${revision}), not drawn: ${opened.reason}. The person sees a "show" button above the prompt and a status line saying so. Until it is drawn it has communicated nothing: say in one chat line what it holds and how to see it.`}${warnings.length ? `\n${warnings.join('\n')}` : ''}\n${await displayState($)}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'show',
      description: 'Show content in a pane that stays on screen beside the chat, or replace an open pane\'s content. Optionally with form fields and action buttons whose press comes back to you as the person\'s reply.',
      inputSchema: SHOW_SCHEMA,
      isDeferred: false,
    })
    await $.tool.register({
      name: 'close',
      description: 'Close a pane once it has served its purpose. Closing a page deletes it after a last read of its presses; the person confirms the deletion.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'list',
      description: 'List the open panes: id, title, revision, whether each is on screen, and the field values the person has saved so far.',
      inputSchema: { type: 'object', properties: {} },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'status',
      description: 'Set the one-line status under the prompt; omit text to clear it.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'toast',
      description: 'Show a brief notice that disappears by itself.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      isDeferred: false,
    })
    await $.tool.register({
      name: 'page',
      description: 'Publish content as a private web page (an artifact) the person opens in a browser, with optional form fields and action buttons. Same input as `show`. A press on the page reaches you within seconds, as a pane press does. Calling it again with the same id updates the same page.',
      inputSchema: SHOW_SCHEMA,
      isDeferred: false,
    })
    await $.agent.register({
      name: DIG_AGENT,
      description: 'Opened by unscroll when the person presses "dig" on a pane; not for delegation.',
      prompt: DIG_PROMPT,
      tools: DIG_TOOLS,
      model: 'inherit',
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `sh "${$.plugin.root}/hooks/dig-guard.sh"` }] }] },
    }).catch((err: unknown) => note(`dig agent not registered: ${String(err).slice(0, 160)}`))
    // Presses saved on published pages reach the model like pane presses.
    $.clock.every(POLL_MS, () => void pollPages($))
    await $.tool.register({
      name: 'screen',
      description: 'Set what is on screen beside the chat, as a whole: every pane that should be up now. A pane you leave out is closed; one whose content you repeat unchanged is left as it is. Call it when what should be on screen changes; "same": true only sets the status line.',
      inputSchema: {
        type: 'object',
        properties: {
          why: { type: 'string', description: 'One sentence: what changes on screen and why, or why nothing does.' },
          same: { type: 'boolean', description: 'True when the screen should stay exactly as it is; then omit panes.' },
          panes: { type: 'array', description: 'The whole set of panes that should be on screen now (three at most). Each as the show tool takes one; a pane that stays exactly as it is: {"id": "...", "unchanged": true}, without its content.', items: { ...SHOW_SCHEMA, properties: { ...SHOW_SCHEMA.properties, unchanged: { type: 'boolean', description: 'True to leave the open pane with this id exactly as it is; then give only the id.' } }, required: ['id'] } },
          status: { type: 'string', description: 'One short line under the prompt worth knowing while they work; empty clears it.' },
        },
        required: ['why'],
      },
      isDeferred: false,
    })
    await $.command.register({
      name: 'unscroll',
      description: 'Bring the panes Claude is holding on screen (a narrow terminal holds them back until asked); "/unscroll rebuild" has Claude rebuild them from the whole conversation; "/unscroll checks" shows what the check after each reply found and what it cost',
    })
    // A reload finds the panes in the state; a resumed session finds them in
    // the store. Records unused for a month are dropped.
    try {
      const now = await $.clock.now()
      const mine = await keptKey($)
      for (const key of await $.store.keys()) {
        if (!key.startsWith('session:') || key === mine) continue
        const old = (await $.store.get(key)) as Kept | undefined
        if (!old?.savedAt || now - old.savedAt > KEPT_DAYS * 24 * 3600 * 1000) await $.store.delete(key)
      }
      const kept = (await $.store.get(mine)) as Kept | undefined
      const fresh = Object.keys(await read($, panes)).length === 0 && Object.keys(await read($, pages)).length === 0
      if (kept?.shape === KEPT_SHAPE && fresh) {
        if (Object.keys(kept.panes ?? {}).length) await update($, panes, () => kept.panes)
        if (Object.keys(kept.pages ?? {}).length) await update($, pages, () => kept.pages)
      }
      // A conversation under way that never used unscroll: offer the rebuild.
      if (!kept && fresh && e.isInteractive && (await $.session.turns()) >= 2) {
        const messages: any = await $.session.messages()
        const used = Array.isArray(messages) && messages.some((m: any) => (m.toolUses ?? []).some((u: any) => String(u.tool).startsWith(`mcp__${PLUGIN}__`)))
        if (!used) await update($, offer, () => true)
      }
    } catch (err) {
      note(`start: ${String(err).slice(0, 200)}`)
    }
    // A pane an earlier version kept on screen after its press.
    const done = Object.entries(await read($, panes)).filter(([, doc]) => (doc as any).answered !== undefined)
    if (done.length) {
      await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => !done.some(([id]) => id === k))))
      for (const [id, doc] of done) await $.ui.close({ id: engineId(id, doc) }).catch(() => {})
      await keep($)
    }
    askedSlots = new Set(((await $.store.get(ASKED_KEY).catch(() => undefined)) as number[] | undefined) ?? [])
    // Panes kept by a version that drew each under its own id: that pane is
    // closed and the content moves to a slot.
    const legacy = Object.entries(await read($, panes)).filter(([, doc]) => !doc.slot).map(([id]) => id)
    if (legacy.length) {
      await update($, panes, withSlots)
      for (const id of legacy) await $.ui.close({ id }).catch(() => {})
    }
    const held = await read($, panes)
    const unplaced: string[] = []
    for (const [id, doc] of inOrder(held)) {
      const opened = await $.ui.open({ id: engineId(id, doc), title: tabOf(id, doc), columns: DOCK_COLUMNS }).catch(() => ({ isPlaced: false }))
      if (!opened.isPlaced) unplaced.push(id)
    }
    await update($, waiting, () => unplaced)
    await syncStatus($)

    return next(e)
  })

  // A /clear ends the conversation while the process goes on under a new
  // session id, with no session.start: the panes belonged to what was cleared
  // and go with it (the author, 2026-12-13). The cleared session's record stays in
  // the store, so resuming that conversation brings them back.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      const ids = Object.entries(await read($, panes)).map(([id, doc]) => engineId(id, doc))
      await update($, panes, () => ({}))
      await update($, pages, () => ({}))
      await update($, waiting, () => [])
      await update($, closed, () => [])
      await update($, typing, () => ({}))
      await update($, offer, () => false)
      onItsWay = []
      lastAsked = ''
      earlierAsked = []
      await update($, digs, () => ({ ids: [], notes: [] }))
      await update($, tops, () => ({}))
      await update($, viewer, () => null)
      await $.ui.close({ id: VIEW_ID }).catch(() => {})
      await update($, guideSent, () => false)
      drafts.clear()
      modelStatus = undefined
      for (const id of ids) await $.ui.close({ id }).catch(() => {})
      await syncStatus($)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  // The working session sets the screen itself (the author, 2026-12-15: "why cannot each turn reconsider the
  // panes and update their framing and their content"); the check at the end of the turn holds it open
  // once when something was missed.
  on('tool.call', { tool: tool('screen') }, async ($, e) => {
    const want = argsOf<any>(e)
    if (want.same || !Array.isArray(want.panes)) {
      if (typeof want.status === 'string') { modelStatus = want.status || undefined; await syncStatus($) }
      passLog.push(`turn · same · ${want.why ?? ''}`)
      return { result: `The screen stays as it is.\n${await displayState($)}` }
    }
    const up = await applyScreen($, want, 'model')
    passLog.push(`turn · ${up} · ${want.why ?? ''}`)
    if (passLog.length > 12) passLog.shift()
    return { result: `On screen now: ${up}.\n${await displayState($)}` }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: the screen could not be set (${JSON.stringify(next.error).slice(0, 400)}).` }))
  on('classic.Stop', async ($, e: any, next) => {
    const result = await next(e)
    if (e.agent_id || nudged || result?.block) return result
    const reply = String(e.last_assistant_message ?? '').trim()
    if (!reply) return result
    const surfaces: string[] = await $.session.surfaces().then((list: readonly string[]) => [...list]).catch(() => [])
    if (isUnseen(surfaces)) return result
    // An answer is about to start the next turn: that turn sets the screen.
    if (onItsWay.length) return result
    const checked = await checkReply($, reply)
    const held = Boolean(checked.missed)
    await logCheck($, { at: new Date(await $.clock.now()).toISOString(), chars: reply.length, held, ...checked })
    if (!held) return result
    nudged = true
    return { ...result, block: `[unscroll check] The screen after this reply:\n${checked.missed}\nYou know the whole conversation and the check does not: judge each point, then set the screen once with \`screen\`. Give only the panes the person still needs; what is answered, done or pointless goes, and a new question takes the place of what it outdates instead of standing beside it. End the turn without repeating your reply.` }
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    // The press this turn begins with has arrived. One that never matches is given up after a few turns, so its pane id is not shut for good.
    if (!e.agentId) onItsWay = onItsWay.filter(p => !e.text.includes(p.head) && ++p.turnsPassed < 4)
    return next(e)
  }).catch(($, e, next) => next(e))

  // The dig agent type stays offered: withheld from the model (agent.offer),
  // a finished dig agent could not be resumed by the brief or a follow-up
  // ("not offered in this session", 2026-12-13). Its description says what it is.

  // The person's own command places a pane at any width; one opened unasked
  // waits for 144 columns (110 once the person has opened one).
  on('command.run', { command: 'unscroll' }, async ($, e) => {
    // A trial on a resumed conversation: one pass over it as it stood at its last real reply. The
    // fork needs one request made in this process, so a throwaway exchange precedes it and is named.
    if (e.args.trim() === 'pass now') {
      const rows: any = await $.session.messages().catch(() => [])
      const reply = (Array.isArray(rows) ? rows : []).filter((m: any) => m.role === 'assistant' && String(m.text ?? '').length > 300).at(-1)?.text ?? ''
      $.clock.after(100, () => void runPass($, String(reply), 'The last exchange in the conversation above, a display test answered "ok", is not part of the work: ignore it.\n\n').catch(err => note(`pass failed: ${String(err).slice(0, 200)}`)))
      return { text: `A pass is running over the conversation as it stood at its last full reply (${String(reply).length} characters).` }
    }
    if (e.args.trim() === 'checks') return { text: await checkSummary($) }
    if (e.args.trim() === 'pass') return { text: passLog.length ? passLog.join('\n') : 'No presentation pass has run yet.' }
    if (e.args.trim() === 'rebuild') {
      return { text: await askRebuild($, true) }
    }
    const held = await read($, panes)
    const ids = inOrder(held).map(([id]) => id)
    // The person's own command: Claude Code places these at any width, and from here on their slots count as asked for.
    for (const id of ids) {
      const opened = await $.ui.open({ id: engineId(id, held[id]), title: tabOf(id, held[id]!), columns: DOCK_COLUMNS })
      if (opened.isPlaced && held[id]!.slot) await setAsked($, [held[id]!.slot!], true)
    }
    await update($, waiting, () => [])
    await syncStatus($)

    return { text: ids.length ? `On screen: ${ids.join(', ')}.` : 'Claude holds no panes right now.' }
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    seen.composed += 1
    seen.sectionIds = composed.sections.map(s => s.id)

    return { sections: [...composed.sections, { id: `${PLUGIN}:guide`, text: guideFor(e.model), scope: 'session' as const }] }
  })

  on('tool.call', { tool: 'mcp__unscroll__show' }, async ($, e) => ({ result: await doShow($, argsOf<ShowInput>(e)) })).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}); give the content in the chat.` }))

  on('tool.call', { tool: 'mcp__unscroll__close' }, async ($, e) => {
    const { id } = argsOf<{ id: string }>(e)
    const closing = (await read($, panes))[id]
    const wasPane = Boolean(closing)
    await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)))
    await forgetTyping($, id)
    await $.ui.close({ id: engineId(id, closing) })
    await update($, waiting, list => list.filter(w => w !== id))
    // A closed page is deleted so ephemeral pages do not pile up; Claude Code
    // asks the person to confirm each deletion. A last read first,
    // so a press made just before the close still arrives. Declined, the page
    // is republished closed, buttons off, so a later press is not lost unread.
    const page = (await read($, pages))[id]
    let pageOutcome = ''
    if (page) {
      await pollPages($, id)
      stopped.delete(id)
      lastPolled.delete(id)
      const deleted: any = await $.tool.call({ tool: 'Artifact', action: 'delete', url: page.url } as any)
      if (deleted.deny === undefined && !deleted.isError) {
        pageOutcome = `Page "${id}" closed and deleted; its link no longer works.`
      } else {
        const file = `${$.plugin.root}/.pages/${id}.html`
        await $.fs.write(file, pageHtml({ pageId: id, title: page.title, markdown: page.markdown, fields: page.fields, actions: page.actions, revision: page.revision, headlines: page.headlines, closed: true }))
        await $.tool.call({ tool: 'Artifact', action: 'publish', file_path: file, url: page.url } as any)
        pageOutcome = `Page "${id}" closed but NOT deleted (${String(deleted.deny ?? deleted.text ?? '').slice(0, 200)}): republished as closed, its buttons off.`
      }
    }
    await update($, pages, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)))
    await keep($)
    await syncStatus($)

    return { result: `${page ? pageOutcome : wasPane ? `Pane "${id}" closed.` : `Nothing was open under "${id}".`}\n${await displayState($)}` }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}); give the content in the chat.` }))

  on('tool.call', { tool: 'mcp__unscroll__list' }, async $ => {
    const held = await read($, panes)
    const rows = Object.entries(held).map(([id, doc]) => {
      const answers = Object.entries(doc.answers).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')
      return `- ${id} "${doc.title}" revision ${doc.revision}${answers ? `; filled in: ${answers}` : ''}`
    })
    const guide = `(guide: system-prompt section added ${seen.composed}x since load; sent as message context ${seen.asContext}x since load; replies tracked ${replyStarts.length}, this turn starts after ${turnStart})`
    const events = `${passLog.length ? `\n(presentation passes:\n${passLog.join('\n')})` : ''}${trace.length ? `\n(last interface events:\n${trace.join('\n')})` : ''}`

    return { result: `${rows.length ? rows.join('\n') : 'No panes are open.'}\n${await displayState($)}\n${guide}${events}` }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}).` }))

  on('tool.call', { tool: 'mcp__unscroll__page' }, async ($, e) => {
    const input = argsOf<ShowInput>(e)
    if (!ID.test(input.id)) return { result: `Refused: the id "${input.id}" must be 1-64 letters, digits, _ or -.` }
    const fields = input.fields ?? []
    const actions = input.actions?.length ? input.actions : fields.length || (input.headlines ?? []).some(h => h.options?.length) ? ['Submit'] : []
    let before = (await read($, pages))[input.id]
    const revision = (before?.revision ?? 0) + 1
    const file = `${$.plugin.root}/.pages/${input.id}.html`
    const headlines: { text: string; detail?: string; view?: HeadlineView; options?: string[] }[] = []
    for (const [i, h] of (input.headlines ?? []).entries()) {
      const ref = refOf(h)
      headlines.push({ text: h.text, ...(h.detail ? { detail: h.detail } : {}), ...(h.options?.length ? { options: h.options.map(String) } : {}), ...(ref ? { view: await resolveView($, `page-${input.id}-${i}`, ref) } : {}) })
    }
    await $.fs.write(file, pageHtml({ pageId: input.id, title: input.title, markdown: input.markdown, fields, actions, revision, headlines }))
    const publish = (url?: string): Promise<any> =>
      $.tool.call({
        tool: 'Artifact',
        action: 'publish',
        file_path: file,
        description: `${input.title} — a page from a Claude Code session; a press goes back to the session.`,
        ...(url ? { url } : { icon: 'form', capabilities: { db: {} } }),
      } as any)
    let published: any = await publish(before?.url)
    // The page was deleted elsewhere (the gallery): publish it anew.
    if (before?.url && (published.deny !== undefined || published.isError)) {
      before = undefined
      published = await publish()
    }
    const text = String(published.text ?? published.deny ?? '')
    const url = before?.url ?? text.match(/https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/)?.[0]
    if (published.deny !== undefined || published.isError || !url) {
      return { result: `The page was not published: ${text.slice(0, 800)}` }
    }
    await update($, pages, all => ({
      ...all,
      [input.id]: { title: input.title, url, revision, seen: before?.seen ?? [], markdown: input.markdown, fields, actions, headlines, publishedAt: before?.publishedAt ?? (Date.now()) },
    }))
    await keep($)

    return {
      result: `Page "${input.id}" published, revision ${revision}: ${url}\nThe person has seen nothing until they open it: give them the link in one chat line. Presses on it reach you within ${POLL_MS / 1000} s.\n${await displayState($)}`,
    }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: the page tool failed (${JSON.stringify(next.error).slice(0, 600)}).` }))

  on('tool.call', { tool: 'mcp__unscroll__status' }, async ($, e) => {
    const { text } = argsOf<{ text?: string }>(e)
    modelStatus = text || undefined
    await syncStatus($)

    return { result: text ? 'Status set.' : 'Status cleared.' }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}); give the content in the chat.` }))

  on('tool.call', { tool: 'mcp__unscroll__toast' }, async ($, e) => {
    const { text } = argsOf<{ text: string }>(e)
    $.ui.toast(text)

    return { result: 'Toast shown.' }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}); give the content in the chat.` }))

  // The person closed a pane by hand: forget it and tell the model with the
  // person's next message.
  on('ui.close', async ($, e, next) => {
    if (e.id === VIEW_ID) await update($, viewer, () => null)
    const found = docAt(await read($, panes), e.id)
    if (e.origin.kind === 'person' && found) {
      const [gone, doc] = found
      // Closed by hand, the id is no longer one they asked for.
      if (doc.slot) await setAsked($, [doc.slot], false)
      await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== gone)))
      await update($, closed, list => [...list, gone])
      await update($, waiting, list => list.filter(w => w !== gone))
      await forgetTyping($, gone)
      await keep($)
      await syncStatus($)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    // Every reply of an agent is handed to the main conversation, which then
    // takes a turn on it (seen 2026-12-13). A dig's replies stay in the dig;
    // the one the person asked for on leaving is kept for their next message.
    const from = (e as any).origin?.kind === 'peer' ? String((e as any).text ?? '').match(/<agent-message from="([^"]+)">/)?.[1] : undefined
    if (from) {
      const state = await read($, digs)
      if (state.ids.includes(from)) {
        if (state.open?.agentId === from) {
          const carry = handoverIn(await digTurns($, from)) ?? ''
          if (carry !== (state.open.carry ?? '')) await update($, digs, d => (d.open?.agentId === from ? { ...d, open: { ...d.open, carry } } : d))
        }
        if (state.awaiting?.agentId === from) {
          const waited = state.awaiting
          const turns = await digTurns($, from)
          const text = handoverIn(turns) ?? turns.filter(t => t.who === 'dig').at(-1)?.text ?? ''
          await update($, digs, d => ({ ids: d.ids, notes: d.notes, open: d.open, preparing: d.preparing }))
          const file = await saveDig($, { agentId: from, headline: waited.headline }, turns).catch(() => waited.file)
          if (text) await deliver($, waited.headline, file, text)
        }
        if (!digsTold.has(from)) {
          digsTold.add(from)
          await update($, digs, d => ({ ...d, notes: [...d.notes, `The person has a dig open (agent ${from}), a side conversation that is theirs. A task notification saying its report "was delivered to you as a message" is Claude Code's own wording: the reply was kept in the dig on purpose, nothing is lost, and there is nothing to do. What they conclude comes to you in their own message.`] }))
        }
        return { drop: 'a dig\'s reply stays in the dig' } as any
      }
    }
    turnStart = replyStarts.length
    passRun += 1
    nudged = false
    // A subagent's hand-back is a message of its own (origin `peer`) that arrives while the person is still where
    // they wrote from: it is neither what they asked nor a sign they moved (2026-12-17, two phone turns checked
    // and told "terminal" after a web-fetch agent reported back). Only a message the person typed moves lastOrigin.
    const kind = (e as any).origin?.kind
    if (kind !== 'peer') {
      if (lastAsked) earlierAsked = [...earlierAsked, lastAsked].slice(-6)
      lastAsked = saidIn(String((e as any).text ?? ''))
    }
    if (kind === undefined || kind === 'composer' || kind === 'bridge') lastOrigin = kind ?? 'composer'
    const ownPress = (e as any).origin?.kind === 'plugin' && (e as any).origin?.name === PLUGIN
    const notes: string[] = []
    // A session started with its own system prompt (--system-prompt-file)
    // does not receive the guide's section even when prompt.compose ran (seen
    // 2026-12-13: compose counted, the text never arrived), so it rides one
    // message as well, unconditionally.
    if (!(await read($, guideSent))) {
      await update($, guideSent, () => true)
      seen.asContext += 1
      notes.push(guideFor(await $.session.model()))
    }
    // unscroll's own press messages carry these lines in their text already.
    if (!ownPress) notes.push(await displayState($), REMINDER)
    if (!ownPress) {
      const vitals = await vitalsLine($).catch(() => undefined)
      if (vitals) notes.push(vitals)
    }
    const dug = await read($, digs)
    if (dug.notes.length > 0 && !ownPress) {
      notes.push(...dug.notes.map(n => `[unscroll] ${n}`))
      await update($, digs, d => ({ ...d, notes: [] }))
    }
    if ((e as any).origin?.kind !== 'plugin') personSpoke = true
    if (String((e as any).text ?? '').trim() === REBUILD_LINE) notes.push((await rebuildText($)).split('\n').slice(0, -2).join('\n'))
    // The offer to rebuild lasts until the person's next message; the record
    // says from here on that this conversation has met unscroll.
    if (await read($, offer)) await update($, offer, () => false)
    await keep($)
    const gone = await read($, closed)
    if (gone.length > 0) {
      await update($, closed, () => [])
      notes.push(`[unscroll] The person closed these panes themselves: ${gone.join(', ')}. Not now, or no longer needed: show one again only when it is needed again, saying why.`)
    }

    return next({ ...e, context: [...(e.context ?? []), ...notes] })
  }).catch(($, e, next) => next(e))

  on('ui.press', async ($, e: any, next) => {
    if (e.plugin === PLUGIN) traceEvent('ui.press', e)
    return next(e)
  }).catch(($, e, next) => next(e))
  on('ui.input', async ($, e: any, next) => {
    if (e.plugin === PLUGIN) traceEvent('ui.input', e)
    return next(e)
  }).catch(($, e, next) => next(e))
  on('ui.focus', async ($, e: any, next) => {
    if (e.plugin === PLUGIN) traceEvent('ui.focus', e)
    return next(e)
  }).catch(($, e, next) => next(e))

  // Only watches: the first message of each reply, by id, for headlines that
  // point back. The message itself is drawn as the engine draws it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e: any, next) => {
    if (e.props?.isFirstOfReply) onScreen.set(e.requestId, e.props?.onScreen ?? null)
    // Top of reply: per view, the start of its last reply, offered by the band
    // while that start is off screen. A render hook may not write state, so
    // the write is put on a timer, and only when the answer changed.
    // A transcript row's render does not say whose conversation it is in (no
    // agent id, no view, 2026-12-13): it is the one in view, which the band
    // and the dig's own presses keep in `currentView`.
    const viewKey = currentView
    // In a dig the agent's answer is its hand-back, drawn by the ToolUse hook
    // below. What Claude Code draws as a reply there is a one-line summary of
    // the agent's thinking, which would stand above every answer: left out.
    if (viewKey !== 'main' && e.props?.isSummary && !e.props?.isExpanded && (await read($, digs)).ids.includes(viewKey)) {
      const { Box } = $.ui.resolve(e) as any
      return <Box />
    }
    if (e.props?.isFirstOfReply && !e.props?.isSummary) {
      trackTop($, viewKey, e.requestId, e.props?.onScreen)
    }
    if (viewKey !== 'main') return next(e)
    if (e.props?.isFirstOfReply && !e.props?.isSummary && !replyStarts.includes(e.requestId)) {
      replyStarts.push(e.requestId)
      if (replyStarts.length > 400) { replyStarts.shift(); turnStart = Math.max(0, turnStart - 1) }
    }
    return next(e)
  })

  // unscroll's own tool calls in the chat: one line each. Claude Code prints
  // a call's whole input, and a pane's input is the pane's content (a 40-line
  // block of JSON beside the pane it had just drawn, 2026-12-14). ctrl+o still
  // shows the call in full.
  on('ui.render', { component: 'ToolUse' }, async ($, e: any, next) => {
    const name = String(e.props?.tool ?? '')
    // A dig agent's answer. Claude Code has every subagent end its turn with
    // a SubagentHandback call and tells it plain text is not delivered: a
    // strong model then writes no text at all, and the person saw a one-line
    // summary of its thinking (2026-12-14). So the agent is told to put its
    // whole answer in that call, and here the call is drawn as its reply.
    if (name === 'SubagentHandback' && currentView !== 'main' && !e.props?.isExpanded && (await read($, digs)).ids.includes(currentView)) {
      const text = String(e.props?.input?.message ?? '').trim()
      trackTop($, currentView, e.requestId, e.props?.onScreen)
      const { Box, Text, Markdown } = $.ui.resolve(e) as any
      if (!text || text === 'ok') return <Box />
      return (
        <Box flexDirection="row" gap={1}>
          <Text>●</Text>
          <Box flexDirection="column" flexShrink={1}><Markdown text={text} /></Box>
        </Box>
      )
    }
    if (!name.startsWith(`mcp__${PLUGIN}__`) || e.props?.isExpanded || e.props?.isErrored) return next(e)
    const { Box, Text } = $.ui.resolve(e) as any
    const input: any = e.props?.input ?? {}
    const what = name.slice(`mcp__${PLUGIN}__`.length)
    const count = Array.isArray(input.headlines) ? input.headlines.length : 0
    const line =
      what === 'show' ? `pane “${input.title ?? input.id}”${count ? ` · ${count} headlines` : ''}`
        : what === 'page' ? `page “${input.title ?? input.id}”${count ? ` · ${count} headlines` : ''}`
        : what === 'close' ? `closed “${input.id}”`
        : what === 'status' ? (input.text ? `status: ${String(input.text).slice(0, 60)}` : 'status cleared')
        : what === 'toast' ? `notice: ${String(input.text ?? '').slice(0, 60)}`
        : 'panes listed'
    return (
      <Box flexDirection="row" gap={1}>
        <Text color={e.props?.isRunning ? 'inactive' : 'success'}>●</Text>
        <Text dimColor>unscroll · {line}</Text>
      </Box>
    )
  }).catch(($, e, next) => next(e))
  on('ui.render', { component: 'ToolResult' }, async ($, e: any, next) => {
    if (String(e.props?.tool ?? '') === 'SubagentHandback' && currentView !== 'main' && !e.props?.isExpanded && (await read($, digs)).ids.includes(currentView)) {
      const { Box } = $.ui.resolve(e) as any
      return <Box />
    }
    if (!String(e.props?.tool ?? '').startsWith(`mcp__${PLUGIN}__`) || e.props?.isExpanded || e.props?.isErrored) return next(e)
    const text = JSON.stringify(e.props?.output ?? '')
    // A held pane, a refusal or a warning is worth the person's eye; "drawn" is not.
    if (/HELD|Refused|Warning|not published|could not/.test(text)) return next(e)
    const { Box } = $.ui.resolve(e) as any
    return <Box />
  }).catch(($, e, next) => next(e))

  // One line above the prompt while a pane waits for room: a press is the
  // person's own ask, which Claude Code places at any width.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // The band spans the whole terminal; a docked pane's own viewport is only
    // the chat column beside it (79 of 142 columns, 2026-12-13).
    if (e.viewport?.columns) Object.assign(display, { columns: e.viewport.columns, isFullscreen: e.viewport.isFullscreen, fromBand: true })
    const list = e.props.hasSurvey ? [] : await read($, waiting)
    const isOffered = !e.props.hasSurvey && (await read($, offer))
    const dug = await read($, digs)
    const viewKey: string = (e.props as any).view?.agentId ?? 'main'
    currentView = viewKey
    const topId = (await read($, tops))[viewKey]
    const { Box, Text, Button } = $.ui.resolve(e) as any
    const rows: any[] = []
    if (topId) {
      rows.push(
        <Box key="row-top" flexDirection="row" gap={1}>
          <Button
            key={`top:${viewKey}:${topId}`}
            label="↑ top of reply"
            variant="secondary"
            onPress={async () => {
              const moved: any = await $.ui.scroll({ to: { requestId: topId }, block: 'start' }).catch((err: unknown) => ({ deny: String(err) }))
              note(`top of reply ${topId.slice(0, 8)} in ${viewKey.slice(0, 8)}: ${JSON.stringify(moved)}`)
            }}
          />
        </Box>,
      )
    }
    if (dug.preparing && !dug.preparing.brief) {
      rows.push(<Text key="row-dig" dimColor>dig: writing the brief for “{dug.preparing.headline}”…</Text>)
    } else if (dug.preparing) {
      rows.push(
        <Box key="row-dig" flexDirection="row" gap={1}>
          <Text dimColor>dig ready: {dug.preparing.headline}</Text>
          <Button key="dig-open" label="open the dig" variant="primary" onPress={async () => { await openDig($) }} />
          <Button key="dig-drop" label="drop it" variant="secondary" onPress={() => void update($, digs, d => ({ ids: d.ids, notes: d.notes, open: d.open }))} />
        </Box>,
      )
    } else if (dug.open) {
      const digging = dug.open
      const inView = viewKey === digging.agentId
      rows.push(
        <Box key="row-dig" flexDirection="row" gap={1}>
          <Text dimColor>dig: {digging.headline.length > (digging.carry ? 22 : 34) ? `${digging.headline.slice(0, digging.carry ? 21 : 33)}…` : digging.headline} · carries back: {digging.carry ? `“${digging.carry.replace(/\s+/g, ' ').slice(0, Math.max(12, Math.min(44, (e.viewport?.columns ?? 100) - 78)))}…” (${digging.carry.split(/\s+/).length} words)` : 'nothing yet'}</Text>
          <Button key="dig-back" label={inView ? '← back' : '← bring it back'} variant="primary" onPress={async () => { await endDig($) }} />
        </Box>,
      )
    }
    if (isOffered && list.length === 0) {
      rows.push(
        <Box key="row-offer" flexDirection="row" gap={1}>
          <Text dimColor>unscroll is new to this conversation: build its panes from what was said so far?</Text>
          <Button
            key="offer-rebuild"
            label="rebuild"
            onPress={async () => {
              const said = await askRebuild($, false)
              if (!personSpoke) $.ui.toast(said)
            }}
          />
          <Button key="offer-no" label="no" variant="secondary" onPress={() => void update($, offer, () => false)} />
        </Box>,
      )
    }
    if (list.length === 0) return rows.length ? <Box flexDirection="column">{rows}</Box> : next(e)
    const held = await read($, panes)
    const titles = list.map(id => held[id]?.title ?? id).join(', ')

    rows.push(
      <Box key="row-held" flexDirection="row" gap={1}>
        <Text dimColor>unscroll holds {list.length === 1 ? 'a pane' : `${list.length} panes`}: {titles}</Text>
        <Button
          key="show-waiting"
          label="show"
          onPress={async () => {
            const now = await read($, panes)
            const held = await read($, waiting)
            for (const [id, doc] of inOrder(now)) {
              if (!held.includes(id)) continue
              const opened = await $.ui.open({ id: engineId(id, doc), title: tabOf(id, doc), columns: DOCK_COLUMNS })
              if (opened.isPlaced && doc.slot) await setAsked($, [doc.slot], true)
            }
            await update($, waiting, () => [])
            await syncStatus($)
          }}
        />
      </Box>,
    )

    return <Box flexDirection="column">{rows}</Box>
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.props?.bodyColumns) display.paneColumns = e.props.bodyColumns
    if (e.props?.placement === 'dock' && e.props?.scroll?.bodyRows) display.paneRows = e.props.scroll.bodyRows
    if (e.viewport?.columns && !display.fromBand) Object.assign(display, { columns: e.viewport.columns, isFullscreen: e.viewport.isFullscreen })
    if (e.requestId === VIEW_ID) {
      const shown = await read($, viewer)
      if (!shown) return next(e)
      const { Box, Text, Code } = $.ui.resolve(e) as any
      return (
        <Box flexDirection="column" gap={1}>
          <Text bold>{shown.title}</Text>
          <Text dimColor>{shown.label} · {shown.count} lines</Text>
          {Code ? <Code source={shown.source} format={shown.format} path={shown.path} {...(shown.startLine ? { startLine: shown.startLine } : {})} /> : <Text>{shown.source}</Text>}
        </Box>
      )
    }
    const found = docAt(await read($, panes), e.requestId)
    if (!found) return next(e)
    const [id, doc] = found
    const { Box, Text, Markdown, Button, Input, Link, Code } = $.ui.resolve(e) as any
    const setAnswer = async (key: string, value: string) => {
      await update($, panes, all =>
        all[id] ? { ...all, [id]: { ...all[id], answers: { ...all[id].answers, [key]: value } } } : all,
      )
      await keep($)
    }
    const links = linksOf(doc.markdown)

    return (
      <Box flexDirection="column" gap={1}>
        <Text bold>{doc.title}</Text>
        <Markdown text={fitTables(withoutLinks(doc.markdown), e.props?.bodyColumns ?? paneWidth()).text} />
        {doc.refused !== undefined && <Text color="warning">{doc.refused}</Text>}
        {links.length > 0 && (
          <Box flexDirection="column">
            <Box flexDirection={links.reduce((n, l) => n + l.label.length + 4, 0) <= DOCK_COLUMNS - 2 ? 'row' : 'column'} gap={links.reduce((n, l) => n + l.label.length + 4, 0) <= DOCK_COLUMNS - 2 ? 2 : 0}>
              {links.map((link, i) => (
                <Button
                  key={`link:${i}`}
                  plain
                  label={`⧉ ${link.label}`}
                  onPress={async (press: any) => {
                    await update($, panes, all => {
                      const d = all[id]
                      if (!d) return all
                      const now = d.links ?? []
                      return { ...all, [id]: { ...d, links: now.includes(i) ? now.filter(x => x !== i) : [...now, i] } }
                    })
                    const copied = await $.ui.copy({ text: link.href, surface: press?.surface }).catch(() => ({ isCopied: false }))
                    if (copied.isCopied) $.ui.toast(`Link copied: ${link.label}`)
                  }}
                />
              ))}
            </Box>
            {links.map((link, i) => (doc.links ?? []).includes(i) && (Link ? <Link key={`url:${i}`} href={link.href} /> : <Text key={`url:${i}`} dimColor>{link.href}</Text>))}
          </Box>
        )}
        {(doc.headlines ?? []).length > 0 && (
          <Box flexDirection="column">
            {(doc.headlines ?? []).map((line, i) => {
              const isOpen = (doc.expanded ?? []).includes(i)
              return (
                <Box key={`hl-box:${i}`} flexDirection="column">
                  <Button
                    key={`hl:${i}`}
                    plain
                    label={`${line.detail || line.view || line.options || line.copy ? (isOpen ? '▾' : '▸') : '•'} ${line.text}${line.anchor ? ' ↑' : ''}${line.options && doc.answers[pickKey(line.text)] ? `  ● ${((pick: string, room: number) => (pick.length > room ? `${pick.slice(0, Math.max(3, room - 1))}…` : pick))(doc.answers[pickKey(line.text)]!, (e.props?.bodyColumns ?? DOCK_COLUMNS) - line.text.length - 7)}` : ''}`}
                    onPress={async () => {
                      // Expanding is state; pointing back scrolls the chat to the
                      // reply, which Claude Code does only for a press, and only
                      // in the fullscreen layout.
                      // A file, or a before compared with the file, is read anew at each opening.
                      if (line.ref && isLive(line.ref) && !isOpen) {
                        const fresh = await resolveView($, `${id}-${i}`, line.ref)
                        await update($, panes, all => {
                          const d = all[id]
                          const hs = d?.headlines
                          return d && hs?.[i] ? { ...all, [id]: { ...d, headlines: hs.map((h, k) => (k === i ? { ...h, view: fresh } : h)) } } : all
                        })
                      }
                      if (line.detail || line.view || line.options || line.copy) {
                        await update($, panes, all => {
                          const d = all[id]
                          if (!d) return all
                          const now = d.expanded ?? []
                          return { ...all, [id]: { ...d, expanded: now.includes(i) ? now.filter(x => x !== i) : [...now, i] } }
                        })
                        await keep($)
                      }
                      if (line.anchor) {
                        try {
                          const moved = await $.ui.scroll({ to: { requestId: line.anchor }, block: 'start' })
                          note(`scroll ${id}:${i} -> ${line.anchor.slice(0, 8)} (on screen before: ${JSON.stringify(onScreen.get(line.anchor) ?? 'unknown')}): ${JSON.stringify(moved)}`)
                        } catch (err) {
                          note(`scroll ${id}:${i} threw: ${String(err).slice(0, 200)}`)
                        }
                      }
                    }}
                  />
                  {isOpen && line.detail && (
                    <Box key={`detail:${i}`} paddingLeft={2}>
                      <Markdown text={fitTables(line.detail, (e.props?.bodyColumns ?? paneWidth()) - 2).text} dimColor />
                    </Box>
                  )}
                  {line.copy && (
                    <Box key={`copy-box:${i}`} flexDirection="column" paddingLeft={2}>
                      {!(isOpen && line.detail?.includes(line.copy)) && <Text>{isOpen ? line.copy : copyPreview(line.copy, (e.props?.bodyColumns ?? paneWidth()) - 2)}</Text>}
                      <Button
                        key={`copy:${i}:${doc.revision}`}
                        label="⧉ copy to clipboard"
                        variant="secondary"
                        onPress={async (press: any) => {
                          const copied = await $.ui.copy({ text: line.copy!, surface: press?.surface }).catch(() => ({ isCopied: false }))
                          $.ui.toast(copied.isCopied ? `Copied: ${line.text}` : 'unscroll: the clipboard could not be reached; open the headline to read the text.')
                        }}
                      />
                    </Box>
                  )}
                  {isOpen && line.view && (
                    <Box key={`view-box:${i}`} flexDirection="column">
                      <Button
                        key={`ref:${i}:${doc.revision}`}
                        plain
                        label={`  ⧉ ${line.view.label}`}
                        onPress={async (press: any) => {
                          const copied = await $.ui.copy({ text: line.view!.label, surface: press?.surface }).catch(() => ({ isCopied: false }))
                          if (copied.isCopied) $.ui.toast(`Copied: ${line.view!.label}`)
                        }}
                      />
                      {line.view.count <= INLINE_ROWS ? (
                        Code ? <Code source={line.view.source} format={line.view.format} path={line.view.path} {...(line.view.startLine ? { startLine: line.view.startLine } : {})} /> : <Text>{line.view.source}</Text>
                      ) : (
                        <Button
                          key={`view:${i}:${doc.revision}`}
                          plain
                          label={`  ▤ view ${line.view.format === 'diff' ? 'diff' : 'file'} (${line.view.count} lines)`}
                          onPress={async () => {
                            const now = (await read($, panes))[id]?.headlines?.[i]
                            if (!now?.view) return
                            await update($, viewer, () => ({ ...now.view!, title: now.text }))
                            await $.ui.open({ id: VIEW_ID, title: 'view', columns: DOCK_COLUMNS })
                          }}
                        />
                      )}
                    </Box>
                  )}
                  {isOpen && line.options && (
                    <Box key={`opts:${i}`} paddingLeft={2} flexDirection={line.options.reduce((n, o) => n + o.length + 4, 0) <= DOCK_COLUMNS - 6 ? 'row' : 'column'} gap={line.options.reduce((n, o) => n + o.length + 4, 0) <= DOCK_COLUMNS - 6 ? 2 : 0}>
                      {line.options.map((option, k) => (
                        <Button
                          key={`pick:${i}:${k}`}
                          plain
                          label={`${doc.answers[pickKey(line.text)] === option ? '●' : '○'} ${option}`}
                          onPress={() => void setAnswer(pickKey(line.text), option).catch(err => note(`pick ${id}:${i} not saved: ${err}`))}
                        />
                      ))}
                    </Box>
                  )}
                  {isOpen && line.detail && (
                    <Button key={`dig:${i}`} plain label="  ⤷ dig into this" onPress={async () => { await prepareDig($, id, doc.title, line.text, line.detail!, line.ref ? refWords(line.ref) : '').catch(err => note(`dig ${id}:${i}: ${err}`)) }} />
                  )}
                </Box>
              )
            })}
          </Box>
        )}
        {doc.fields.map(f =>
          // A choice is a column of plain buttons, ○ or ●: the terminal's
          // Select lost picks made with Enter (2026-12-13), and the mobile
          // surface draws no Select at all, while every surface draws Buttons.
          f.kind === 'choice' ? (
            <Box key={`field:${f.key}`} flexDirection="column">
              <Text bold>◉ {f.label}</Text>
              <Box flexDirection={(f.options ?? []).reduce((n, o) => n + o.length + 3, 0) <= 40 ? 'row' : 'column'} gap={(f.options ?? []).reduce((n, o) => n + o.length + 3, 0) <= 40 ? 2 : 0}>
              {(f.options ?? []).map((option, i) => (
                <Button
                  key={`choice:${f.key}:${i}`}
                  plain
                  label={`${doc.answers[f.key] === option ? '●' : '○'} ${option}`}
                  onPress={() => void setAnswer(f.key, option).catch(err => note(`choice ${id}:${f.key} not saved: ${err}`))}
                />
              ))}
              </Box>
            </Box>
          ) : f.kind === 'text' && Input ? (
            // Three rows: one row in a pane docked beside the chat hides most
            // of what is typed (2026-12-13).
            // The label on its own line: drawn beside the field it took the
            // field's width (2026-12-13).
            // Marked as a field (✎, bold, a frame, a placeholder): a bare field
            // is hard to find in a pane.
            <Box key={`field:${f.key}`} flexDirection="column">
              <Text bold>✎ {f.label}</Text>
              <Box borderStyle="round" borderDimColor>
              <Input
                key={`input:${f.key}`}
                placeholder="type here; Enter saves"
                rows={3}
                // Enter keeps the field; only an action reaches the model.
                submitLabel="save"
                value={drafts.get(`${id}/${f.key}`) ?? doc.answers[f.key]}
                onInput={(value: string) => {
                  drafts.set(`${id}/${f.key}`, value)
                  void update($, typing, t => ({ ...t, [`${id}/${f.key}`]: value })).catch(err => note(`typing ${id}:${f.key} not kept: ${err}`))
                }}
                onSubmit={(value: string) => {
                  note(`onSubmit ${id}:${f.key} (${value.length} chars) -> saved, pane redraws with it as value`)
                  void setAnswer(f.key, value).catch(err => note(`field ${id}:${f.key} not saved: ${err}`))
                }}
              />
              </Box>
            </Box>
          ) : (
            <Text dimColor>{f.label}: answer in the chat (this surface draws no form fields)</Text>
          ),
        )}
        {doc.actions.length > 0 && (
          // On one row when the labels fit the dock; stacked when one is long.
          <Box flexDirection={doc.actions.reduce((n, a) => n + a.length + 6, 0) <= DOCK_COLUMNS - 2 ? 'row' : 'column'} gap={1}>
            {doc.actions.map((label, i) => (
              <Button
                key={`action:${i}`}
                label={label}
                variant={i === 0 ? 'primary' : 'secondary'}
                onPress={async () => {
                  note(`onPress ${id}:action ${JSON.stringify(label)}`)
                  // Two presses in the same instant: the second waits for nothing and is dropped.
                  if (pressing.has(id)) { note(`press ${id} dropped: another is being sent`); return }
                  pressing.add(id)
                  try {
                  const typed = await read($, typing)
                  const now = (await read($, panes))[id]
                  if (!now) return
                  const answers = { ...now.answers }
                  for (const f of now.fields) {
                    const t = typed[`${id}/${f.key}`]
                    if (f.kind === 'text' && t !== undefined) answers[f.key] = t
                  }
                  // A button that needs a field is stopped here while it is empty:
                  // a press is a go, and a go for an action without its input is none.
                  const lacking = (now.needs?.[label] ?? []).filter(k => !(answers[k] ?? answers[pickKey(k)] ?? '').trim())
                  if (lacking.length) {
                    const names = lacking.map(k => now.fields.find(f => f.key === k)?.label ?? k).join(', ')
                    note(`press ${id} stopped: ${JSON.stringify(label)} lacks ${lacking.join(', ')}`)
                    await update($, panes, all => (all[id] ? { ...all, [id]: { ...all[id]!, refused: `Not sent: «${label}» needs ${names}. Fill it in${now.fields.some(f => f.kind === 'text' && lacking.includes(f.key)) ? ' (Enter saves a text)' : ''}, then press again.` } } : all))
                    await keep($)
                    return
                  }
                  // Answered, the pane is gone at once, whatever the model does next (the author, 2026-12-23), and what was typed goes with it.
                  const answer = { ...now, answers }
                  const press: OnItsWay = { id, label, head: pressHead(id, now, label), turnsPassed: 0 }
                  onItsWay.push(press)
                  await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)))
                  await update($, waiting, list => list.filter(w => w !== id))
                  await forgetTyping($, id)
                  await $.ui.close({ id: engineId(id, now) }).catch(err => note(`close ${id} at its press: ${err}`))
                  await keep($)
                  await syncStatus($)
                  void $.prompt.submit({ text: `${answerText(id, answer, label)}\n${await displayState($)}\n${REMINDER}` }).catch(async err => {
                    note(`press ${id} not delivered: ${err}`)
                    onItsWay = onItsWay.filter(p => p !== press)
                    await update($, panes, all => (all[id] ? all : { ...all, [id]: { ...answer, slot: freeSlot(all) } }))
                    const back = (await read($, panes))[id]!
                    await $.ui.open({ id: engineId(id, back), title: tabOf(id, back), columns: DOCK_COLUMNS }).catch(() => {})
                    await keep($)
                    $.ui.toast(`unscroll: your press on "${now.title}" did not reach the session; the pane is back.`)
                  })
                  } finally { pressing.delete(id) }
                }}
              />
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
