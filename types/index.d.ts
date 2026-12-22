// What unscroll keeps in the session's state, so a hot reload finds the panes
// again. The state ends with the process: for a resume, panes and pages are
// also kept in the plugin's store (hooks/register.tsx, `keep`).

/** One field of a pane's form: a pick among options, or free text. */
export type Field = {
  key: string
  label: string
  kind: 'choice' | 'text'
  options?: string[]
}

/** One line of a pane that expands to its detail, and may point back to the
 *  chat message where the full point was made (`anchor`: that message's id). */
export type Headline = {
  text: string
  detail?: string
  anchor?: string
  /** For a question: the answers to pick from. The pick is in the pane's
   *  `answers` under "§" + the headline's text. */
  options?: string[]
  /** A text the person is meant to use elsewhere; a button copies it. */
  copy?: string
  /** The file or change the headline carries, as the model gave it. */
  ref?: HeadlineRef
  /** That reference made into what is drawn. */
  view?: HeadlineView
}

/** A file to show (`path`, `lines` like "26-40"), or a change: two commits and
 *  a path; a before text against the file at `path`; or before and after texts. */
export type HeadlineRef = {
  file?: { path: string; lines?: string }
  diff?: { path?: string; commits?: string; before?: string; after?: string }
}

/** Source lines from `startLine`, or unified-diff hunks; `label` is what a
 *  press copies ("path:line"), `count` the lines drawn. */
export type HeadlineView = {
  format: 'source' | 'diff'
  source: string
  startLine?: number
  path?: string
  label: string
  count: number
}

/** A pane as the model last showed it, with what the person has filled in. */
export type PaneDoc = {
  title: string
  markdown: string
  fields: Field[]
  actions: string[]
  answers: Record<string, string>
  revision: number
  headlines?: Headline[]
  /** Which headlines the person has expanded, by index. */
  expanded?: number[]
  /** Which links of the body show their address, by index. */
  links?: number[]
  /** The action last pressed on this revision; a new `show` clears it. */
  answered?: string
  /** When this revision was written (ms since the epoch), and the count of the
   *  person's prompts then: the display line says how old the pane is. */
  writtenAt?: number
  writtenTurn?: number
  /** Per button label: the field keys (or headline texts, for a pick) that
   *  must be filled in before its press is sent. */
  needs?: Record<string, string[]>
  /** Which of the mod's fixed pane ids this pane is drawn under ("unscroll-<slot>"). */
  slot?: number
  /** Why the last press was not sent (a needed field was empty); drawn in the pane. */
  refused?: string
}

/** A page published as an artifact, and the presses already reported. */
export type PageDoc = {
  title: string
  url: string
  revision: number
  seen: string[]
  /** What the page shows, kept so a close can republish it closed. */
  markdown: string
  fields: Field[]
  actions: string[]
  headlines?: { text: string; detail?: string; view?: HeadlineView; options?: string[] }[]
  /** When it was first published (ms since the epoch), for the check interval. */
  publishedAt?: number
}

/** The digs of a session: side conversations on one headline each. */
export type DigState = {
  /** Every dig agent started, by agent id: their replies stay out of the main conversation. */
  ids: string[]
  /** What the main session is told with the person's next message. */
  notes: string[]
  /** A dig whose brief is being written, or is written and waits for "open the dig"; no agent yet. */
  preparing?: { pane: string; headline: string; brief?: string }
  /** The dig in progress. */
  open?: { agentId: string; pane: string; headline: string; carry?: string }
  /** A dig the person left before it held a handover: the agent was asked for one. */
  awaiting?: { agentId: string; headline: string; file?: string }
}

declare module 'claude-code' {
  interface PluginState {
    unscroll: {
      panes: Shaped<Record<string, PaneDoc>>
      /** Panes the person closed by hand since the model last spoke. */
      closed: Shaped<string[]>
      pages: Shaped<Record<string, PageDoc>>
      /** Panes shown while there was no room; the band offers them. */
      waiting: Shaped<string[]>
      /** Text being typed into fields, by "<pane>/<field>"; never drawn from. */
      typing: Shaped<Record<string, string>>
      /** Whether the band offers to rebuild the panes from the conversation. */
      offer: Shaped<boolean>
      digs: Shaped<DigState>
      /** What the viewer pane shows: one headline's file or diff. */
      viewer: Shaped<(HeadlineView & { title: string }) | null>
      /** Per view, the last reply's start while it is off screen ('' when not). */
      tops: Shaped<Record<string, string>>
      /** Whether the guide has ridden a message as context this session. */
      guideSent: Shaped<boolean>
    }
  }
}
