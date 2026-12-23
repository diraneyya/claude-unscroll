import { expect, test } from 'claude-code/testing'

import { copyPreview, fitTables, verdictOf } from './register'

const pane = (id: string) => ({
  plugin: 'unscroll',
  component: 'Pane',
  requestId: id,
  surface: 'terminal',
  props: { title: id, isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 24 }, view: {} },
} as const)

// Each hook stands for the engine beneath the mod.
const engine = (on: any, sent: string[], clock = { now: 1_000_000, turns: 1 }, opened: string[] = [], isPlaced = () => true) => {
  on('ui.open', (_: any, e: any) => { opened.push(String(e.id)); return { value: isPlaced() ? { isPlaced: true } : { isPlaced: false, reason: 'under 144 columns' } } })
  on('store.get', () => ({ value: undefined }))
  on('ui.close', () => ({ value: {} }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('session.turns', () => ({ value: clock.turns }))
  on('session.id', () => ({ value: 'test-session' }))
  on('clock.now', () => ({ value: clock.now }))
  on('store.set', () => ({ value: undefined }))
  on('prompt.submit', (_: any, e: any) => { sent.push(String(e.text)); return { text: e.text } })
  on('tool.call', () => ({ result: {} }))
  return clock
}

test('a table that fits is left alone; one that does not becomes a line per row', async () => {
  const small = '| a | b |\n|---|---|\n| 1 | 2 |'
  expect(fitTables(small, 48).text).toBe(small)
  expect(fitTables(small, 48).reflowed).toBe(0)

  const wide = ['Before the table.', '| | Before | Now |', '|---|---|---|', '| Paid to the supplier (USD) | 1,775 | 1,975 |', '| Billed to the card (EUR), roughly | 470 | 523 |', 'After.'].join('\n')
  const out = fitTables(wide, 48)
  expect(out.reflowed).toBe(1)
  expect(out.text).toBe(['Before the table.', '', '- **Paid to the supplier (USD)**', '  Before: 1,775', '  Now: 1,975', '- **Billed to the card (EUR), roughly**', '  Before: 470', '  Now: 523', '', 'After.'].join('\n'))
  expect(out.text.split('\n').every(l => l.length <= 48)).toBe(true)

  const short = fitTables('| Item | Before | Now, after the change of this month |\n|---|---|---|\n| Rent | 900 | 950 |', 48)
  expect(short.reflowed).toBe(1)
  expect(short.text).toBe('- **Rent**\n  Before: 900\n  Now, after the change of this month: 950')
  expect(fitTables('| Item | Was | Is |\n|---|---|---|\n| The monthly rent of the flat | 900 | 950 |\n| x | 1 | 2 |', 30).text).toBe('- **The monthly rent of the flat**\n  Was: 900\n  Is: 950\n- **x**: Was: 1 · Is: 2')

  const two = fitTables('| Dutch | English |\n|---|---|\n| Wij hebben uw aanvraag in goede orde ontvangen | We have received your application in good order |', 48)
  expect(two.text).toBe('- **Wij hebben uw aanvraag in goede orde ontvangen**\n  We have received your application in good order')

  const code = '```\n| a | b |\n|---|---|\n| this is not a table but a very long line of code in a fence | x |\n```'
  expect(fitTables(code, 20).text).toBe(code)
})

test('a button that needs a field is stopped while it is empty; a press is sent and the pane is gone', async ($, on) => {
  const sent: string[] = []
  engine(on, sent)
  const shown: any = await $.tool.call({
    tool: 'mcp__unscroll__show', id: 'order', title: 'The remote', markdown: 'Which way?',
    fields: [{ key: 'other', label: 'What else', kind: 'text' }],
    actions: ['Go: I order it myself', 'Something else'],
    needs: { 'Something else': ['other'] },
  } as any)
  expect(String(shown.result)).toMatch(/written this turn/)

  const ui = await $.ui.mount(pane('unscroll-1'))
  await ui.press({ key: 'action:1' })
  expect(sent.length).toBe(0)
  expect((await ui.find({ type: 'Text', text: /Not sent/ }))?.text).toMatch(/«Something else» needs What else/)

  await ui.input({ key: 'input:other', text: 'ask the shop first' })
  await ui.press({ key: 'action:1' })
  expect(sent.length).toBe(1)
  expect(sent[0]).toMatch(/pressed «Something else»/)
  expect(sent[0]).toMatch(/ask the shop first/)
  expect(await ui.find({ type: 'Text', text: /Not sent/ })).toBeUndefined()

  // Answered, the pane is gone.
  expect(await ui.find({ key: 'action:1' })).toBeUndefined()
  expect(sent[0]).toMatch(/Panes: none/)
  await ui.unmount()
})

test('screen keeps a pane named unchanged, and the display line gives its age and the pane\'s size', async ($, on) => {
  const sent: string[] = []
  const clock = engine(on, sent)
  await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'two panes', panes: [
    { id: 'long', title: 'A long pane', markdown: 'Much text.', headlines: [{ text: 'One', detail: 'd' }] },
    { id: 'small', title: 'Small', markdown: 'v1' },
  ] } as any)
  const ui = await $.ui.mount(pane('unscroll-1'))
  await ui.unmount()

  clock.turns = 15
  clock.now += 5 * 3600 * 1000
  const second: any = await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'one line changed', panes: [
    { id: 'long', unchanged: true },
    { id: 'small', title: 'Small', markdown: 'v2' },
    { id: 'absent', unchanged: true },
  ] } as any)
  const text = String(second.result)
  expect(text).toMatch(/On screen now: long, small \(no pane "absent" is open/)
  expect(text).toMatch(/long \(A long pane: One\): [^;]*, written 14 turns ago \(5 h 0 min ago\)/)
  expect(text).toMatch(/small \(Small\): [^;]*, written this turn \(0 min ago\)/)
  expect(text).toMatch(/The pane is 48 columns wide and 24 rows high\./)

  const listed = await $.ui.mount(pane('unscroll-2'))
  expect(await listed.find({ type: 'Text', text: /Small/ })).toBeDefined()
  await listed.unmount()
})

