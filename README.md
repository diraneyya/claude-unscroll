# claude-unscroll

claude-unscroll is a way for a Claude Code session to persist information in the terminal. It makes it easier to keep hold of the important context in a long session, and to keep focus on the pending points, even in a chat.

In a long session the things you come back to scroll away: the draft being revised, the plan that changes with every follow-up, the questions waiting for your answer. unscroll gives Claude a pane beside the chat that stays on screen until it is closed. Claude puts there what you will revise, refer back to or answer, and keeps the chat for the answer to what you just asked. When something in a pane changes, the chat gets one line saying what changed.

## Answering in a pane

A pane can carry questions. A choice is a set of ○/● buttons. A text field is a box you type in. Buttons at the bottom send your answer: one press sends Claude the button's label and every field's value, as if you had typed it. The press is your reply, and your go for exactly what the label says. A button for anything outside the conversation names the action in full ("Send to Sam on Slack"), never "OK".

A pane can also hold short headlines. Press one to open its detail; one marked ↑ also scrolls the chat back to where the point was made (in Claude Code's fullscreen layout).

When a pane has served its purpose, Claude closes it. You can close any pane yourself. Claude is told, and does not put it straight back.

## Pages

When the content is too large for a pane, or you will answer away from the terminal, Claude publishes it as a private claude.ai page instead. The page has the same fields and buttons. A press reaches your session within a few seconds. Closing a page deletes it; Claude Code asks you to confirm. A page still open when the session ends is not deleted: remove it from your claude.ai gallery. Reading a page's answers uses the ArtifactData tool; if Claude Code asks you each time, allow that tool in `/permissions`.

## When the terminal is narrow

In a terminal under 144 columns, Claude Code does not draw a pane you did not ask for. unscroll then shows a **show** button above the prompt. Press it, or type `/unscroll`, to bring the pane up. Widening the terminal also works.

## Install

At the prompt of a Claude Code session:

```
/plugin install unscroll --marketplace diraneyya/claude-unscroll
```

Answer `y` to add the marketplace, then pick a scope. From a shell: `claude plugin install unscroll --marketplace diraneyya/claude-unscroll`. It needs a Claude Code version with mods (hooks modules); it was built and tested on 2.1.312. Pages need a session signed in to claude.ai.

Each of your messages carries two short lines for Claude: what is on your screen, and a one-line reminder of when to use a pane.

## Developing

```
claude --plugin-dir /path/to/claude-unscroll
```

or add the folder to `CLAUDE_CODE_PLUGIN_DIRS`. `claude plugin validate .` checks it.

## Licence

MIT, see `LICENSE`.
