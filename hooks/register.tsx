import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Field, Headline, PaneDoc, PageDoc } from '../types'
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
  shape: 'guide-sent-6',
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
const display = { columns: 0, isFullscreen: false as boolean | undefined, fromBand: false, paneColumns: 0 }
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
Nothing goes to a pane on its first appearance: write the plan, the draft, the question in the chat. Promote it the moment it is revised, questioned or referred back to, or when a question of yours goes one turn unanswered: that is the proof it must stay in view. Promote the current version only. From then on the pane is its only home: the chat gets one line per change ("Draft to Sam: second paragraph shortened"), never the text again.

## Questions go into one pane
Once a question has gone a turn unanswered (the promotion rule), put it in a single pane with the id \`asks\`, one headline each, never a pane per question. Add a question to it; remove it once answered; close \`asks\` when it is empty.

## What the person can see
A \`[unscroll display]\` line comes with each of the person's messages and each unscroll tool result: the terminal width, and for each pane whether it is drawn and shown, a background tab, or held. Only what is drawn and shown counts as said. When a new pane would be held, add the item to a pane that is already drawn (usually \`asks\`) instead; if there is none, use the pane anyway and say in one chat line how to see it (press "show" above the prompt or type /unscroll).

## Closing
Close a pane as soon as it has served its purpose: answered, sent, agreed, superseded, or from a topic the conversation has left. A pane is for what the person needs in view, never for your own bookkeeping. When the person closes a pane you are told; do not put it straight back, but show it again if it is needed again later, saying why.

## Answers
A pane can carry fields (a choice, a text box) and action buttons. A press reaches you as a message from unscroll with the label and every field's value: treat it as the person's reply. **A press is the person's go for exactly what its label says**, so a button for anything outside the conversation names the action and its target in full ("Send to Sam on Slack", never "OK"); act on it without asking again.`