test('panes are drawn under fixed ids, and a freed one is taken again', async ($, on) => {
  const opened: string[] = []
  engine(on, [], { now: 1_000_000, turns: 1 }, opened)
  await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'two', panes: [{ id: 'walk-point', title: 'Point 1', markdown: 'a' }, { id: 'walk-progress', title: 'Progress', markdown: 'b' }] } as any)
  expect(opened).toEqual(['unscroll-1', 'unscroll-2'])
  // The first pane goes, a pane with a new name comes: it takes the freed id.
  await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'the walk closes', panes: [{ id: 'walk-progress', unchanged: true }, { id: 'walk-closing', title: 'Closed', markdown: 'c' }] } as any)
  expect(opened).toEqual(['unscroll-1', 'unscroll-2', 'unscroll-1'])
  const ui = await $.ui.mount(pane('unscroll-1'))
  expect(await ui.find({ type: 'Text', text: /Closed/ })).toBeDefined()
  await ui.unmount()
  const other = await $.ui.mount(pane('unscroll-2'))
  expect(await other.find({ type: 'Text', text: /Progress/ })).toBeDefined()
  await other.unmount()
})

test('a pane pressed while the session works is not put back until the answer has arrived', async ($, on) => {
  const sent: string[] = []
  engine(on, sent)
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  const ask = { id: 'route', title: 'Which route?', markdown: 'v1', headlines: [{ text: 'By train?', options: ['Yes', 'No'] }, { text: 'The address', copy: 'Main Street 1' }], fields: [{ key: 'notes', label: 'Notes', kind: 'text' }], actions: ['Send my answers'] }
  await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'a', panes: [ask] } as any)
  const ui = await $.ui.mount(pane('unscroll-1'))
  await ui.input({ key: 'input:notes', text: 'typed once' })
  await ui.press({ key: 'action:0' })
  await ui.unmount()
  expect(sent[0]).toMatch(/typed once/)
  expect(sent[0]).toMatch(/Left without a pick: "By train\?"/)
  expect(sent[0]).toMatch(/It also held "The address" \(a text to copy\)/)

  const early: any = await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'b', panes: [{ ...ask, markdown: 'v2' }] } as any)
  expect(String(early.result)).toMatch(/not shown: "route"/)
  expect(String(early.result)).toMatch(/Panes: none/)

  await $.turn.start({ text: sent[0]!, turnId: 't2' } as any)
  const later: any = await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'c', panes: [{ ...ask, markdown: 'v3' }] } as any)
  expect(String(later.result)).toMatch(/On screen now: route/)
  const again = await $.ui.mount(pane('unscroll-1'))
  await again.press({ key: 'action:0' })
  await again.unmount()
  expect(sent.length).toBe(2)
  expect(sent[1]).not.toMatch(/typed once/)
})

