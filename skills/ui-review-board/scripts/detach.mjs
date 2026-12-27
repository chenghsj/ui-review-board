#!/usr/bin/env node
// Runs a command apart from the agent's own processes, so that it stays up when the turn or the
// session ends. Its output goes to a log file, and what was started is recorded next to that file,
// so that a later session can see what runs and stop it without having been told.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

const windows = process.platform === "win32"
const USAGE = `Usage: detach.mjs <log-file> <command> [args...]    start it, and record it next to the log
       detach.mjs --list <log-file or folder>...    what was started, and whether it still runs
       detach.mjs --stop <log-file, folder or id>...`

/** When a process began. An id alone is not enough to know it by: after a restart it may be another program's. */
function began(id) {
  if (windows) return null
  try {
    // The same words whatever language and time zone the session asking has.
    const env = { ...process.env, LC_ALL: "C", TZ: "UTC" }
    return execFileSync("ps", ["-o", "lstart=", "-p", String(id)], { encoding: "utf8", env, stdio: ["ignore", "pipe", "ignore"] }).trim() || null
  } catch {
    return null
  }
}
/** False when the id has passed to another program since. */
function same({ id, began: then }) {
  const now = began(id)
  return !now || !then || now === then
}
function runs(record) {
  if (!same(record)) return false
  try {
    // Its whole group is asked: a package script may have ended and left the server it started.
    process.kill(windows ? record.id : -record.id, 0)
    return true
  } catch {
    return false
  }
}
function stop(record, name = "") {
  if (!same(record)) return console.log(`${record.id} is another program now, left alone${name}`)
  try {
    // With everything it started: a package script is not the server itself.
    if (windows) execFileSync("taskkill", ["/pid", String(record.id), "/t", "/f"], { stdio: "ignore" })
    else process.kill(-record.id)
    console.log(`stopped ${record.id}${name}`)
  } catch {
    console.log(`${record.id} was not running${name}`)
  }
}

// Below 2 a group is not one program: -1 would reach every process the user has.
const real = (id) => Number.isInteger(id) && id > 1
const recordOf = (log) => `${log}.json`
function read(file) {
  try {
    const record = JSON.parse(readFileSync(file, "utf8"))
    return real(record.id) && Array.isArray(record.command) ? { ...record, file, log: file.slice(0, -".json".length) } : null
  } catch {
    return null
  }
}
/** What a path names: the record of one log file, or of every log in a folder. */
function records(path) {
  const at = resolve(path)
  if (!existsSync(at) || !statSync(at).isDirectory()) return [read(recordOf(at))].filter(Boolean)
  return readdirSync(at).filter((name) => name.endsWith(".json")).sort().map((name) => read(join(at, name))).filter(Boolean)
}

const [first, ...rest] = process.argv.slice(2)
if (first === "--list" && rest.length) {
  const all = rest.flatMap(records)
  for (const record of all) console.log(`${record.log}: ${runs(record) ? "running" : "not running"}, id ${record.id}, started in ${record.cwd} with: ${record.command.join(" ")}`)
  if (!all.length) console.log("Nothing was started with a log there.")
} else if (first === "--stop" && rest.length) {
  for (const arg of rest) {
    if (/^\d+$/.test(arg)) {
      if (real(Number(arg))) stop({ id: Number(arg) })
      else console.log(`${arg} is not a process this started`)
      continue
    }
    const all = records(arg)
    for (const record of all) {
      stop(record, ` (${record.log})`)
      rmSync(record.file, { force: true })
    }
    if (!all.length) console.log(`Nothing was started with a log at ${arg}`)
  }
} else if (first && !first.startsWith("--") && rest.length) {
  const log = resolve(first), old = read(recordOf(log))
  if (old && runs(old)) {
    // A second one under the same log would leave the first running with nothing to find it by.
    console.error(`${first} already has a process running (id ${old.id}). Stop it first: detach.mjs --stop ${first}`)
    process.exit(1)
  }
  mkdirSync(dirname(log), { recursive: true })
  // A fresh log each time: the address is read from it, and after a restart an old one may no longer be right.
  const out = openSync(log, "w")
  const child = spawn(rest[0], rest.slice(1), { detached: true, stdio: ["ignore", out, out], shell: windows, windowsHide: true })
  child.once("error", (error) => {
    console.error(error.message)
    process.exit(1)
  })
  child.once("spawn", () => {
    // A server that cannot start, for a missing file or a bad option, says so and stops within a moment.
    const started = setTimeout(() => {
      writeFileSync(recordOf(log), JSON.stringify({ id: child.pid, began: began(child.pid), cwd: process.cwd(), command: rest }, null, 2) + "\n")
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
  console.error(USAGE)
  process.exit(2)
}
