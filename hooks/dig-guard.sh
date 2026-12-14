#!/bin/sh
# The shell guard of a dig agent (hooks/register.tsx registers it as the agent
# type's own PreToolUse hook on Bash). A dig reads only: of the shell it may
# run one git reading command, with nothing chained, piped or redirected.
# It gets the tool call as JSON on stdin; exit 2 refuses the call and hands
# the text on stderr to the agent. Anything it cannot read as such a command
# is refused.
input=$(cat)
command=$(printf '%s' "$input" | tr '\n' ' ' | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(\([^"\\]\|\\.\)*\)".*/\1/p')
refuse() { echo "A dig reads only: of the shell, one git reading command (diff, show, log, status, blame, ls-files), nothing chained, piped or redirected. $1" >&2; exit 2; }
[ -n "$command" ] || refuse "The command could not be read."
# "git -C <dir> ..." only names the directory: judged as "git ...".
case "$command" in
  "git -C "*) rest=${command#git -C }; command="git ${rest#* }" ;;
esac
case "$command" in
  *\;*|*\&*|*\|*|*\>*|*\<*|*\$*|*\`*|*\\*) refuse "Refused: a character that chains, pipes, redirects or expands." ;;
esac
case "$command" in
  *--output*|*--ext-diff*|*--textconv*|*--exec*|*" -o "*|*" -c "*) refuse "Refused: an option that writes or runs something." ;;
esac
case "$command" in
  "git diff"|"git diff "*|"git show"|"git show "*|"git log"|"git log "*|"git status"|"git status "*|"git blame "*|"git ls-files"|"git ls-files "*) exit 0 ;;
esac
refuse "Refused: not one of those commands."
