# claude-unscroll

claude-unscroll is a way for a Claude Code session to persist information in the terminal. It makes it easier to keep hold of the important context in a long session, and to keep focus on the pending points, even in a chat.

In a long session the things you come back to scroll away: the draft being revised, the plan that changes with every follow-up, the questions waiting for your answer. unscroll gives Claude a pane beside the chat that stays on screen until it is closed. Claude puts there what you will revise, refer back to or answer, and keeps the chat for the answer to what you just asked. When something in a pane changes, the chat gets one line saying what changed.

![A contract review with unscroll: open questions in a pane, a clause as a diff, a dig into one point, and its conclusion carried back](docs/demo.gif)

## Answering in a pane

A pane can carry questions. A choice is a set of ○/● buttons. A text field is a box you type in. Buttons at the bottom send your answer: one press sends Claude the button's label and every field's value, as if you had typed it. The press is your reply, and your go for exactly what the label says. A button for anything outside the conversation names the action in full ("Send to Sam on Slack"), never "OK".

A pane can also hold short headlines. Press one to open its detail; one marked ↑ also scrolls the chat back to where the point was made (in Claude Code's fullscreen layout). A headline can carry a text you are meant to use elsewhere, such as a prompt to paste, a command or a message, with a **copy** button that puts exactly that text on your clipboard. A short one is shown in full without opening the headline, a long one by its first lines.

A button can need a field: "Something else" needs its text box filled in. Pressed with that field empty, it is not sent; the pane says what is missing. A press is sent once: the pane leaves the screen at that moment, with what you typed in it. If Claude was still working, your answer waits for the end of its turn, and the pane is not put back meanwhile. Questions of that pane you left open are named to Claude, which puts back only what still stands.

A pane is narrow. A table that does not fit its width is redrawn as one line per row, the first cell in bold and the other cells under their headings.

There are no fixed kinds of pane. Claude names the panes the conversation calls for and rewrites them when the conversation moves on.

When a pane has served its purpose, Claude closes it. You can close any pane yourself. Claude is told, and does not put it straight back.

## The check after each reply

After each of Claude's replies, a small model (Haiku, on the session's own login) reads only that reply, your last few messages and what is on screen: the panes, which of them you can see, and the open pages. It lists what the reply asks of you or gives you to use and where that stands on screen, and gives each open pane a verdict: keep, reword, drop, or merge into another. The turn is held when it finds:
- a question to you that is not on screen with a way to answer;
- something you are meant to use, such as a prompt, a command or a message, that was only referred to;
- a pane that is answered, pointless, or says what is no longer so;
- two panes asking the same thing, or a question on a pane you cannot see;
- a pane left behind: written many turns ago, and holding a time that has passed or a subject the conversation has left.

Claude is told with each of your messages how long ago each pane was written, and how wide and high the pane is. The turn is held once at most, and Claude, which knows the whole conversation, judges each point and sets the screen without repeating its reply. A rewording or a missing question counts only when the check quotes the words it rests on and they are really there. A check takes one to three seconds and reads a few thousand tokens; it never sends the conversation. `/unscroll checks` lists what it found and held in this session. It does not run when you write from the phone.

## Pages

When the content is too large for a pane, or you will answer away from the terminal, Claude publishes it as a private claude.ai page instead. The page has the same fields and buttons. A press reaches your session within a few seconds. Closing a page deletes it; Claude Code asks you to confirm. A page still open when the session ends is not deleted: remove it from your claude.ai gallery. Reading a page's answers uses the ArtifactData tool; if Claude Code asks you each time, allow that tool in `/permissions`.

## When the terminal is narrow

In a terminal under 144 columns, Claude Code does not draw a pane you did not ask for. unscroll then shows a **show** button above the prompt. Press it, or type `/unscroll`, to bring the pane up. Widening the terminal also works.

Claude Code keeps that rule per pane id, and from 110 columns it does draw a pane under an id you once opened yourself. So unscroll draws its panes under a few fixed ids (`unscroll-1`, `unscroll-2`, `unscroll-3`), whatever Claude calls them: once you have pressed **show** for one of them, later panes that take its place come up without asking, until you close that pane by hand.

## Tabs, links and what is in front

With several panes open, each tab reads the pane's id and how many headlines it holds (`asks 7`); the full title is the pane's first line. The pane that waits for your answer is kept in front. A link in a pane is a `⧉` button: a press copies the address and shows it under the button.

