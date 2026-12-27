---
name: ui-review-board
description: Shows UI changes as before/after screenshots on a local review board, where the user takes, skips or sends back each one, marks requests on the pictures, then applies those choices. Use when the user wants to review, compare or pick UI changes visually ("before/after", "讓我逐項選", "UI review", "介面檢查", "做 A/B 版讓我挑"), or asks for a round of UI improvements they want to approve one by one. Not for a written critique with no pictures.
license: MIT
compatibility: Requires Node.js 22+, git, and Chrome, Edge or Chromium. Tested on macOS.
---

# UI review board

The user judges pictures, one change at a time. You make the changes, take the pictures, and act on
what they choose. Needs Node 22+ and Chrome, Edge or Chromium; nothing to install.

`SKILL` below is this file's folder. `REVIEW` is a folder for this review, outside the project's
tracked files.

## Before proposing changes

Skip this when the user has already said exactly what to change.

1. Learn the project's own style first: its design docs, theme tokens, shared components, and how
   neighbouring pages look.
2. Then check your available skills for ones that fit, and read them before deciding what to propose:
   a design one (such as `frontend-design`) and one for the project's styling tool (such as
   `tailwindcss`). If there are none, carry on without.
3. **The project's existing style wins.** Use those skills to find problems and to judge quality, not to
   bring in a new look. Keep the project's fonts, colours, spacing and components, even where a skill
   asks for something bolder. Propose a new direction only if the user asks for one.

## 1. Make each change separable

- Work in a separate worktree on a new branch, the review branch, never in the user's checkout. Keep an
  unchanged copy running as "before".
- One commit per item, each made directly on the base commit rather than on the previous item, so
  that skipping one never drags another along. Keep a ref to each: `git update-ref refs/ui-review/<id> <commit>`.
- Typecheck and lint every commit alone, and all of them cherry-picked together (of alternatives, one at a time).
- Start both dev servers on fixed ports.

To compare options A and B, make one item per option with the same "before", and give them all the
same `oneOf` name, so that only one can be taken.

## 2. Describe the items

Write `REVIEW/review.json`:

```json
{
  "title": "Settings review",
  "lang": "zh-TW",
  "before": "http://127.0.0.1:5391",
  "after": "http://127.0.0.1:5392",
  "viewport": { "width": 1280, "height": 800 },
  "items": [
    {
      "id": "save-button",
      "group": "Settings",
      "kind": "Fix",
      "title": "Keep the save button in view",
      "summary": "What was wrong, what changed, and any cost of taking it.",
      "commit": "<sha>",
      "path": "/settings",
      "clip": "#settings-form",
      "steps": [{ "click": "#advanced" }, { "wait": ".panel" }]
    }
  ]
}
```

- `lang`: the board's own language, `zh-…` or `en`. Write titles and summaries in the user's language.
- `clip`: CSS selector to crop to (`pad` adds a margin, 16 by default). Without it, the visible window.
  `fullPage: true` takes the whole page.
- `steps`, in order: `click`, `hover`, `focus`, `scroll` (selector or y), `wait` (selector or ms),
  `type` (text), `key` (`"Escape"`, `"Backspace"`, `"ArrowDown"`, or one character), `eval` (JavaScript).
- `oneOf`: any name shared by items that are alternatives, e.g. `"oneOf": "favicon"`. Taking one skips the others.
- Also per item: `viewport`, `colorScheme` (`"dark"`), `localStorage` (object; values that are not
  strings are stored as JSON), `settle` (ms).
- `before` / `after` objects on an item override any of these for one side, e.g. when a selector changed.

Order items by importance. Say the downside in the summary; the user cannot see it in a picture.

## 3. Take the pictures

```sh
node SKILL/scripts/capture.mjs REVIEW --side before
# for each item, with the "after" worktree checked out at that item's commit alone:
node SKILL/scripts/capture.mjs REVIEW --side after --only <id>
```

Then **open the images in `REVIEW/shots/` and look at them.** Check that the change is visible, that
nothing is cut off, and that both sides show the same state. Fix any `FAIL`, `SAME`, `page error` or
`note` line first.

## 4. Hand over the board

```sh
node SKILL/scripts/board.mjs serve REVIEW --port 5390    # keep running in the background
node SKILL/scripts/board.mjs wait REVIEW                 # exits with the choices once they are sent
```

Give the user the printed URL; it works only on this machine. Tell them they can click or drag on a
picture to mark a spot and write what they want there. Run `wait` in the background if your
harness wakes you when a command ends; otherwise ask the user to tell you when they have sent, then
run `board.mjs status REVIEW`. Never make or guess a choice for them.

## 5. Act on the choices

- `take`: cherry-pick its commit onto the review branch.
- `skip`: leave it out.
- `needs-work`: change it as the note and marks say, amend its commit, update `commit`, add 1 to the item's
  `round` (starts at 1), and capture it again. The new round clears the old choice and marks, and shows what was asked.
- One of a `oneOf` set taken and another `needs-work`: revise that one first and let the user compare again.
- `null`: not decided. Ask; do not treat it as a take or a skip.

`marks` are requests about one place each. **Open every picture listed in `marked`**: it is the
screenshot with the numbered marks drawn on it. `side` says which picture was marked, and `x`, `y`,
`w`, `h` are CSS pixels from its top left corner (`w` and `h` are 0 for a point). A mark may ask for
something unrelated to the item; then make it a new item rather than widening this one.

A note or mark on a taken item is a request too. On a skipped item, ask if it is unclear whether it
is a reason or a request. When you report back, answer each request by its number. Typecheck and
lint the result. If any item went back or was added, tell the user the board has a new round and to
reload it, then wait again: what they sent before no longer counts.

Merging into the user's own branch needs their go-ahead. When the review is over, stop the servers
and remove the worktrees and `refs/ui-review/*` you made.
