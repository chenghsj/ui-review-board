# UI Review Board

The product is the skill in `skills/ui-review-board`. `npx skills add` installs that folder only, so
everything a user needs has to be inside it. `README.md` and `docs/` are for the GitHub page.

- `SKILL.md`: what the agent is told to do.
- `scripts/capture.mjs`: takes the pictures. `scripts/board.mjs`: serves the board and reports the choices.
  `scripts/review.mjs`: what both share. `scripts/detach.mjs`: keeps a server running after the agent's turn, and records it so that any session can list or stop it.
- `assets/board.html`: the whole board in one file.

## Rules

- No dependencies and no build step: Node 22 and an installed Chrome, Edge or Chromium.
- The board listens on `127.0.0.1` only, behind a random address, and uploads nothing.
- Board text exists in English and Traditional Chinese (`TEXT` in `board.html`). Change both together.
- The board is black, white and grey, with red for marks only.
- `SKILL.md` is loaded into the agent's context on every use. Keep it short.
- Several reviews can run at once, even in one repository, and a review can outlast the session that
  started it. Nothing in the skill may assume otherwise: no fixed ports, the review's name in every
  branch, ref and folder, and whatever a later session needs written down in the review's folder.
- This repository is public. Pictures and examples use the made-up shop in `docs/demo`, never a real project.

On the maintainer's machine the installed skill is a symlink to this folder, so an edit is live in
every agent before it is committed.

## Test

```sh
node docs/demo/preview.mjs
```

It runs the real scripts on the demo shop, then retakes `docs/preview-light.png` and
`docs/preview-dark.png` from the board. It must end with `Updated docs/…`. Open both pictures and look
at them. If the board did not change, undo tiny differences with `git checkout docs/*.png`.

It does not press the board's other buttons. After changing how the board behaves, also try the change
in a browser on a copy of a review, in Chrome and Safari: they differ in clicks and focus.

After changing `SKILL.md`, have an agent that has never seen it run a whole review on a throwaway
project, with you as the user: choices, a "needs work" round, the merge and the clean-up. Ask it
where the text was unclear, and check what it left behind. Reading the text again does not find
what running it does.

When the change is to a command or to the order of steps, first have a different kind of agent,
if one is at hand, read the diff and write out what it would run. A run tries one kind of agent
on one case; this shows what the wording lets another do.

## Publish

Commit and push to `main` only when the user asks. There is no release step: `npx skills add` reads
`main`. Before pushing:

1. Run the test above, and commit the previews if the board looks different.
2. Update `README.md` and `SKILL.md` if what they describe changed.
3. Search the diff for personal paths, addresses and project names.
