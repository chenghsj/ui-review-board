#!/usr/bin/env node
// Runs a command apart from the agent's own processes, so that it stays up when the turn or the
// session ends. Its output goes to a log file. Prints the process id, which --stop takes.
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, openSync } from "node:fs"
import { dirname, resolve } from "node:path"

const [first, ...rest] = process.argv.slice(2)
if (first === "--stop" && rest.length) {
  for (const id of rest.map(Number)) {
    try {
      // With everything it started: a package script is not the server itself.
      if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(id), "/t", "/f"], { stdio: "ignore" })
      else process.kill(-id)
      console.log(`stopped ${id}`)
    } catch {
      console.log(`${id} was not running`)
    }
  }
} else if (first && rest.length) {
  const log = resolve(first)
  mkdirSync(dirname(log), { recursive: true })
  const out = openSync(log, "a")
  const child = spawn(rest[0], rest.slice(1), { detached: true, stdio: ["ignore", out, out], shell: process.platform === "win32", windowsHide: true })
  child.once("error", (error) => {
    console.error(error.message)
    process.exit(1)
  })
  child.once("spawn", () => {
    // A server that cannot start, for a missing file or a bad option, says so and stops within a moment.
    const started = setTimeout(() => {
      console.log(child.pid)
      child.unref()
      process.exit(0)
    }, 500)
    child.once("exit", (code) => {
      clearTimeout(started)
      console.error(`It stopped at once (code ${code}). See ${log}`)
      process.exit(1)
    })
  })
} else {
  console.error("Usage: detach.mjs <log-file> <command> [args...]\n       detach.mjs --stop <id> [<id>...]")
  process.exit(2)
}
