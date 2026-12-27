# UI Review Board

The product is the skill in `skills/ui-review-board`. `npx skills add` installs that folder only, so
everything a user needs has to be inside it. `README.md` and `docs/` are for the GitHub page.

- `SKILL.md`: what the agent is told to do.
- `scripts/capture.mjs`: takes the pictures. `scripts/board.mjs`: serves the board and reports the choices.
  `scripts/review.mjs`: what both share.
- `assets/board.html`: the whole board in one file.

## Rules

- No dependencies and no build step: Node 22 and an installed Chrome, Edge or Chromium.
- The board listens on `127.0.0.1` only, behind a random address, and uploads nothing.
- Board text exists in English and Traditional Chinese (`TEXT` in `board.html`). Change both together.
- The board is black, white and grey, with red for marks only.
- `SKILL.md` is loaded into the agent's context on every use. Keep it short.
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

## Publish

Commit and push to `main` only when the user asks. There is no release step: `npx skills add` reads
`main`. Before pushing:

1. Run the test above, and commit the previews if the board looks different.
2. Update `README.md` and `SKILL.md` if what they describe changed.
3. Search the diff for personal paths, addresses and project names.
