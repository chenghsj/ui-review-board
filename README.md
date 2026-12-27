# UI Review Board

An agent skill for reviewing UI changes one at a time. Your coding agent makes the changes, takes before and after screenshots, and opens a board on your machine where you take, skip or send back each one. Then it applies what you chose.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img src="docs/preview-light.png" alt="The review board: a list of changes on the left, before and after screenshots side by side, and two numbered requests marked on the after picture.">
</picture>

## Install

```bash
npx skills@latest add chenghsj/ui-review-board
```

Works with Claude Code, Codex, Antigravity and other agents that read Agent Skills. It needs Node.js 22 or later and Chrome, Edge or Chromium. There are no packages to install.

## Use

Ask your agent, for example:

> Find what could be better on the settings page, and let me pick with ui-review-board.

On the board:

- **Compare** side by side, with a slider, or by flipping between the two pictures.
- **Decide** on each change: take, skip, or needs work.
- **Choose between versions** of the same change: taking one skips the others.
- **Mark a request** by clicking or dragging on a picture, then write what should change there.
- **Send** your choices when you are done. Nothing happens before that.

| Key | Action |
| --- | --- |
| <kbd>T</kbd> <kbd>S</kbd> <kbd>N</kbd> | Take, skip, needs work |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | Side by side, slider, flip |
| <kbd>Space</kbd> | Switch pictures while flipping |
| <kbd>J</kbd> <kbd>K</kbd> | Next, previous |
| <kbd>Z</kbd> | Fit, 100% |
| <kbd>M</kbd> | Write a note |

The board is in English or Traditional Chinese, and follows your light or dark theme.

## How it works

1. The agent works in a separate Git worktree and makes one commit per change, so skipping one never affects another.
2. It takes the screenshots with your installed browser, in a temporary profile.
3. You review on the board. The agent receives your choices, notes, and the screenshots with your marks drawn on them.
4. Changes you take are applied. Changes that need work are revised and come back for another round.

The agent is told to follow your project's existing style, and to ask before merging into your branch.

A review outlasts the session that began it. If that session ends, ask another agent to take over: it finds the review, restarts what has stopped, and carries on from your choices.

The board runs only on `127.0.0.1`, behind a random address, and the scripts upload nothing. Your agent does read the screenshots, so they are handled like anything else you show it.

## Limits

- It reviews web pages. It cannot take pictures of native apps.
- It is tested on macOS. On Windows, set `CHROME_PATH` to your browser.

## License

[MIT](LICENSE)
