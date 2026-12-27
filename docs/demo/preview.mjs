#!/usr/bin/env node
// Retakes docs/preview-light.png and docs/preview-dark.png: reviews the made-up shop in this
// folder, then takes pictures of that board. Uses the real scripts, so it is also a smoke test.
import { execFile, spawn } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

const here = import.meta.dirname
const scripts = join(here, "../../skills/ui-review-board/scripts")
const work = mkdtempSync(join(tmpdir(), "ui-review-demo-"))
const writeReview = (dir, review) => writeFileSync(join(dir, "review.json"), JSON.stringify(review))
const capture = async (dir) => {
  const { stdout } = await promisify(execFile)(process.execPath, [join(scripts, "capture.mjs"), dir], { timeout: 60_000 })
    .catch((error) => { throw new Error(error.stdout || error.message) })
  process.stdout.write(stdout)
  if (/page error|SAME/.test(stdout)) throw new Error("The pictures are not right, see above")
}

const shop = createServer((_, response) => {
  response.setHeader("Content-Type", "text/html; charset=utf-8")
  response.end(readFileSync(join(here, "index.html")))
})
let board
try {
  await new Promise((done) => shop.listen(0, "127.0.0.1", done))
  const url = `http://127.0.0.1:${shop.address().port}`
  writeReview(work, { ...JSON.parse(readFileSync(join(here, "review.json"), "utf8")), before: url, after: url })
  copyFileSync(join(here, "decisions.json"), join(work, "decisions.json"))
  await capture(work)

  board = spawn(process.execPath, [join(scripts, "board.mjs"), "serve", work], { stdio: ["ignore", "pipe", "inherit"] })
  const boardUrl = await new Promise((done, fail) => {
    board.stdout.on("data", (chunk) => done(String(chunk).match(/http\S+/)[0]))
    board.once("exit", () => fail(new Error("The board did not start")))
  })
  const pictures = mkdtempSync(join(work, "board-"))
  writeReview(pictures, {
    before: boardUrl,
    after: boardUrl,
    viewport: { width: 1360, height: 760 },
    items: [{
      id: "preview",
      title: "The board itself",
      path: "#swatch",
      before: { colorScheme: "light" },
      after: { colorScheme: "dark" },
      steps: [
        { click: ".asks .line:nth-child(2) .ask" },
        { wait: "#ask:focus" },
        // A blinking caret would make each run different.
        { eval: "document.getElementById('ask').style.caretColor = 'transparent'" },
      ],
    }],
  })
  await capture(pictures)
  copyFileSync(join(pictures, "shots/preview-before.png"), join(here, "../preview-light.png"))
  copyFileSync(join(pictures, "shots/preview-after.png"), join(here, "../preview-dark.png"))
  console.log("Updated docs/preview-light.png and docs/preview-dark.png")
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  board?.kill()
  shop.close()
  shop.closeAllConnections()
  rmSync(work, { recursive: true, force: true })
}