const LAYER2 = `## Headlines and explainers
Keep pane content short. A pane may carry \`headlines\`: one line each (under 40 characters), with an optional \`detail\` the person expands by pressing it, and \`anchor: "previous-reply"\` when the full point was made in your previous chat reply, so the press also scrolls the chat back to it. Use headlines for options ("A: rent the van", detail: what it costs and why), for the items of \`asks\`, and for a plan's steps; keep the full text in the chat or in the detail, not in the pane body.

## One pane per kind
Group by kind, not by item: \`asks\` (open questions), \`drafts\` (messages being written, one headline each when there are several), \`decisions\` (what was settled and is still referred to). unscroll refuses a fourth open pane after one warning, and warns past about twelve rows in one pane: fold the item into an existing pane, turn it into headlines, or publish a page.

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
const guideFor = (model: string) => [BASE, LAYER2, LAYER3].slice(0, layersFor(model)).join('\n\n')

const ID = /^[A-Za-z0-9_-]{1,64}$/

const SHOW_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'The pane\'s id, named by its content (letters, digits, _ and -; up to 64). An open id is replaced.' },
    title: { type: 'string', description: 'A short title saying what is inside.' },
    markdown: { type: 'string', description: 'The pane\'s body, in Markdown.' },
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
    headlines: {
      type: 'array',
      description: 'Optional one-line items (under 40 characters) the person expands by pressing: options, open questions, steps. Keep the pane body short and put the substance here or in the chat.',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          detail: { type: 'string', description: 'Shown when the person expands the headline.' },
          anchor: { type: 'string', enum: ['previous-reply'], description: 'The full point is in your previous chat reply: the press also scrolls the chat back to it.' },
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
  id: string; title: string; markdown: string; fields?: Field[]; actions?: string[]
  headlines?: { text: string; detail?: string; anchor?: 'previous-reply' }[]
}

// The chat's replies as drawn, in order: the first message of each reply, by
// its message id (a render's requestId). The turn boundary says which reply
// is "previous". Module memory: a reload or resume forgets it, and a headline
// then expands without scrolling.
const replyStarts: string[] = []
let turnStart = 0
// Which rows of each reply-start the viewport shows, for the trace.
const onScreen = new Map<string, unknown>()

// The pane budget: a fourth pane is warned once, then refused; a body past
// about twelve rows is warned.
const PANE_BUDGET = 3
const ROW_BUDGET = 12
const DOCK_COLUMNS = 48
let budgetWarnings = 0
const rowsOf = (input: ShowInput) =>
  input.markdown.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / (DOCK_COLUMNS - 2))), 0) +
  (input.fields ?? []).reduce((n, f) => n + 1 + (f.kind === 'text' ? 4 : (f.options ?? []).length), 0) +
  (input.headlines ?? []).length +
  ((input.actions ?? []).length ? 1 : 0)

// What the model last set on the status line, which a pane summary never overwrites.
let modelStatus: string | undefined

// What is actually on the person's screen, for the model: only a pane that is
// drawn and is the shown tab counts as communicated.
const displayState = async ($: any) => {
  const held = await read($, panes)
  const engine = new Map<string, any>((await $.ui.panes()).map((p: any) => [p.id, p]))
  const rows = Object.entries(held).map(([id, doc]) => {
    const p = engine.get(id)
    const where = !p?.isPlaced ? 'HELD, not drawn: the person cannot see it' : p.isShown ? 'drawn and shown' : 'drawn, but a background tab'
    return `${id} (${doc.title}): ${where}`
  })
  // Beside a docked pane, every site's viewport is only the chat column (108
  // of 157, 2026-12-13): the terminal is that column plus the dock and its edge.
  const docked = display.isFullscreen !== false && [...engine.values()].some((p: any) => p.isPlaced)
  const columns = docked && display.paneColumns ? display.columns + display.paneColumns + 3 : display.columns
  const width = columns ? `${docked ? 'about ' : ''}${columns} columns${display.isFullscreen === false ? ', not fullscreen' : ''}` : 'width not yet reported'
  const next = columns >= NEW_PANE_COLUMNS ? 'would be drawn' : 'would be HELD until the person presses "show" above the prompt, types /unscroll or widens the terminal'
  return `[unscroll display] Terminal: ${width}. A new pane ${next}. Panes: ${rows.length ? rows.join('; ') : 'none'}.`
}

// The status line says what waits for the person, and how to see it.
const syncStatus = async ($: any) => {
  const list = await read($, waiting)
  const held = await read($, panes)
  const summary = Object.entries(held).map(([id, doc]) => (doc.headlines?.length ? `${id} ${doc.headlines.length}` : id)).join(' · ')
  $.ui.status(
    list.length
      ? `unscroll: ${list.length === 1 ? 'a pane waits' : `${list.length} panes wait`} for room. Press "show" above the prompt, type /unscroll, or widen the terminal to ${NEW_PANE_COLUMNS} columns.`
      : modelStatus ?? (summary ? `unscroll: ${summary}` : undefined),
  )
}

// The rule restated where the choice is made: the guide arrives once, and a
// model with it far back in its context still answered in the chat what
// belonged in a pane.
const REMINDER = `[unscroll rule] Promote to a pane only what was questioned, revised or left unanswered; questions go into the one \`asks\` pane; close what is answered; only what is drawn and shown counts.`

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

