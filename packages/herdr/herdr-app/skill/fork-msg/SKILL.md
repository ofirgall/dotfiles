---
name: fork-msg
description: Fork this chat into a new herdr-app tab and give the fork a message to start on. Use only when the user runs /fork-msg.
argument-hint: <message for the fork>
disable-model-invocation: true
allowed-tools: Bash(herdr-fork:*)
---

# /fork-msg

The user wants a copy of this conversation to go off and work on something else. This chat keeps
going as it was.

## If you are the parent (the chat where the user just typed /fork-msg)

1. Run `herdr-fork` with the user's message exactly as they wrote it, as one quoted argument:

   ```bash
   herdr-fork "$ARGUMENTS"
   ```

   With no message, run `herdr-fork` with no argument. The fork then opens and waits for the user.
2. Say in one line what it printed: the fork's session and terminal, opened as a new tab in this
   space.
3. Stop. Do not start on the fork's message yourself, and do not carry on with earlier work unless
   the user asks.

If `herdr-fork` fails (not inside herdr-app, no Claude session, or the fork never started), say what
it printed, and do not try another way to fork.

## If you are the fork

You are the fork when your history ends with this `/fork-msg` request, its `herdr-fork` call is
marked interrupted or has no result, and a new user message follows it. In that case:

- The fork has already been made. You are it. Do **not** run `herdr-fork` again, and do not treat
  the copied `/fork-msg` as something left to do.
- Work on the new message (it is the same as the `/fork-msg` text) with everything the
  conversation knew up to the fork.
