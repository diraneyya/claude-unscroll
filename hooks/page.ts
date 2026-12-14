// The one tested page an unscroll `page` call publishes: the same body,
// fields and actions as a pane, drawn in the browser. Each press is saved to
// the artifact's own database (collection `presses`); the mod reads it back
// and starts the model's turn, as a pane press does. The model never writes
// page code: it passes data, and this template draws it.

import type { Field, HeadlineView } from '../types'

export type PageData = {
  pageId: string
  title: string
  markdown: string
  fields: Field[]
  actions: string[]
  revision: number
  headlines?: { text: string; detail?: string; view?: HeadlineView; options?: string[] }[]
  /** Republished on close: the session no longer reads presses. */
  closed?: boolean
}

// JSON inside a <script> stays JSON; only `<` must not end the element early.
const embed = (data: PageData) => JSON.stringify(data).replace(/</g, '\\u003c')

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export const pageHtml = (data: PageData) => `<title>${escapeHtml(data.title)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">
<style>
/* One column, the question first: a form someone answers in a minute, on a phone or a laptop. */
:root {
  --bg: #f6f7f5; --surface: #ffffff; --fg: #1d2421; --muted: #5d6963; --line: #d5dbd7;
  --accent: #1f6b57; --accent-fg: #ffffff; --chosen: #e3efe9; --ok: #1f6b57; --warn: #8a4b12;
  --add: #dff3e4; --del: #fbe3e1; --hunk: #eef1ef;
  --sans: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #121614; --surface: #1a201d; --fg: #e4ebe7; --muted: #98a59e; --line: #2e3833;
  --accent: #5fbf9f; --accent-fg: #0d1210; --chosen: #22302a; --ok: #5fbf9f; --warn: #e0a467;
  --add: #17362a; --del: #40201f; --hunk: #222a26; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #121614; --surface: #1a201d; --fg: #e4ebe7; --muted: #98a59e; --line: #2e3833;
  --accent: #5fbf9f; --accent-fg: #0d1210; --chosen: #22302a; --ok: #5fbf9f; --warn: #e0a467;
  --add: #17362a; --del: #40201f; --hunk: #222a26; color-scheme: dark }
body { background: var(--bg); color: var(--fg); font: 15px/1.55 var(--sans); }
main { max-width: 40rem; margin: 0 auto; padding-block: 28px 40px;
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px));
  display: flex; flex-direction: column; gap: 22px; }
.eyebrow { font: 500 12px/1 var(--mono); letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
h1 { font-size: 1.45rem; line-height: 1.25; margin: 6px 0 0; text-wrap: balance; font-weight: 600; }
.body { min-width: 0; overflow-wrap: anywhere; }
.body > :first-child { margin-top: 0; } .body > :last-child { margin-bottom: 0; }
.body pre { overflow-x: auto; background: var(--surface); border: 1px solid var(--line); padding: 10px 12px; border-radius: 6px; font: 13px/1.5 var(--mono); }
.body code { font-family: var(--mono); font-size: .92em; }
.body table { border-collapse: collapse; display: block; overflow-x: auto; }
.body th, .body td { border: 1px solid var(--line); padding: 4px 8px; text-align: left; }
.body a { color: var(--accent); }
form { display: flex; flex-direction: column; gap: 18px; }
fieldset { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
legend, label.q { font-weight: 600; padding: 0; margin-bottom: 8px; }
.options { display: flex; flex-wrap: wrap; gap: 8px; }
.option { font: inherit; color: var(--fg); background: var(--surface); border: 1px solid var(--line); border-radius: 999px;
  padding: 7px 14px; cursor: pointer; text-align: left; }
.option[aria-pressed="true"] { background: var(--chosen); border-color: var(--accent); }
.option::before { content: "○ "; color: var(--muted); }
.option[aria-pressed="true"]::before { content: "● "; color: var(--accent); }
textarea { font: inherit; color: var(--fg); background: var(--surface); border: 1px solid var(--line); border-radius: 8px;
  padding: 10px 12px; min-height: 5.5em; resize: vertical; width: 100%; box-sizing: border-box; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; padding-top: 4px; border-top: 1px solid var(--line); padding-block: 16px 0; }
.action { font: 600 15px/1.2 var(--sans); border-radius: 8px; padding: 11px 18px; cursor: pointer;
  background: var(--surface); color: var(--fg); border: 1px solid var(--line); }
.action.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.action:disabled { opacity: .55; cursor: default; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.status { font: 13px/1.45 var(--mono); color: var(--muted); min-height: 1.45em; }
.status.ok { color: var(--ok); } .status.warn { color: var(--warn); }
.foot { font: 12px/1.4 var(--mono); color: var(--muted); }
.headlines { display: flex; flex-direction: column; gap: 6px; }
.headlines details, .headlines .plain { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; }
.headlines summary { cursor: pointer; font-weight: 500; }
.headlines details p { margin: 8px 0 0; color: var(--muted); }
/* A headline's file or change: its own scroller, so a long line never widens the page. */
.view-label { margin: 10px 0 4px; font: 12px/1.4 var(--mono); color: var(--muted); overflow-wrap: anywhere; }
.view { margin: 0; overflow-x: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 8px 0; font: 12px/1.5 var(--mono); }
.view span { display: block; white-space: pre; padding: 0 10px; min-width: max-content; }
.view .add { background: var(--add); } .view .del { background: var(--del); } .view .hunk { background: var(--hunk); color: var(--muted); }
.view .no { color: var(--muted); user-select: none; }
</style>
<script type="application/json" id="unscroll-data">${embed(data)}</script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/dompurify@3.5.0/dist/purify.min.js"></script>
<main>
  <header>
    <div class="eyebrow">For your Claude Code session</div>
    <h1 id="title"></h1>
  </header>
  <div class="body" id="body"></div>
  <div class="headlines" id="headlines"></div>
  <form id="form" novalidate></form>
  <div class="status" id="status" role="status" aria-live="polite"></div>
  <div class="foot" id="foot"></div>
</main>
<script>
(() => {
  const data = JSON.parse(document.getElementById('unscroll-data').textContent)
  const answers = {}
  const $ = id => document.getElementById(id)
  $('title').textContent = data.title
  $('foot').textContent = data.closed
    ? 'Revision ' + data.revision + ' · closed'
    : 'Revision ' + data.revision + ' · a press reaches the session within a few seconds'

  const body = $('body')
  if (window.marked && window.DOMPurify) {
    body.innerHTML = DOMPurify.sanitize(marked.parse(data.markdown), { FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select'] })
  } else {
    body.textContent = data.markdown
  }

  const list = $('headlines')
  for (const h of data.headlines || []) {
    if (h.detail || h.view || h.options) {
      const d = document.createElement('details')
      const sum = document.createElement('summary')
      sum.textContent = h.text
      d.append(sum)
      if (h.detail) {
        const p = document.createElement('p')
        p.textContent = h.detail
        d.append(p)
      }
      if (h.options) {
        const row = document.createElement('div')
        row.className = 'options'; row.style.marginTop = '10px'
        for (const option of h.options) {
          const b = document.createElement('button')
          b.type = 'button'; b.className = 'option'; b.textContent = option
          b.setAttribute('aria-pressed', 'false')
          b.addEventListener('click', () => {
            answers[h.text] = option
            sum.textContent = h.text + '  ●  ' + option
            for (const other of row.children) other.setAttribute('aria-pressed', String(other === b))
          })
          row.append(b)
        }
        d.append(row)
      }
      if (h.view) {
        const label = document.createElement('div')
        label.className = 'view-label'
        label.textContent = h.view.label + ' · ' + h.view.count + ' lines'
        const pre = document.createElement('pre')
        pre.className = 'view'
        const lines = h.view.source.split('\\n')
        const width = String((h.view.startLine || 1) + lines.length).length
        lines.forEach((line, i) => {
          const row = document.createElement('span')
          if (h.view.format === 'diff') {
            row.className = line.startsWith('@@') ? 'hunk' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : ''
            row.textContent = line || ' '
          } else {
            const no = document.createElement('span')
            no.className = 'no'; no.style.display = 'inline'; no.style.padding = '0'
            no.textContent = String((h.view.startLine || 1) + i).padStart(width) + '  '
            row.append(no, line || ' ')
          }
          pre.append(row)
        })
        d.append(label, pre)
      }
      list.append(d)
    } else {
      const div = document.createElement('div')
      div.className = 'plain'
      div.textContent = h.text
      list.append(div)
    }
  }
  if (!list.children.length) list.hidden = true

  const form = $('form')
  form.addEventListener('submit', e => e.preventDefault())
  for (const f of data.fields) {
    if (f.kind === 'choice') {
      const set = document.createElement('fieldset')
      const legend = document.createElement('legend')
      legend.textContent = f.label
      set.append(legend)
      const row = document.createElement('div')
      row.className = 'options'
      for (const [i, option] of (f.options || []).entries()) {
        const b = document.createElement('button')
        b.type = 'button'; b.className = 'option'; b.id = 'opt-' + f.key + '-' + i
        b.textContent = option
        b.setAttribute('aria-pressed', 'false')
        b.addEventListener('click', () => {
          answers[f.key] = option
          for (const other of row.children) other.setAttribute('aria-pressed', String(other === b))
        })
        row.append(b)
      }
      set.append(row)
      form.append(set)
    } else {
      const wrap = document.createElement('div')
      const label = document.createElement('label')
      label.className = 'q'; label.htmlFor = 'txt-' + f.key; label.textContent = f.label
      const area = document.createElement('textarea')
      area.id = 'txt-' + f.key
      area.placeholder = 'Type here'
      area.addEventListener('input', () => { answers[f.key] = area.value })
      wrap.append(label, area)
      wrap.style.display = 'flex'; wrap.style.flexDirection = 'column'
      form.append(wrap)
    }
  }
  const actions = data.actions.length ? data.actions : (data.fields.length || (data.headlines || []).some(h => h.options) ? ['Submit'] : [])
  if (actions.length) {
    const row = document.createElement('div')
    row.className = 'actions'
    actions.forEach((label, i) => {
      const b = document.createElement('button')
      b.type = 'button'; b.id = 'action-' + i
      b.className = 'action' + (i === 0 ? ' primary' : '')
      b.textContent = label
      b.addEventListener('click', () => send(label, row))
      row.append(b)
    })
    form.append(row)
  }

  if (data.closed) {
    for (const el of form.querySelectorAll('button, textarea')) el.disabled = true
  }
  const status = (text, kind) => { const s = $('status'); s.textContent = text; s.className = 'status' + (kind ? ' ' + kind : '') }
  let db = null
  if (data.closed) status('Closed: the session no longer reads this page. Answer in the session instead.', 'warn')
  const dbReady = window.claude && window.claude.use ? window.claude.use('db').then(d => { db = d }).catch(() => {}) : Promise.resolve()

  async function send(label, row) {
    for (const b of row.querySelectorAll('button')) b.disabled = true
    status('Sending…')
    await dbReady
    if (!db) {
      status('This page cannot reach the session from here. Answer in the session instead.', 'warn')
      for (const b of row.querySelectorAll('button')) b.disabled = false
      return
    }
    try {
      await db.collection('presses').add({ action: label, answers: { ...answers }, revision: data.revision, at: Date.now() })
      status('Sent: “' + label + '”. Claude answers in your session.', 'ok')
    } catch (err) {
      status('Not sent: ' + (err && err.message ? err.message : 'the save failed') + '. Press again, or answer in the session.', 'warn')
    }
    for (const b of row.querySelectorAll('button')) b.disabled = false
  }
})()
</script>
`
