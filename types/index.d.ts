// What unscroll keeps in the session's state, so a hot reload or a resume
// finds the panes again.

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
  /** The action last pressed on this revision; a new `show` clears it. */
  answered?: string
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
  headlines?: { text: string; detail?: string }[]
  /** When it was first published (ms since the epoch), for the check interval. */
  publishedAt?: number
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
      /** Whether the guide has ridden a message as context this session. */
      guideSent: Shaped<boolean>
    }
  }
}
