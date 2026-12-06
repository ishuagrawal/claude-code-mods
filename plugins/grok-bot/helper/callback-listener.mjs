#!/usr/bin/env node
// Receives Grok Bot's replies on this computer (macOS, Linux or Windows).
//
// Grok Bot runs in the cloud and answers by POSTing to a callback URL, so this
// listens on 127.0.0.1 only and asks `cloudflared` for a temporary public
// address (a Cloudflare quick tunnel: no account, nothing stored). A reply is
// accepted only at /<secret>/<jobId>, where the secret is made fresh each time
// this starts and the job is one the mod is waiting for; anything else is a 404.
// Each reply lands as a file in <dir>/inbox, which the mod reads.
//
// It runs apart from Claude Code so a reply still lands while a session reloads,
// and stops by itself once no job has waited for a while.
//
//   node callback-listener.mjs [--detach] <dir> <cloudflared>
//
// With --detach it starts itself again in the background, apart from whatever
// started it (its output going to <dir>/helper.log), and returns at once: the
// same on macOS, Linux and Windows, with no shell.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { Resolver } from 'node:dns/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const isDetaching = args[0] === '--detach'
const [dir, cloudflared] = isDetaching ? args.slice(1) : args
if (!dir || !cloudflared) {
  process.stderr.write('usage: callback-listener.mjs [--detach] <dir> <cloudflared>\n')
  process.exit(2)
}

if (isDetaching) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const log = openSync(join(dir, 'helper.log'), 'a')
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), dir, cloudflared], {
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
  })
  child.unref()
  closeSync(log)
  process.exit(0)
}

const MAX_BODY = 1024 * 1024
const IDLE_MS = 15 * 60 * 1000
const PENDING_MAX_AGE_MS = 3 * 60 * 60 * 1000
const JOB = /^gbjob_[a-f0-9]{32}$/

const pendingDir = join(dir, 'pending')
const inboxDir = join(dir, 'inbox')
for (const one of [dir, pendingDir, inboxDir]) mkdirSync(one, { recursive: true, mode: 0o700 })

const secret = randomBytes(24).toString('hex')
const startedAt = Date.now()
let lastActivity = Date.now()
let tunnel = null
let child = null

function log(...parts) {
  process.stdout.write(`${new Date().toISOString()} ${parts.join(' ')}\n`)
}

/** Written whole and renamed into place, so the mod never reads half a file. */
function writeAtomic(path, text) {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, text, { mode: 0o600 })
  // Windows refuses to replace a file another process has open for a moment; try again briefly.
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(tmp, path)
      return
    } catch (error) {
      if (attempt >= 20 || (error.code !== 'EPERM' && error.code !== 'EBUSY' && error.code !== 'EACCES')) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
}

function writeState(fields) {
  writeAtomic(join(dir, 'tunnel.json'), JSON.stringify({ pid: process.pid, startedAt, ...fields }))
}

let isStopping = false

/** Stops the tunnel, then the helper. Every way out goes through here, so cloudflared never outlives it. */
function shutdown(reason) {
  if (isStopping) return
  isStopping = true
  log('stopping:', reason)
  try {
    // SIGTERM on macOS and Linux; Windows ends the process outright.
    child?.kill('SIGTERM')
  } catch {}
  try {
    writeState({ state: 'stopped', reason })
  } catch {}
  process.exit(0)
}

const server = createServer((req, res) => {
  const parts = (req.url ?? '').split('?')[0].split('/').filter(Boolean)
  const ok = req.method === 'POST' && parts.length === 2 && parts[0] === secret && JOB.test(parts[1])
  const jobId = parts[1]
  if (req.method === 'GET' && parts.length === 2 && parts[0] === secret && parts[1] === 'health') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok')
    return
  }
  if (!ok || !existsSync(join(pendingDir, jobId))) {
    req.resume()
    res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not_found"}')
    return
  }
  let size = 0
  const chunks = []
  req.on('data', chunk => {
    size += chunk.length
    if (size > MAX_BODY) {
      res.writeHead(413).end()
      req.destroy()
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => {
    if (size > MAX_BODY) return
    lastActivity = Date.now()
    const body = Buffer.concat(chunks).toString('utf8')
    const name = `${jobId}.${Date.now()}.${randomBytes(3).toString('hex')}.json`
    writeAtomic(
      join(inboxDir, name),
      JSON.stringify({ jobId, receivedAt: new Date().toISOString(), contentType: req.headers['content-type'] ?? null, body }),
    )
    log('reply for', jobId, `${size} bytes`)
    res.writeHead(202, { 'content-type': 'application/json' }).end(JSON.stringify({ jobId, status: 'received' }))
  })
})

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address()
  log('listening on 127.0.0.1:' + port)
  writeState({ state: 'starting', port })
  child = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let recent = ''
  const watch = data => {
    const text = data.toString()
    if (tunnel === null) recent = (recent + text).slice(-1500)
    const found = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text)
    if (found && tunnel === null) {
      tunnel = found[0]
      log('tunnel', tunnel)
      void confirm(port)
    }
  }
  child.stdout.on('data', watch)
  child.stderr.on('data', watch)
  child.on('exit', code => {
    // Before a tunnel exists, cloudflared's own words are the only clue to why it quit.
    if (tunnel === null && recent.trim() !== '') log('cloudflared said:\n' + recent.trim())
    shutdown(`cloudflared exited (${code})`)
  })
  child.on('error', error => shutdown(`cloudflared failed: ${error.message}`))
})

/**
 * A new quick tunnel's name takes a few seconds to exist. Ready once Cloudflare's
 * public DNS knows it: asking this computer's own resolver too early makes it remember
 * "no such name" for a while, though Grok, in the cloud, would reach it fine.
 */
async function confirm(port) {
  const host = new URL(tunnel).hostname
  const resolver = new Resolver()
  resolver.setServers(['1.1.1.1', '8.8.8.8'])
  const until = Date.now() + 40 * 1000
  while (Date.now() < until) {
    try {
      if ((await resolver.resolve4(host)).length > 0) {
        writeState({ state: 'ready', port, url: `${tunnel}/${secret}` })
        log('ready')
        return
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  // Still hand out the address: Grok replies a minute or more later, by when it usually resolves.
  writeState({ state: 'ready', port, url: `${tunnel}/${secret}`, unconfirmed: true })
  log('ready (unconfirmed)')
}

// Stop once nothing has waited for a while; forget jobs nobody will collect.
setInterval(() => {
  // The mod's data folder goes when the mod is uninstalled: nobody will collect a reply, so stop.
  if (!existsSync(pendingDir)) return shutdown('data folder removed')
  let waiting = 0
  for (const name of readdirSync(pendingDir)) {
    // The mod's .keep holds the folder open; it isn't a job.
    if (name.startsWith('.')) continue
    const path = join(pendingDir, name)
    try {
      if (Date.now() - statSync(path).mtimeMs > PENDING_MAX_AGE_MS) unlinkSync(path)
      else waiting += 1
    } catch {}
  }
  if (waiting > 0) lastActivity = Date.now()
  else if (Date.now() - lastActivity > IDLE_MS) shutdown('idle')
}, 30 * 1000).unref()

process.on('SIGTERM', () => shutdown('SIGTERM'))
// Anything unexpected stops the helper cleanly instead of crashing past shutdown and leaving cloudflared running.
process.on('uncaughtException', error => shutdown(`failed: ${error?.message ?? error}`))
process.on('unhandledRejection', error => shutdown(`failed: ${error?.message ?? error}`))
process.on('exit', () => {
  try {
    child?.kill('SIGTERM')
  } catch {}
})
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGHUP', () => {})