test('a text to copy is on view with its headline closed, and a change to it or to the buttons alone is drawn', async ($, on) => {
  engine(on, [])
  const show = (copy: string, action: string) => $.tool.call({ tool: 'mcp__unscroll__screen', why: 'x', panes: [{ id: 'use', title: 'To use', markdown: '', headlines: [{ text: 'Staging address', copy }], actions: [action] }] } as any)
  await show('https://staging.example', 'Go')
  let ui = await $.ui.mount(pane('unscroll-1'))
  expect(await ui.find({ type: 'Text', text: /staging\.example/ })).toBeDefined()
  await ui.unmount()
  await show('https://other.example', 'Go')
  ui = await $.ui.mount(pane('unscroll-1'))
  expect(await ui.find({ type: 'Text', text: /other\.example/ })).toBeDefined()
  await ui.unmount()
  await show('https://other.example', 'Go now')
  const listed: any = await $.tool.call({ tool: 'mcp__unscroll__list' } as any)
  expect(String(listed.result)).toMatch(/revision 3/)
  await show('https://other.example', 'Go now')
  expect(String(((await $.tool.call({ tool: 'mcp__unscroll__list' } as any)) as any).result)).toMatch(/revision 3/)

  expect(copyPreview('one\ntwo', 40)).toBe('one\ntwo')
  expect(copyPreview('a\nb\nc\nd', 40)).toBe('a\nb\nc…')
  expect(copyPreview('x'.repeat(200), 40).length).toBe(120)
})

test('the check reads the text to copy and what is visible, judges each pane, and rests while an answer is on its way', async ($, on) => {
  const sent: string[] = []
  engine(on, sent)
  const asked: string[] = []
  let answer = '{"panes":[{"id":"old","verdict":"drop","why":"Answered in the chat."},{"id":"use","verdict":"keep","why":""}],"needs":[]}'
  on('model.complete', (_: any, e: any) => { asked.push(String(e.prompt)); return { value: { isAnswered: true, text: answer } } })
  on('fs.read', () => ({ value: '' }))
  on('fs.write', () => ({ value: undefined }))
  on('classic.Stop', () => ({}))
  await $.tool.call({ tool: 'mcp__unscroll__screen', why: 'x', panes: [{ id: 'old', title: 'Old?', markdown: '', actions: ['Yes'] }, { id: 'use', title: 'To use', markdown: '', headlines: [{ text: 'Command', copy: 'make deploy' }] }] } as any)
  const stop = () => $.classic.Stop({ last_assistant_message: 'The command is on the pane.', stop_hook_active: false } as any) as any
  const held = await stop()
  expect(asked[0]).toMatch(/"textToCopy": "make deploy"/)
  expect(asked[0]).toMatch(/"visible": "NO: not drawn"/)
  expect(String(held.block)).toMatch(/- drop: "old"\. Answered in the chat\./)
  expect(String(held.block)).toMatch(/Still good: "use"/)

  const ui = await $.ui.mount(pane('unscroll-1'))
  await ui.press({ key: 'action:0' })
  await ui.unmount()
  const before = asked.length
  expect((await stop()).block).toBeUndefined()
  expect(asked.length).toBe(before)

  const screen = [{ id: 'a', title: 'Build on "v1.7"?' }, { id: 'b', title: 'Other' }]
  const of = (v: unknown, reply = '') => verdictOf(JSON.stringify(v), screen, reply)
  expect(of({ panes: [{ id: 'a', verdict: 'keep' }], needs: [] })).toBeUndefined()
  expect(of({ panes: [{ id: 'gone', verdict: 'drop' }], needs: [] })).toBeUndefined()
  expect(of({ panes: [{ id: 'a', verdict: 'merge', into: 'b', why: 'Same question.' }], needs: [] })).toBe('- merge into "b": "a". Same question.')
  expect(of({ panes: [], needs: [{ kind: 'ask', waits: false, where: 'none', quote: 'All done.', put: 'Nothing.' }] }, 'All done.')).toBeUndefined()
  // A fault that quotes nothing real is no fault.
  expect(of({ panes: [{ id: 'a', verdict: 'reword', quote: 'build on v2', why: 'x' }], needs: [{ kind: 'ask', where: 'none', quote: 'shall I?', put: 'A button.' }] }, 'All done.')).toBeUndefined()
  expect(of({ panes: [{ id: 'a', verdict: 'reword', quote: 'Build on "v1.7"', why: 'It is main now.' }], needs: [{ kind: 'ask', where: 'none', quote: 'Shall I run it?', put: 'A button in "a".' }] }, 'Done. Shall I run it?')).toBe('- reword: "a", where it says "Build on "v1.7"". It is main now.\n- missing, for "Shall I run it?": A button in "a".')
})
