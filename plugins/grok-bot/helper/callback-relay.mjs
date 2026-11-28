#!/usr/bin/env node
// Receives Grok Bot's replies on this Mac.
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
//   node callback-relay.mjs <dir> <cloudflared>

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { Resolver } from 'node:dns/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'

const [dir, cloudflared] = process.argv.slice(2)
if (!dir || !cloudflared) {
  process.stderr.write('usage: callback-relay.mjs <dir> <cloudflared>\n')
  process.exit(2)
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
  renameSync(tmp, path)
}

function writeState(fields) {
  writeAtomic(join(dir, 'tunnel.json'), JSON.stringify({ pid: process.pid, startedAt, ...fields }))
}

function shutdown(reason) {
  log('stopping:', reason)
  try {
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
  })
  const watch = data => {
    const text = data.toString()
    const found = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text)
    if (found && tunnel === null) {
      tunnel = found[0]
      log('tunnel', tunnel)
      void confirm(port)
    }
  }
  child.stdout.on('data', watch)
  child.stderr.on('data', watch)
  child.on('exit', code => shutdown(`cloudflared exited (${code})`))
  child.on('error', error => shutdown(`cloudflared failed: ${error.message}`))
})

/**
 * A new quick tunnel's name takes a few seconds to exist. Ready once Cloudflare's
 * public DNS knows it: asking this Mac's own resolver too early makes it remember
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
  let waiting = 0
  for (const name of readdirSync(pendingDir)) {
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
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGHUP', () => {})