## Digging into one point

A headline can say only so much. Open one and press **⤷ dig into this**: unscroll has the session write a brief of that one point, and a line above the prompt then offers **open the dig**. That opens a side conversation in the chat area with a separate agent that knows the point, says in a few lines what it is about, and waits for your questions. It can read files and run git's reading commands (`diff`, `show`, `log`, `status`, `blame`, `ls-files`) and nothing else: it has no editing tools, and `hooks/dig-guard.sh` refuses any other shell command.

As soon as you reach a conclusion, or ask the agent to help you word one, it keeps a handover: a block headed "For the main session:", written in your voice and rewritten as the conversation goes on. The line above the prompt shows what the dig **carries back**. **← back** returns you to the main conversation and puts the whole handover in the prompt box as a draft, which you edit or not and send yourself. If you leave before a handover exists, the agent writes one from the conversation and it arrives in the prompt box a moment later. The dig's whole conversation is saved to a file named in the draft's first line, so the main session can read it and nothing said in a dig is lost. Each reply of the dig leaves the line "Prompt dropped by a hook" in the main chat; that is the dig's reply being kept out of it.

## Files and changes to review

A headline that is a question can carry the answers to pick from: you pick under it, the pick shows on the headline, and the pane's button sends all of them. A headline can carry a file excerpt or a change. Open the headline and it is drawn under it, with line numbers or as a coloured diff; a press on `⧉ path:line` copies that. Past ten lines a `▤ view diff` button opens it in a viewer tab that has the pane to itself. On a page the same is drawn in the browser, each in its own sideways scroller, so it reads on a phone.

Claude passes references, not pasted code: a path and lines; two commits and a path (unscroll runs `git diff` itself); a before text to compare with the file as it is when you open the headline; or, when no file holds them, the before and after texts. A dig started on such a headline is pointed at the same file or change.

## Top of reply

After a long reply you are at its bottom. While the reply's first line is out of view, a **↑ top of reply** button sits above the prompt; a press jumps there. It works in the main conversation and in a dig.

## By keyboard

`ctrl+x tab` gives unscroll the keyboard: first the line above the prompt when it holds a button, and pressed again, the pane. `Tab` moves between the elements of one of them, `Enter` presses, `Esc` returns to the prompt.

## Resuming a session, and a conversation that started without unscroll

Panes and pages are saved per session, so `claude --resume` brings them back as they were. A `/clear` takes the panes away with the conversation; resuming that conversation later brings them back.

When unscroll loads into a conversation that is already under way and never used it, one line above the prompt offers to **rebuild**: Claude rereads the whole conversation and builds the panes from it. The offer lasts until your next message. `/unscroll rebuild` does the same at any time, and also throws away panes that have gone stale. The first time in a session, the request is put in the prompt box for you to send with Enter, because Claude Code hands a newly loaded mod's tools to Claude only with a message of yours.

## Session vitals

With each of your messages unscroll gives Claude the session's vitals: how full the context window is, your plan's usage limits and when they reset, the session's age, and its usage priced at API rates. Nothing is hard-wired to them. Claude decides when one deserves your attention, by how urgent it is, and where, by the room there is: the status line, a toast, a question in the pane, or the chat.

## On the phone

The Claude phone app, reaching a session by remote control, shows the chat only: no panes, no status line, no buttons. unscroll sees that a message came in that way and tells Claude, which then says what you need in the chat or publishes a page (pages open in the phone's browser). Panes already open are there when you are back at the terminal.

## Install

At the prompt of a Claude Code session:

```
/plugin install unscroll --marketplace diraneyya/claude-unscroll
```

Answer `y` to add the marketplace, then pick a scope. From a shell: `claude plugin install unscroll --marketplace diraneyya/claude-unscroll`. It needs a Claude Code version with mods (hooks modules); it was built and tested on 2.1.312. Pages need a session signed in to claude.ai.

Each of your messages carries a few short lines for Claude: what is on your screen, a one-line reminder that the screen is Claude's to keep, and the session's vitals. After each reply, the check above runs on your login.

## Developing

```
claude --plugin-dir /path/to/claude-unscroll
```

or add the folder to `CLAUDE_CODE_PLUGIN_DIRS`. `claude plugin validate .` checks it.

## Licence

MIT, see `LICENSE`.
