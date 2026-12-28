---
name: ui-review-board
description: Shows UI changes as before/after screenshots on a local review board, where the user takes, skips or sends back each one, marks requests on the pictures, then applies those choices. Use when the user wants to review, compare or pick UI changes visually ("before/after", "讓我逐項選", "UI review", "介面檢查", "做 A/B 版讓我挑"), or asks for a round of UI improvements they want to approve one by one. Not for a written critique with no pictures.
license: MIT
compatibility: Requires Node.js 22+, git, and Chrome, Edge or Chromium. Tested on macOS.
---

# UI review board

The user judges pictures, one change at a time. You make the changes, take the pictures, and act on
what they choose. Needs Node 22+ and Chrome, Edge or Chromium; nothing to install.

`SKILL` below is this file's folder. `REVIEW` is a new folder for this review outside the project:
`~/.cache/ui-review/<name>`, or another that is kept when the machine restarts. Not a temporary
folder, even where that is the only place a sandbox lets you write without asking: the review's
worktrees, its notes and the user's choices are in it. `<name>` is the name the user asked for,
or a short one you choose, such as `shop-checkout`. Make the folder before the worktrees, in two
steps:

```sh
mkdir -p ~/.cache/ui-review       # the parent folder, which may not exist yet
mkdir ~/.cache/ui-review/<name>   # no -p, so that an existing folder makes it fail
```

If the second says that the folder exists, and you did not make it in this session, an earlier
review has that name: leave that folder untouched, choose another name, and tell the user which
if the name was theirs. If you did make it, in a step that then failed further on, carry on in
it and run only what failed.

Other reviews may be running at the same time, in this repository too, so share nothing with them:
no fixed ports, and no branch, ref or folder without `<name>` in it.

Another session may have to finish this review or clean up after it, so keep `REVIEW/notes.md`
current. Its first lines say where the review stands and what is left to do: change them as that
changes, rather than adding below. Then the user's branch and base commit, your worktrees, and
whatever cost you a failed command, such as where `node` is.

To take over a review, find its folder with `git worktree list` and read the notes. Only one
session may work on a review at a time: unless the user has said that the earlier one is gone, ask
before you change anything. Then:

```sh
node SKILL/scripts/detach.mjs --list REVIEW/logs   # each server: running or not, and how it was started
node SKILL/scripts/board.mjs status REVIEW         # what the user has chosen so far
```

"running" can be trusted: a program that was since given the same id does not count. "cannot
tell" means a sandbox kept the script from asking: run it again outside the sandbox. Start again
any server that is not running, with the command and in the folder shown. Its address may have
changed: read it from the log, then correct `review.json`, or give the user the board's new URL.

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

- If the user's checkout has uncommitted changes, tell them and carry on: the review begins at the
  last commit and will not show them.
- Never work in the user's checkout. Add two worktrees at the base commit, both detached:
  `REVIEW/before`, which stays as it is, and `REVIEW/after`, where you work.
