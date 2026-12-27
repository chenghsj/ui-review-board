import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const sides = ["before", "after"]
export const choices = ["take", "skip", "needs-work"]

/** Reads review.json, failing on mistakes that would otherwise show up as an odd board. */
export function loadReview(dir) {
  const review = JSON.parse(readFileSync(join(dir, "review.json"), "utf8"))
  if (!Array.isArray(review.items) || !review.items.length) throw new Error("review.json needs a non-empty items array")
  const seen = new Set()
  for (const item of review.items) {
    // Not a name every object has, such as "constructor": the id is used as a key.
    if (typeof item.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(item.id) || item.id in {}) throw new Error(`Bad item id ${JSON.stringify(item.id)}: use a string of letters, digits, - and _`)
    if (seen.has(item.id)) throw new Error(`Duplicate item id ${item.id}`)
    seen.add(item.id)
    if (!item.title) throw new Error(`${item.id} needs a title`)
    if (item.oneOf && review.items.filter((other) => other.oneOf === item.oneOf).length < 2) throw new Error(`${item.id} is the only item with oneOf ${JSON.stringify(item.oneOf)}`)
  }
  return review
}

const decisionsPath = (dir) => join(dir, "decisions.json")

/** Each item's round, by id. Choices are sent for these, and count only as long as they stay the same. */
export const rounds = (review) => Object.fromEntries(review.items.map((item) => [item.id, item.round ?? 1]))

export function loadDecisions(dir) {
  const decisions = existsSync(decisionsPath(dir)) ? JSON.parse(readFileSync(decisionsPath(dir), "utf8")) : { submittedAt: null, items: {} }
  // What was sent before an item got a new round, or before one was added, says nothing about it.
  const { submittedRounds: sent } = decisions
  if (sent && Object.entries(rounds(loadReview(dir))).some(([id, round]) => sent[id] !== round)) decisions.submittedAt = null
  return decisions
}

export function saveDecisions(dir, decisions) {
  writeFileSync(`${decisionsPath(dir)}.tmp`, JSON.stringify(decisions, null, 2))
  renameSync(`${decisionsPath(dir)}.tmp`, decisionsPath(dir))
}

/** Where the picture with the user's marks drawn on it goes. */
export const markedPath = (dir, id, side) => join(dir, "marked", `${id}-${side}.png`)

/** A mark is a request about one place in a picture, in the units of the sizes in shots.json; w and h are 0 for a point. */
export const validMarks = (marks) =>
  Array.isArray(marks) && marks.length <= 100 &&
  marks.every((mark) => sides.includes(mark?.side) && typeof mark.text === "string" && ["x", "y", "w", "h"].every((key) => Number.isFinite(mark[key])))

/** Each item's choice for its current round; a choice made in an earlier round no longer counts. */
export function summarize(dir) {
  const decisions = loadDecisions(dir)
  return {
    submittedAt: decisions.submittedAt,
    items: loadReview(dir).items.map((item) => {
      const made = decisions.items[item.id]
      const current = made && made.round === (item.round ?? 1)
      const marks = ((current && made.marks) || []).map((mark, i) => ({ number: i + 1, ...mark }))
      const marked = sides.filter((side) => marks.some((mark) => mark.side === side)).map((side) => markedPath(dir, item.id, side)).filter(existsSync)
      return { id: item.id, title: item.title, commit: item.commit, choice: (current && made.choice) || null, note: (current && made.note) || "", marks, marked }
    }),
  }
}
