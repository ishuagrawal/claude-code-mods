import { expect, mock, test } from 'claude-code/testing'

import { ROUTINE_REQUEST, botsOf, webhookUrlOf, withWebhook } from '../hooks/protocol'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type On = Parameters<Extract<Parameters<typeof test>[1], (...args: any[]) => any>>[1]

const BOTS = '/home/me/.config/grok-bot/bots.json'
const URL_COPIED = 'https://hooks.example.com/routines/abc123'
const KEY_COPIED = 'gbk_live_0123456789abcdefghijklmnopqrstuvwxyz'

/** A fake engine on macOS with nothing set up; `clipboard` is what pbpaste prints. */
function machine(on: On, tools: { node: boolean; cloudflared: boolean }) {
  const files = new Map<string, string>()
  const state = { clipboard: '', ran: [] as string[][] }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { platform: 'macos' as const, transcriptPath: '/home/me/.claude/t.jsonl' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__grok-bot__grok' } }))
  on('command.register', () => ({ value: { command: 'grok-bot' } }))
  on('env.get', (_, e) => ({ value: (e as { name: string }).name === 'HOME' ? '/home/me' : undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data', CLAUDE_PLUGIN_ROOT: '/mod' } }))
  on('fs.exists', (_, e) => ({ value: files.has(String((e as { path: string }).path)) }))
  on('fs.read', (_, e) => {
    const path = String((e as { path: string }).path)
    if (!files.has(path)) throw new Error('ENOENT')

    return { value: files.get(path) as string }
  })
  on('fs.write', (_, e) => {
    const { path, text } = e as { path: string; text: string }
    files.set(path, text)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    const argv = (e as { argv: string[] }).argv
    state.ran.push([...argv])
    const found = `${tools.node ? '/opt/homebrew/bin/node' : ''}\n${tools.cloudflared ? '/opt/homebrew/bin/cloudflared' : ''}\n/usr/bin/curl\n\n\n`
    const stdout = argv[0] === '/usr/bin/pbpaste' ? state.clipboard : argv[0] === '/bin/sh' && String(argv[2]).includes('command -v') ? found : argv[0] === '/bin/date' ? '-0800\n' : ''

    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  return { files, state }
}

const setup = async ($: Parameters<Parameters<typeof test>[1]>[0], step: string) =>
  String((await $.tool.call({ tool: 'mcp__grok-bot__grok_setup', tool_use_id: `toolu_${step}`, step } as never)).result)

test('setup from nothing: check says what to install and what to send Grok Bot; the URL and key come from the clipboard', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-29T12:00:00Z') })
  const tools = { node: true, cloudflared: false }
  const { files, state } = machine(on, tools)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })

  // cloudflared is missing: install first.
  let said = await setup($, 'check')
  expect(said).toContain('cloudflared: missing. Install it with `brew install cloudflared`')
  expect(said).toContain('Next: install what is missing')

  // Installed: now the routine, with the exact message to send.
  tools.cloudflared = true
  said = await setup($, 'check')
  expect(said).toContain('cloudflared: found')
  expect(said).toContain('Webhook URL: not saved yet')
  expect(said).toContain(ROUTINE_REQUEST)

  // The wrong thing on the clipboard is refused, and nothing is written.
  state.clipboard = KEY_COPIED
  expect(await setup($, 'save_url')).toContain("doesn't hold an https address")
  expect(files.has(BOTS)).toBe(false)

  state.clipboard = `${URL_COPIED}\n`
  said = await setup($, 'save_url')
  expect(said).toContain('Saved the webhook URL (hooks.example.com)')
  expect(botsOf(files.get(BOTS) ?? null)[0]?.webhookUrl).toBe(URL_COPIED)
  // Readable only by the user.
  expect(state.ran.some(argv => argv[0] === '/bin/chmod' && argv[1] === '600' && argv[2] === BOTS)).toBe(true)

  // A URL where the key should be is refused.
  expect(await setup($, 'save_key')).toContain("doesn't hold a webhook key")

  state.clipboard = `Authorization: Bearer ${KEY_COPIED}`
  said = await setup($, 'save_key')
  expect(said).toContain(`Saved the webhook key (${KEY_COPIED.length} characters)`)
  // The key is saved, never shown, and cleared from the clipboard.
  expect(said).not.toContain(KEY_COPIED)
  expect(botsOf(files.get(BOTS) ?? null)[0]?.webhookSecret).toBe(KEY_COPIED)
  expect(state.ran.some(argv => argv[0] === '/bin/sh' && String(argv[2]).includes('pbcopy'))).toBe(true)

  said = await setup($, 'check')
  expect(said).toContain('Webhook key: saved')
  expect(said).toContain('Setup is done')
  expect(said).not.toContain(KEY_COPIED)

  // A grok call without a bot points to setup.
  files.delete(BOTS)
  const started = await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_g', title: 'Hi', task: 'Hi', onX: false })
  expect(String(started.result)).toContain('Call grok_setup with step "check"')
})

test('saving into bots.json keeps the other bots and fields, and fills the primary one', () => {
  const two = JSON.stringify({ bots: [{ name: 'Side', webhookUrl: 'https://a.example/x', webhookSecret: 'k1' }, { name: 'Main', webhookUrl: 'https://b.example/y', isPrimary: true, description: 'kept' }] })
  const after = JSON.parse(withWebhook(two, 'webhookSecret', 'k2')) as { bots: Record<string, unknown>[] }
  expect(after.bots[0]).toEqual({ name: 'Side', webhookUrl: 'https://a.example/x', webhookSecret: 'k1' })
  expect(after.bots[1]).toEqual({ name: 'Main', webhookUrl: 'https://b.example/y', isPrimary: true, description: 'kept', webhookSecret: 'k2' })
  expect(JSON.parse(withWebhook(null, 'webhookUrl', 'https://c.example/z')).bots).toEqual([{ id: 'primary', name: 'Grok Bot', isPrimary: true, enabled: true, webhookUrl: 'https://c.example/z' }])
  expect(JSON.parse(withWebhook('not json', 'webhookUrl', 'https://c.example/z')).bots.length).toBe(1)
  expect(webhookUrlOf(' https://x.example/a \n')).toBe('https://x.example/a')
  expect(webhookUrlOf('http://x.example/a')).toBe(null)
  expect(webhookUrlOf('https://x.example/a and more')).toBe(null)
})