- A new worktree has no installed packages, and none of the untracked files the app needs, such as
  `.env` (`git status --ignored` in the user's checkout lists them). Install, and copy those.
- One commit per item, each made directly on the base commit rather than on the previous item
  (detach at the base again first), so that skipping one never drags another along. Its message
  ends up in the user's history, so write it as this project writes them. Keep a ref to each:
  `git update-ref refs/ui-review/<name>/<id> <commit>`.
- Run the project's checks, such as typecheck and lint, on every commit alone and on all of them
  cherry-picked together; where items are alternatives, once with each.
- A cherry-pick that conflicts means two items change the same or neighbouring lines. If the
  page can have both changes, resolve it so that it does, then
  `git -c core.editor=true cherry-pick --continue` (without that setting it may wait for an
  editor). If it cannot, they are alternatives: give them the same `oneOf`, and
  `git cherry-pick --skip` this one. Each item's own commit stays on the base alone.
- Start a dev server in each worktree, on a port that is free, with
  `node SKILL/scripts/detach.mjs REVIEW/logs/after.log <command>` run in that worktree. It keeps
  the server up after your turn ends, which later rounds need, and records it next to the log, so
  that any session can list it, stop it or start it again. Only the command is recorded: give the
  port and other settings there (`env PORT=5392 npm run dev`), not in your shell's environment.
  Read the address from the log once it is there: a server whose port is taken may move to
  another, and the pictures would then be of someone else's page.

To compare options A and B, make one item per option with the same "before", list them next to
each other, and give them all the same `oneOf` name, so that only one can be taken.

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
      "summary": "What changed, in one sentence. Cost: what taking it costs.",
      "commit": "<sha>",
      "path": "/settings",
      "clip": "#settings-form",
      "steps": [{ "click": "#advanced" }, { "wait": ".panel" }]
    }
  ]
}
```

- `lang`: the board's own language, `zh-…` or `en`. Write titles and summaries in the user's language.
- `group`: a heading in the list, for items next to each other. `kind`: one word shown with the item, such as `Fix`.
- `clip`: CSS selector to crop to (`pad` adds a margin, 16 by default). Without it, the visible window.
  `fullPage: true` takes the whole page.
- `steps`, in order: `click`, `hover`, `focus`, `scroll` (selector or y), `wait` (selector or ms),
  `type` (text), `key` (`"Escape"`, `"Backspace"`, `"ArrowDown"`, or one character), `eval` (JavaScript).
- `oneOf`: any name shared by items that are alternatives, e.g. `"oneOf": "favicon"`. Taking one skips the others.
- Also per item: `viewport`, `colorScheme` (`"dark"`), `localStorage` (object; values that are not
  strings are stored as JSON), `settle` (ms).
- `before` / `after` objects on an item override any of these for one side, e.g. when a selector changed.

Order items by importance. The user reads each `summary` at a glance, beside the pictures, so
keep it to two short sentences. The first says what changed. The second begins with "Cost:", in
the user's language, and says what the user gives up by taking it. If they give up nothing,
leave the second out.

## 3. Take the pictures

```sh
node SKILL/scripts/capture.mjs REVIEW --side before
# for each item, with the "after" worktree checked out at that item's commit alone:
node SKILL/scripts/capture.mjs REVIEW --side after --only <id>
```

Then **open the images in `REVIEW/shots/` and look at them.** Check that the change is visible, that
nothing is cut off, and that both sides show the same state. Fix any `FAIL`, `SAME`, `page error` or
`note` line first.

Look at the page with all the items together too, once with each alternative: changes can
combine without a conflict and still spoil each other, which no check finds. If they do, change
an item so that they do not and it still works alone, or make them alternatives. To picture
that page, or anything else that is not an item, check it out in `REVIEW/after` and give
`capture.mjs` another folder with a `review.json` of its own, such as `REVIEW/final`. That file
is written like the main one, but needs no more than `after` and `items` with an `id` and a
`title` each. Run it with `--side after`, or it tries to take a "before" as well. The pictures
are in `REVIEW/final/shots/`.

## 4. Hand over the board

```sh
node SKILL/scripts/detach.mjs REVIEW/logs/board.log node SKILL/scripts/board.mjs serve REVIEW   # the URL is in the log
node SKILL/scripts/board.mjs wait REVIEW   # exits with the choices once they are sent
```

Give the user the URL; it works only on this machine, and only while the board runs. Tell them
they can click or drag on a picture to mark a spot and write what they want there. Run `wait` in
the background only if you know that your harness starts you again when a background command
ends after your turn is over. If you do not know that, it does not: ask the user to tell you when
they have sent, then run `board.mjs status REVIEW`. Never make or guess a choice for them.

## 5. Act on the choices

- `needs-work`: check out its commit in `REVIEW/after`, change it as the note and marks say, and
  amend. Take its "after" picture again and look at it. Update its ref, its `commit` and, where
  they no longer fit, its `title` and `summary`. Last, add 1 to its `round` (an item without one
  is at round 1, so give it 2): that clears the old choice and marks and shows what was asked, so
  the new picture has to be there first.
- `take`: once nothing needs work, cherry-pick the taken commits onto the review branch: a new
  branch `ui-review/<name>` at the base commit, checked out in `REVIEW/after`. Resolve a conflict
  as in section 1. Run the project's checks on the branch, and look at the page with the taken
  items together (section 3): each change has to be there as its picture showed it. If two
  taken items cannot both be, ask the user which.
- `skip`: leave it out.
- One of a `oneOf` set taken and another `needs-work`: revise that one first and let the user compare again.
- `null`: not decided. Ask; do not treat it as a take or a skip.

`marks` are requests about one place each. **Open every picture listed in `marked`**: it is the
screenshot with the numbered marks drawn on it. `side` says which picture was marked, and `x`, `y`,
`w`, `h` are CSS pixels from its top left corner (`w` and `h` are 0 for a point). A mark may ask for
something unrelated to the item; then make it a new item rather than widening this one.

A note or mark on a taken item is a request too: revise it as for `needs-work`. On a skipped item,
ask if it is unclear whether it is a reason or a request. When you report back, answer each
request by its item and number. If you revised or added any item, the board has a new round once
`review.json` has every new `round` and item. Only then wait again, as in section 4: before
that, `wait` would end at once with the choices sent earlier. Tell the user to reload the board
(the address is the same unless the board had to be started again). Their other choices are kept
and can still change, and nothing counts until they send again.

Merging into the user's own branch needs their go-ahead. If that branch has moved since the base
commit, rebase the review branch onto it first, then run the checks and look at the page with
everything together; ask if the rebase conflicts. Uncommitted changes there are the user's to
commit or put aside. The merge is the one thing you do in their checkout: a fast-forward, once it
is clean and on that branch.

When the review is over, stop the servers (`node SKILL/scripts/detach.mjs --stop REVIEW/logs`) and
remove what you made: the worktrees, the review branch and the refs under `refs/ui-review/<name>/`.
`git worktree remove` takes ignored files with it, such as the `.env` you copied and the installed
packages, so leave those there. If it refuses, something else in the worktree is changed or new:
look at what before you force it. Leave the rest of `REVIEW` as the record, with its notes saying
that it is over, and tell the user where it is.
