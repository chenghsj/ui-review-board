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
// A sandbox may let a process neither see nor signal what was started outside it.
const OUTSIDE = "In a sandbox, run this outside it."
/** Whether what was recorded still runs: "yes", "no", or "unknown" where this process may not ask. */
function state(record) {
  const now = began(record.id)
  // The id has passed to another program since.
  if (now && record.began && now !== record.began) return "no"
  try {
    // Its whole group is asked: a package script may have ended and left the server it started.
    process.kill(windows ? record.id : -record.id, 0)
    return "yes"
  } catch (error) {
    if (error.code !== "EPERM") return "no"
    // Something has the id and may not be signalled from here. It is known to be this one only if its start could be read.
    return now && record.began ? "yes" : "unknown"
  }
}
/** False when it may still be running: its record is then kept. */
function stop(record, name = "") {
  const now = began(record.id)
  if (now && record.began && now !== record.began) {
    console.log(`${record.id} is another program now, left alone${name}`)
    return true
  }
  try {
    // With everything it started: a package script is not the server itself.
    if (windows) execFileSync("taskkill", ["/pid", String(record.id), "/t", "/f"], { stdio: "ignore" })
    else process.kill(-record.id)
    console.log(`stopped ${record.id}${name}`)
  } catch (error) {
    if (error.code === "EPERM") {
      console.error(`${record.id} could not be stopped${name}: this process is not allowed to signal it. ${OUTSIDE}`)
      return false
    }
    console.log(`${record.id} was not running${name}`)
  }
  return true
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

const SAYS = { yes: "running", no: "not running", unknown: "cannot tell" }
const [first, ...rest] = process.argv.slice(2)
if (first === "--list" && rest.length) {
  const all = rest.flatMap(records)
  for (const record of all) {
    const now = state(record)
    if (now === "unknown") process.exitCode = 1
    console.log(`${record.log}: ${SAYS[now]}, id ${record.id}, started in ${record.cwd} with: ${record.command.join(" ")}`)
  }
  if (process.exitCode) console.error(`This process is not allowed to ask whether they run. ${OUTSIDE}`)
  if (!all.length) console.log("Nothing was started with a log there.")
} else if (first === "--stop" && rest.length) {
  for (const arg of rest) {
    if (/^\d+$/.test(arg)) {
      if (!real(Number(arg))) console.log(`${arg} is not a process this started`)
      else if (!stop({ id: Number(arg) })) process.exitCode = 1
      continue
    }
    const all = records(arg)
    for (const record of all) {
      try {
        // Kept while it may still run: it is all there is to find the process by.
        if (stop(record, ` (${record.log})`)) rmSync(record.file, { force: true })
        else process.exitCode = 1
      } catch (error) {
        console.error(`Its record could not be removed: ${error.message}`)
        process.exitCode = 1
      }
    }
    if (!all.length) console.log(`Nothing was started with a log at ${arg}`)
  }
} else if (first && !first.startsWith("--") && rest.length) {
  const log = resolve(first), old = read(recordOf(log)), was = old ? state(old) : "no"
  if (was !== "no") {
    // A second one under the same log would leave the first running with nothing to find it by.
    if (was === "yes") console.error(`${first} already has a process running (id ${old.id}). Stop it first: detach.mjs --stop ${first}`)
    else console.error(`${first} has a process recorded (id ${old.id}), and this process is not allowed to ask whether it still runs. ${OUTSIDE}`)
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