const answerText = (id: string, doc: PaneDoc, action: string) => {
  const values = doc.fields.map(f => `- ${f.label} (${f.key}): ${doc.answers[f.key] ?? '(left empty)'}`)
  return [
    `[unscroll] The person pressed «${action}» in the pane "${id}" (${doc.title}, revision ${doc.revision}).`,
    `First, in this turn: the pane's question is answered, so close it (${tool('close')}) or replace it with the outcome; do not leave it on the person's screen.`,
    ...(values.length ? ['Field values:', ...values] : []),
  ].join('\n')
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
    // Presses saved on published pages reach the model like pane presses.
    $.clock.every(POLL_MS, () => void pollPages($))
    await $.command.register({
      name: 'unscroll',
      description: 'Bring the panes Claude is holding on screen (a narrow terminal holds them back until asked)',
    })
    // A resumed session or a reload: draw again the panes the state holds.
    const held = await read($, panes)
    const unplaced: string[] = []
    for (const [id, doc] of Object.entries(held)) {
      const opened = await $.ui.open({ id, title: doc.title, columns: DOCK_COLUMNS }).catch(() => ({ isPlaced: false }))
      if (!opened.isPlaced) unplaced.push(id)
    }
    await update($, waiting, () => unplaced)
    await syncStatus($)

    return next(e)
  })

  // The person's own command places a pane at any width; one opened unasked
  // waits for 144 columns (110 once the person has opened one).
  on('command.run', { command: 'unscroll' }, async $ => {
    const held = await read($, panes)
    const ids = Object.keys(held)
    for (const id of ids) await $.ui.open({ id, title: held[id]!.title, columns: DOCK_COLUMNS })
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

  on('tool.call', { tool: 'mcp__unscroll__show' }, async ($, e) => {
    const input = argsOf<ShowInput>(e)
    if (!ID.test(input.id)) return { result: `Refused: the id "${input.id}" must be 1-64 letters, digits, _ or -.` }
    const fields = input.fields ?? []
    const actions = input.actions?.length ? input.actions : fields.length ? ['Submit'] : []
    const warnings: string[] = []
    const heldNow = await read($, panes)
    if (!heldNow[input.id] && Object.keys(heldNow).length >= PANE_BUDGET) {
      budgetWarnings += 1
      const open = Object.keys(heldNow).join(', ')
      if (budgetWarnings > 1) {
        return { result: `Refused: ${Object.keys(heldNow).length} panes are open (${open}), past the budget of ${PANE_BUDGET}. Fold this into one of them (as a headline of \`asks\`, \`drafts\` or \`decisions\`), close one that is done, or publish a page.` }
      }
      warnings.push(`Warning: this makes ${Object.keys(heldNow).length + 1} panes (${open}, ${input.id}); the next one past ${PANE_BUDGET} is refused. Fold items into one pane per kind.`)
    }
    const rows = rowsOf(input)
    if (rows > ROW_BUDGET) warnings.push(`Warning: about ${rows} rows; past ${ROW_BUDGET} the pane scrolls or is cut. Turn the body into headlines, or publish a page.`)
    const previous = replyStarts[turnStart - 1]
    const headlines: Headline[] = (input.headlines ?? []).map(h => ({
      text: h.text,
      ...(h.detail ? { detail: h.detail } : {}),
      ...(h.anchor === 'previous-reply' && previous ? { anchor: previous } : {}),
    }))
    let revision = 1
    await update($, panes, all => {
      const before = all[input.id]
      revision = (before?.revision ?? 0) + 1
      // Keep what the person already filled in for fields that survive.
      const answers = Object.fromEntries(
        fields.filter(f => before?.answers[f.key] !== undefined).map(f => [f.key, before!.answers[f.key]]),
      )
      return { ...all, [input.id]: { title: input.title, markdown: input.markdown, fields, actions, answers, revision, headlines } }
    })
    const opened = await $.ui.open({ id: input.id, title: input.title, columns: DOCK_COLUMNS })
    await update($, waiting, list =>
      opened.isPlaced ? list.filter(w => w !== input.id) : [...list.filter(w => w !== input.id), input.id],
    )

    await syncStatus($)

    return {
      result: `${opened.isPlaced
        ? `Pane "${input.id}" is drawn, revision ${revision}.`
        : `Pane "${input.id}" is HELD (revision ${revision}), not drawn: ${opened.reason}. The person sees a "show" button above the prompt and a status line saying so. Until it is drawn it has communicated nothing: say in one chat line what it holds and how to see it.`}${warnings.length ? `\n${warnings.join('\n')}` : ''}\n${await displayState($)}`,
    }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}); give the content in the chat.` }))

  on('tool.call', { tool: 'mcp__unscroll__close' }, async ($, e) => {
    const { id } = argsOf<{ id: string }>(e)
    const wasPane = Boolean((await read($, panes))[id])
    await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)))
    await forgetTyping($, id)
    await $.ui.close({ id })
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
    const events = trace.length ? `\n(last interface events:\n${trace.join('\n')})` : ''

    return { result: `${rows.length ? rows.join('\n') : 'No panes are open.'}\n${await displayState($)}\n${guide}${events}` }
  }).catch(($, e, next) => (next.called ? next(e) : { deny: `unscroll: this tool failed (${JSON.stringify(next.error).slice(0, 600)}).` }))

  on('tool.call', { tool: 'mcp__unscroll__page' }, async ($, e) => {
    const input = argsOf<ShowInput>(e)
    if (!ID.test(input.id)) return { result: `Refused: the id "${input.id}" must be 1-64 letters, digits, _ or -.` }
    const fields = input.fields ?? []
    const actions = input.actions?.length ? input.actions : fields.length ? ['Submit'] : []
    let before = (await read($, pages))[input.id]
    const revision = (before?.revision ?? 0) + 1
    const file = `${$.plugin.root}/.pages/${input.id}.html`
    const headlines = (input.headlines ?? []).map(h => ({ text: h.text, ...(h.detail ? { detail: h.detail } : {}) }))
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
    const held = await read($, panes)
    if (e.origin.kind === 'person' && held[e.id]) {
      await update($, panes, all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== e.id)))
      await update($, closed, list => [...list, e.id])
      await update($, waiting, list => list.filter(w => w !== e.id))
      await forgetTyping($, e.id)
      await syncStatus($)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    turnStart = replyStarts.length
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
    if (e.props?.isFirstOfReply && !e.props?.isSummary && !replyStarts.includes(e.requestId)) {
      replyStarts.push(e.requestId)
      if (replyStarts.length > 400) { replyStarts.shift(); turnStart = Math.max(0, turnStart - 1) }
    }
    return next(e)
  })

  // One line above the prompt while a pane waits for room: a press is the
  // person's own ask, which Claude Code places at any width.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // The band spans the whole terminal; a docked pane's own viewport is only
    // the chat column beside it (79 of 142 columns, 2026-12-13).
    if (e.viewport?.columns) Object.assign(display, { columns: e.viewport.columns, isFullscreen: e.viewport.isFullscreen, fromBand: true })
    const list = await read($, waiting)
    if (e.props.hasSurvey || list.length === 0) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e) as any
    const held = await read($, panes)
    const titles = list.map(id => held[id]?.title ?? id).join(', ')

    return (
      <Box flexDirection="row" gap={1}>
        <Text dimColor>unscroll holds {list.length === 1 ? 'a pane' : `${list.length} panes`}: {titles}</Text>
        <Button
          key="show-waiting"
          label="show"
          onPress={async () => {
            const now = await read($, panes)
            for (const id of await read($, waiting)) if (now[id]) await $.ui.open({ id, title: now[id]!.title, columns: DOCK_COLUMNS })
            await update($, waiting, () => [])
            await syncStatus($)
          }}
        />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.props?.bodyColumns) display.paneColumns = e.props.bodyColumns
    if (e.viewport?.columns && !display.fromBand) Object.assign(display, { columns: e.viewport.columns, isFullscreen: e.viewport.isFullscreen })
    const held = await read($, panes)
    const doc = held[e.requestId]
    if (!doc) return next(e)
    const id = e.requestId
    const { Box, Text, Markdown, Button, Input } = $.ui.resolve(e) as any
    const setAnswer = (key: string, value: string) =>
      update($, panes, all =>
        all[id] ? { ...all, [id]: { ...all[id], answers: { ...all[id].answers, [key]: value } } } : all,
      )

    return (
      <Box flexDirection="column" gap={1}>
        {doc.answered !== undefined && <Text color="success">✓ Answered: «{doc.answered}». Claude closes or updates this pane.</Text>}
        <Markdown text={doc.markdown} dimColor={doc.answered !== undefined} />
        {(doc.headlines ?? []).length > 0 && (
          <Box flexDirection="column">
            {(doc.headlines ?? []).map((line, i) => {
              const isOpen = (doc.expanded ?? []).includes(i)
              return (
                <Box key={`hl-box:${i}`} flexDirection="column">
                  <Button
                    key={`hl:${i}`}
                    plain
                    label={`${line.detail ? (isOpen ? '▾' : '▸') : '•'} ${line.text}${line.anchor ? ' ↑' : ''}`}
                    onPress={async () => {
                      // Expanding is state; pointing back scrolls the chat to the
                      // reply, which Claude Code does only for a press, and only
                      // in the fullscreen layout.
                      if (line.detail) {
                        await update($, panes, all => {
                          const d = all[id]
                          if (!d) return all
                          const now = d.expanded ?? []
                          return { ...all, [id]: { ...d, expanded: now.includes(i) ? now.filter(x => x !== i) : [...now, i] } }
                        })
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
                  {isOpen && line.detail && <Text dimColor>{`  ${line.detail}`}</Text>}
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
                  // The screen says at once that this was answered, whatever the model does next.
                  void update($, panes, all => (all[id] ? { ...all, [id]: { ...all[id]!, answered: label } } : all)).catch(err => note(`answered mark ${id}: ${err}`))
                  const typed = await read($, typing)
                  const now = (await read($, panes))[id]
                  if (!now) return
                  const answers = { ...now.answers }
                  for (const f of now.fields) {
                    const t = typed[`${id}/${f.key}`]
                    if (f.kind === 'text' && t !== undefined) answers[f.key] = t
                  }
                  void $.prompt.submit({ text: `${answerText(id, { ...now, answers }, label)}\n${await displayState($)}\n${REMINDER}` }).catch(err => {
                    note(`press ${id} not delivered: ${err}`)
                    $.ui.toast(`unscroll: your press on "${now.title}" did not reach the session; answer in the chat.`)
                  })
                }}
              />
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
