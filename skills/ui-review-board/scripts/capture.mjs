#!/usr/bin/env node
// Takes the before/after screenshots listed in <review-dir>/review.json by driving
// an installed Chrome, Edge or Chromium over the DevTools protocol. No dependencies.
import { spawn } from "node:child_process"
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { loadReview, sides } from "./review.mjs"

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const only = flag("--only")?.split(",")
const onlySide = flag("--side")
if (!args[0] || (onlySide && !sides.includes(onlySide))) {
  console.error("Usage: capture.mjs <review-dir> [--only id,id] [--side before|after]")
  process.exit(2)
}
const dir = resolve(args[0])
const review = loadReview(dir)
const unknown = only?.filter((id) => !review.items.some((item) => item.id === id)) ?? []
if (unknown.length) {
  console.error(`No such item: ${unknown.join(", ")}`)
  process.exit(2)
}

function findBrowser() {
  const cache = process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright"
  const found = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    ...globSync(join(homedir(), cache, "chromium_headless_shell-*/*/{chrome-headless-shell,headless_shell}")),
  ].find((path) => path && existsSync(path))
  if (!found) throw new Error("No Chrome, Edge or Chromium found. Set CHROME_PATH.")
  return found
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
/** A time limit to race against; unlike sleep, it does not keep the script running once the race is won. */
const limit = (ms) => new Promise((done) => setTimeout(done, ms).unref())

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), "ui-review-"))
  const child = spawn(
    findBrowser(),
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--no-default-browser-check", "--hide-scrollbars", "--force-color-profile=srgb",
      // Several tabs are pictured at once; the ones behind must keep drawing.
      "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling", "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] }
  )
  const close = async () => {
    const gone = new Promise((done) => child.once("exit", done))
    child.kill()
    await Promise.race([gone, limit(3000)])
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  try {
    const url = await new Promise((done, fail) => {
      let log = ""
      const timer = setTimeout(() => fail(new Error(`Browser did not start.\n${log}`)), 20000)
      child.once("error", fail)
      child.once("exit", (code) => fail(new Error(`Browser exited (${code}).\n${log}`)))
      child.stderr.on("data", (chunk) => {
        log += chunk
        const match = log.match(/DevTools listening on (ws:\S+)/)
        if (match) { clearTimeout(timer); done(match[1]) }
      })
    })
    const socket = new WebSocket(url)
    await new Promise((done, fail) => {
      socket.onopen = done
      socket.onerror = () => fail(new Error("Could not connect to the browser."))
    })
    let nextId = 0
    const pending = new Map()
    const listeners = new Set()
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (!message.id) return listeners.forEach((listener) => listener(message))
      const { done, fail, method } = pending.get(message.id)
      pending.delete(message.id)
      message.error ? fail(new Error(`${method}: ${message.error.message}`)) : done(message.result)
    }
    const send = (method, params = {}, sessionId) =>
      new Promise((done, fail) => {
        const id = ++nextId
        pending.set(id, { done, fail, method })
        socket.send(JSON.stringify({ id, method, params, sessionId }))
      })
    return { send, listeners, close }
  } catch (error) {
    await close()
    throw error
  }
}

const KEYS = { Enter: 13, Tab: 9, Escape: 27, Space: 32, Backspace: 8, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 }

