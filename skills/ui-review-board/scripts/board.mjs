#!/usr/bin/env node
// Serves the review board on this machine only, and reports the choices made on it.
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join, resolve } from "node:path"
import { choices, loadDecisions, loadReview, markedPath, rounds, saveDecisions, sides, summarize, validMarks } from "./review.mjs"

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const has = (name) => {
  const i = args.indexOf(name)
  return i >= 0 && Boolean(args.splice(i, 1))
}
const port = Number(flag("--port") ?? 0)
const timeout = Number(flag("--timeout") ?? 0)
const open = has("--open")
const [command, target] = args
if (!["serve", "wait", "status"].includes(command) || !target) {
  console.error("Usage: board.mjs serve <review-dir> [--port N] [--open]\n       board.mjs wait <review-dir> [--timeout seconds]\n       board.mjs status <review-dir>")
  process.exit(2)
}
const dir = resolve(target)
loadReview(dir)

if (command === "status") {
  console.log(JSON.stringify(summarize(dir), null, 2))
} else if (command === "wait") {
  // A send that is already there counts too, unless it was for an earlier round: see loadDecisions.
  const end = timeout ? Date.now() + timeout * 1000 : Infinity
  while (!summarize(dir).submittedAt) {
    if (Date.now() > end) {
      console.error("Timed out: the choices have not been sent yet.")
      process.exit(1)
    }
    await new Promise((done) => setTimeout(done, 1000))
  }
  console.log(JSON.stringify(summarize(dir), null, 2))
} else {
  const token = randomBytes(16).toString("hex")
  const page = join(import.meta.dirname, "../assets/board.html")
  let origin

  const server = createServer(async (request, response) => {
    const reply = (status, type, body) => {
      response.writeHead(status, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      })
      response.end(body)
    }
    const json = (status, value) => reply(status, "application/json; charset=utf-8", JSON.stringify(value))
    try {
      // The Host check stops other sites from reaching the board through DNS rebinding.
      const { pathname } = new URL(request.url, origin)
      if (`http://${request.headers.host}` !== origin || !pathname.startsWith(`/${token}/`)) return reply(404, "text/plain", "Not found")
      const path = pathname.slice(token.length + 2)

      if (request.method === "GET" && path === "") return reply(200, "text/html; charset=utf-8", readFileSync(page))
      if (request.method === "GET" && path === "data") {
        const shots = join(dir, "shots.json")
        return json(200, {
          review: loadReview(dir),
          shots: existsSync(shots) ? JSON.parse(readFileSync(shots, "utf8")) : {},
          decisions: loadDecisions(dir),
        })
      }
      if (request.method === "GET" && /^shots\/[A-Za-z0-9_-]+\.png$/.test(path) && existsSync(join(dir, path))) {
        return reply(200, "image/png", readFileSync(join(dir, path)))
      }
      const marked = path.match(/^marked\/([A-Za-z0-9_-]+)-(before|after)$/)
      if (request.method === "POST" && (path === "decide" || path === "submit" || marked)) {
        if (request.headers.origin !== origin) return json(403, { error: "Wrong origin" })
        const chunks = []
        let size = 0
        for await (const chunk of request) {
          chunks.push(chunk)
          size += chunk.length
          if (size > (marked ? 50_000_000 : 200_000)) return json(413, { error: "Too long" })
        }
        const body = Buffer.concat(chunks)
        if (marked) {
          const [, id, side] = marked
          const png = body.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
          if (!png || !loadReview(dir).items.some((item) => item.id === id)) return json(400, { error: "Bad picture" })
          mkdirSync(join(dir, "marked"), { recursive: true })
          writeFileSync(markedPath(dir, id, side), body)
          return json(200, {})
        }
        const decisions = loadDecisions(dir)
        const review = loadReview(dir)
        const sent = JSON.parse(body)
        // A page opened before the review changed shows old pictures, so what is chosen there is not about the new ones.
        const changed = () => json(409, { error: "The review has changed. Reload the board." })
        if (path === "submit") {
          if (sent.rounds && JSON.stringify(sent.rounds) !== JSON.stringify(rounds(review))) return changed()
          decisions.submittedAt = new Date().toISOString()
          decisions.submittedRounds = rounds(review)
        } else {
          const { id, choice, note, marks, round, auto, base } = sent
          const item = review.items.find((candidate) => candidate.id === id)
          if (!item || (choice !== null && !choices.includes(choice)) || typeof note !== "string" || !validMarks(marks) || ![undefined, true, false].includes(auto)) return json(400, { error: "Bad choice" })
          if (round !== undefined && round !== (item.round ?? 1)) return changed()
          const last = decisions.items[id], rev = last?.rev ?? 0
          // A page that has not seen the latest change to this item, made in another window, would undo it.
          if (base !== undefined && base !== rev) return json(409, { error: "Changed in another window", decisions })
          // auto: the board chose this, not the reviewer, so the board may take it back.
          decisions.items[id] = { choice, note, marks, ...(auto && { auto }), round: item.round ?? 1, at: new Date().toISOString(), rev: rev + 1 }
          decisions.submittedAt = null
          // A picture with the marks drawn on it stays right until the marks change. It is drawn again when the choices are sent.
          const before = last?.round === (item.round ?? 1) ? last.marks : []
          if (JSON.stringify(marks) !== JSON.stringify(before)) for (const side of sides) rmSync(markedPath(dir, id, side), { force: true })
        }
        saveDecisions(dir, decisions)
        return json(200, decisions)
      }
      reply(404, "text/plain", "Not found")
    } catch (error) {
      json(500, { error: error.message })
    }
  })

  server.on("error", (error) => {
    console.error(error.message)
    process.exit(1)
  })
  server.listen(port, "127.0.0.1", () => {
    origin = `http://127.0.0.1:${server.address().port}`
    const url = `${origin}/${token}/`
    console.log(`Review board: ${url}`)
    if (open) execFile(process.platform === "darwin" ? "open" : "xdg-open", [url], () => {})
  })
}