async function shoot(browser, item, side) {
  const shot = { ...item, ...item[side] }
  const url = new URL(shot.path ?? "", shot.url ?? review[side]).href
  const { width, height } = { width: 1280, height: 800, ...review.viewport, ...shot.viewport }
  const { browserContextId } = await browser.send("Target.createBrowserContext")
  const errors = [], notes = []
  let listener
  try {
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId })
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true })
    const send = (method, params) => browser.send(method, params, sessionId)
    let loaded
    const load = new Promise((done) => { loaded = done })
    listener = (message) => {
      if (message.sessionId !== sessionId) return
      if (message.method === "Page.loadEventFired") loaded()
      if (message.method === "Runtime.exceptionThrown") {
        const { exceptionDetails: details } = message.params
        errors.push(details.exception?.description?.split("\n")[0] ?? details.text)
      }
    }
    browser.listeners.add(listener)

    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text)
      return result.value
    }
    const until = async (expression, what, timeout = 8000) => {
      for (const end = Date.now() + timeout; Date.now() < end; await sleep(50)) if (await evaluate(expression)) return
      throw new Error(`Timed out waiting for ${what}`)
    }
    const find = (selector) => `document.querySelector(${JSON.stringify(selector)})`
    const point = async (selector) => {
      await until(`!!${find(selector)}`, selector)
      return evaluate(`(() => { const el = ${find(selector)}; el.scrollIntoView({ block: "center", behavior: "instant" });
        const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    }
    const mouse = (type, at, extra) => send("Input.dispatchMouseEvent", { type, ...at, ...extra })
    /** What the pointer was last put on. It has to be there still when the picture is taken. */
    let pointed
    const steps = {
      click: async (selector) => {
        const at = await point(selector)
        pointed = selector
        await mouse("mouseMoved", at)
        await mouse("mousePressed", at, { button: "left", clickCount: 1 })
        await mouse("mouseReleased", at, { button: "left", clickCount: 1 })
      },
      hover: async (selector) => { await mouse("mouseMoved", await point(selector)); pointed = selector },
      focus: async (selector) => { await point(selector); await evaluate(`${find(selector)}.focus({ focusVisible: true })`) },
      type: (text) => send("Input.insertText", { text }),
      key: async (key) => {
        if (!KEYS[key] && key.length !== 1) throw new Error(`Unknown key "${key}": use one character or ${Object.keys(KEYS).join(", ")}`)
        const code = KEYS[key] ? key : /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : /\d/.test(key) ? `Digit${key}` : ""
        const params = { key: key === "Space" ? " " : key, code, windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0) }
        await send("Input.dispatchKeyEvent", { type: key === "Enter" ? "keyDown" : "rawKeyDown", ...params, ...(key === "Enter" && { text: "\r" }) })
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...params })
      },
      // Scrolling on purpose takes the page away from under the pointer, as it would for a person.
      scroll: (to) => { pointed = null; return typeof to === "number" ? evaluate(`scrollTo({ top: ${to}, behavior: "instant" })`) : point(to) },
      wait: (what) => typeof what === "number" ? sleep(what) : until(`!!${find(what)}`, what),
      eval: evaluate,
    }

    await send("Page.enable")
    await send("Runtime.enable")
    await send("Emulation.setFocusEmulationEnabled", { enabled: true })
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false })
    await send("Emulation.setEmulatedMedia", { features: [
      { name: "prefers-color-scheme", value: shot.colorScheme ?? "light" },
      { name: "prefers-reduced-motion", value: "reduce" },
    ] })
    if (shot.localStorage) {
      const source = Object.entries(shot.localStorage)
        // Anything but a string is stored as JSON, which is how pages keep objects there.
        .map(([key, value]) => `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(typeof value === "string" ? value : JSON.stringify(value))})`).join(";")
      await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { ${source} } catch {}` })
    }
    const { errorText } = await send("Page.navigate", { url })
    if (errorText) throw new Error(`${url}: ${errorText}`)
    await Promise.race([load, limit(20000).then(() => { throw new Error(`${url} did not finish loading`) })])
    // Client-rendered pages paint after load.
    await until("document.body && document.body.innerText.trim().length > 0 || !!document.querySelector('canvas,img,svg')", "page content")

    const settle = `(async () => {
      const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      await frames()
      await document.fonts.ready
      const inView = [...document.images].filter((img) => { const r = img.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight })
      await Promise.race([Promise.all(inView.map((img) => img.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 5000))])
      await frames()
    })()`
    // A font that arrives after a scroll would move the page away from where the step put it.
    await evaluate(settle)

    for (const step of shot.steps ?? []) {
      const [name, value] = Object.entries(step)[0]
      if (!steps[name]) throw new Error(`Unknown step "${name}"`)
      await steps[name](value)
    }

    const pad = shot.pad ?? 16
    const measure = () => evaluate(shot.fullPage
      ? "({ x: 0, y: 0, width: document.documentElement.scrollWidth, height: Math.min(document.documentElement.scrollHeight, 8000) })"
      : shot.clip
        ? `(() => { const r = ${find(shot.clip)}.getBoundingClientRect(); const x = Math.max(0, r.x - ${pad}), y = Math.max(-scrollY, r.y - ${pad});
          return { x: x + scrollX, y: y + scrollY, width: Math.min(${width}, r.right + ${pad}) - x, height: r.bottom + ${pad} - y,
            fits: y >= 0 && r.bottom + ${pad} <= innerHeight } })()`
        : `({ x: scrollX, y: scrollY, width: ${width}, height: ${height}, fits: true })`)
    if (shot.clip) {
      await until(`!!${find(shot.clip)}`, shot.clip)
      // Only when part of it is out of view: the steps have put the page where it should be.
      if (!(await measure()).fits) await point(shot.clip)
    }
    await evaluate(settle)
    await sleep(shot.settle ?? 250)

    if (shot.fullPage) {
      // Lazy images load only once they have been near the viewport.
      await evaluate(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) { scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 80)) }
        scrollTo({ top: 0, behavior: "instant" }); await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))) })()`)
    }
    // Chrome sometimes shifts pictures that reach beyond the viewport of a scrolled page, so scroll back for those.
    if (!(await measure()).fits) await evaluate('scrollTo({ top: 0, behavior: "instant" })')
    // Any scrolling above moved the page under the pointer, which ends a hover.
    if (pointed) {
      const at = await evaluate(`(() => { const r = ${find(pointed)}?.getBoundingClientRect(); if (!r) return null
        const x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, seen: x >= 0 && x < innerWidth && y >= 0 && y < innerHeight } })()`)
      if (at?.seen) await mouse("mouseMoved", { x: at.x, y: at.y })
      else if (at) notes.push(`the pointer is not on ${pointed} in this picture, because that is outside the window; use a taller viewport or a smaller clip`)
    }
    // A late font, image or hot reload can move the page between measuring and the picture, which would crop the wrong area.
    let clip, data
    for (let attempt = 0, moved = true; moved; attempt++) {
      if (attempt === 8) throw new Error("The page keeps moving, so it cannot be cropped reliably")
      if (attempt) await sleep(250)
      clip = await measure()
      if (clip.width <= 0 || clip.height <= 0) throw new Error(`${shot.clip} has no visible size`)
      const { fits } = clip
      const area = { x: Math.round(clip.x), y: Math.round(clip.y), width: Math.round(clip.width), height: Math.round(clip.height) }
      ;({ data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: !fits, clip: { ...area, scale: 1 } }))
      await sleep(100)
      moved = JSON.stringify(await measure()) !== JSON.stringify(clip)
    }
    const file = `shots/${item.id}-${side}.png`
    writeFileSync(join(dir, file), Buffer.from(data, "base64"))
    return { file, width: Math.round(clip.width), height: Math.round(clip.height), viewport: { width, height }, errors, notes }
  } finally {
    if (listener) browser.listeners.delete(listener)
    await browser.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {})
  }
}

mkdirSync(join(dir, "shots"), { recursive: true })
const manifestPath = join(dir, "shots.json")
/** What this run took: [id, side, shot], without a shot where it failed. */
const taken = []
const browser = await launch()
// Stopping the script must not leave the browser and its profile behind.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => browser.close().finally(() => process.exit(1)))
let failed = 0
const jobs = review.items
  .filter((item) => !only || only.includes(item.id))
  .flatMap((item) => sides.filter((side) => !onlySide || side === onlySide).map((side) => ({ item, side })))

/** The browser now and then stops answering for one tab. A new tab gets past that. */
async function shootInTime(item, side, tries = 2) {
  const shot = await Promise.race([shoot(browser, item, side), limit(25000)])
  if (shot) return shot
  if (tries > 1) return shootInTime(item, side, tries - 1)
  throw new Error("The page stopped responding")
}

async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { item, side } = job
    try {
      const shot = await shootInTime(item, side)
      taken.push([item.id, side, { ...shot, at: Date.now() }])
      console.log(`ok    ${item.id} ${side}  ${shot.width}x${shot.height}`)
      for (const error of shot.errors) console.log(`      page error: ${error}`)
      for (const note of shot.notes) console.log(`      note: ${note}`)
    } catch (error) {
      failed++
      taken.push([item.id, side])
      console.log(`FAIL  ${item.id} ${side}  ${error.message}`)
    }
  }
}
try {
  await Promise.all([work(), work(), work(), work()])
} finally {
  await browser.close()
}
// Read only now, so that a run for the other side at the same time keeps its results.
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {}
for (const [id, side, shot] of taken) {
  // An old picture must not be reviewed as if it were the new one, so a failed one is dropped.
  if (shot) (manifest[id] ??= {})[side] = shot
  else if (manifest[id]) delete manifest[id][side]
}
for (const { id } of review.items) {
  const entry = manifest[id]
  if (!entry) continue
  entry.identical = Boolean(entry.before && entry.after) &&
    readFileSync(join(dir, entry.before.file)).equals(readFileSync(join(dir, entry.after.file)))
  if (entry.identical) console.log(`SAME  ${id}  before and after are identical: wrong selector or steps, or the change is not visible here`)
}
writeFileSync(`${manifestPath}.tmp`, JSON.stringify(manifest, null, 2))
renameSync(`${manifestPath}.tmp`, manifestPath)
// Exit even if a stuck tab still has a call open.
process.exit(failed ? 1 : 0)
