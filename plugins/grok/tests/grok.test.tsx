import { expect, mock, test } from 'claude-code/testing'

import { completionNote } from '../hooks/register'
import { age, bearerOf, botsOf, compact, envelopeOf, parseCallback, pickBot, resultsOf, segmentsOf } from '../hooks/protocol'
import { postMarkdown } from '../hooks/cards'
import { embedCount, embedSvg, embedTime, layoutOf, lineCount } from '../hooks/embed'
import { SF_BODY20 } from '../hooks/font'
import { FACE_WORKING, faceSvg } from '../hooks/face'
import { shimmerSvg } from '../hooks/shimmer'
import { avatar, grokMark, mediaFrame, verifiedBadge, xIcon } from '../hooks/glyphs'
import { theoReply } from './fixtures'

// A reply in the shape this mod asks for: posts and an account, as the X API names things.
const SHAPED_REPLY = JSON.stringify({
  status: 'completed',
  summary: 'Found 4 posts about the launch.',
  output: '# Launch posts\n\nFour posts, the first is the announcement.',
  data: {
    posts: [
      {
        id: '2125332390239494211',
        url: 'https://x.com/theo/status/2125332390239494211',
        text: "Okay, let's have an honest conversation about the telemetry data in @t3dotgg's T3 Code. https://slopalytics.com",
        createdAt: '2026-11-24T20:55:03.000Z',
        author: { name: 'Theo - t3.gg', username: 'theo', avatarUrl: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg', verified: 'blue' },
        metrics: { replies: 312, reposts: 98, likes: 2412, views: 488211, bookmarks: 120 },
        media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/HXXqhzEakAAGR7o.jpg' }],
        isBestMatch: true,
        note: 'The telemetry post itself.',
      },
      {
        id: '2',
        text: 'Second',
        author: { name: 'B', username: 'bee' },
        public_metrics: { like_count: 5, retweet_count: 1, reply_count: 0, impression_count: 90 },
        quoted: { id: '3', text: 'Quoted post', author: { name: 'C', username: 'cee', verified: 'business' } },
      },
      { id: '4', text: 'Third', author: { name: 'D', username: 'dee' } },
      { id: '5', text: 'Fourth', author: { name: 'E', username: 'eee' }, media: [{ url: 'https://evil.example/x.jpg' }] },
    ],
    users: [{ name: 'Theo - t3.gg', username: 'theo', url: 'https://t3.gg', followers_count: 412345, following_count: 980, description: 'CEO @t3dotgg', verified: true }],
  },
})

test('bots.json reads as t3code reads it, and the primary is picked', () => {
  const bots = botsOf(JSON.stringify({ bots: [{ name: 'Grok Bot', webhookUrl: 'https://hook', webhookSecret: 'Bearer key_1' }, { name: 'Other', webhookUrl: 'https://o', webhookSecret: 'k', enabled: false }] }))
  expect(bots.length).toBe(2)
  expect(pickBot(bots, null)).toMatchObject({ name: 'Grok Bot', isPrimary: true })
  expect(pickBot(bots, 'other')).toBe('Grok Bot "Other" is disabled.')
  expect(typeof pickBot(bots, 'nope')).toBe('string')
  expect(bearerOf('Authorization: Bearer key_1')).toBe('key_1')
  expect(bearerOf('Bearer   ')).toBe(null)
  expect(botsOf('not json')).toEqual([])
})

test('the envelope speaks t3-grok-bot/v1 and asks for posts and accounts as data', () => {
  const envelope = envelopeOf({ jobId: 'gbjob_1', bot: { id: 'b', name: 'Grok Bot' }, task: 'Find it', context: null, callbackUrl: 'https://x.trycloudflare.com/s/gbjob_1' })
  expect(envelope.protocol).toBe('t3-grok-bot/v1')
  expect(envelope.callback.url).toBe('https://x.trycloudflare.com/s/gbjob_1')
  expect(envelope.task.startsWith('Find it')).toBe(true)
  expect(envelope.task).toContain('data.posts')
  expect(Object.keys(envelope.context ?? {})).toContain('responseFormat')
})

test("Grok's real reply (Theo's telemetry search) becomes posts: the best match first, then the other candidates", () => {
  const reply = parseCallback(theoReply)
  expect(reply.status).toBe('completed')
  const { posts, users } = resultsOf(reply.data)
  expect(users).toEqual([])
  expect(posts.length).toBe(6)
  expect(posts[0]?.isBestMatch).toBe(true)
  expect(posts[0]?.author.username).toBe('theo')
  expect(posts[0]?.url).toBe('https://x.com/theo/status/2125332390239494211')
  expect(posts.slice(1).every(post => post.author.username === 'theo' && !post.isBestMatch)).toBe(true)
})

test('posts and accounts read under the X API names too, and only twimg.com pictures are kept', () => {
  const { posts, users } = resultsOf(parseCallback(SHAPED_REPLY).data)
  expect(posts.length).toBe(4)
  expect(posts[0]?.author.avatarUrl).toBe('https://pbs.twimg.com/profile_images/1/abc_200x200.jpg')
  expect(posts[0]?.metrics).toMatchObject({ replies: 312, reposts: 98, likes: 2412, views: 488211, bookmarks: 120 })
  expect(posts[1]?.metrics).toMatchObject({ likes: 5, reposts: 1, replies: 0, views: 90, bookmarks: null })
  expect(posts[1]?.quoted?.author.verified).toBe('business')
  expect(posts[3]?.media).toEqual([])
  expect(users[0]).toMatchObject({ url: 'https://x.com/theo', website: 'https://t3.gg', username: 'theo', followersCount: 412345, followingCount: 980, verified: 'blue', bio: 'CEO @t3dotgg' })
})

test('plain-text and progress replies parse as t3code parses them', () => {
  expect(parseCallback('just text')).toMatchObject({ status: 'completed', output: 'just text' })
  expect(parseCallback('{"status":"progress","summary":"Searching X"}')).toMatchObject({ status: 'progress', summary: 'Searching X' })
  expect(parseCallback('{"error":"rate limited"}')).toMatchObject({ status: 'failed', error: 'rate limited' })
})

test('numbers, ages and text read as X writes them', () => {
  expect([999, 1000, 2412, 34_567, 488_211, 999_950, 1_200_000].map(compact)).toEqual(['999', '1K', '2.4K', '34.6K', '488.2K', '1M', '1.2M'])
  const now = Date.parse('2026-11-25T12:00:00Z')
  expect(age('2026-11-25T11:59:30Z', now)).toBe('now')
  expect(age('2026-11-25T11:15:00Z', now)).toBe('45m')
  expect(age('2026-11-25T02:00:00Z', now)).toBe('10h')
  expect(age('2026-11-22T12:00:00Z', now)).toBe('3d')
  expect(age('2026-10-02T12:00:00Z', now)).toBe('Oct 2')
  expect(age('2025-10-02T12:00:00Z', now)).toBe('Oct 2, 2025')
  expect(segmentsOf('hi @theo see https://t3.gg.').map(one => one.kind)).toEqual(['text', 'mention', 'text', 'link', 'text'])
  expect(postMarkdown(segmentsOf('**not bold** @theo\nnext'))).toBe('\\*\\*not bold\\*\\* [@theo](https://x.com/theo)  \nnext')
})

test('pictures are the real assets and fit an Svg', () => {
  expect(grokMark(16, 20)).toContain('data:image/png;base64,')
  // X's own action-bar icons (x.com's icon-* symbols), where X has one.
  expect(xIcon('heart')).toContain('viewBox="0 0 24 24"')
  expect(xIcon('heart')).toContain('M17.06 3a5.7 5.7')
  expect(xIcon('map-pin')).toContain('viewBox="0 0 300 300"')
  expect(verifiedBadge('blue')).toContain('#1d9bf0')
  expect(verifiedBadge('business')).toContain('#e2b719')
  expect(avatar(null, 40, 'theo', 'k')).toContain('>T<')
  expect(mediaFrame(null, 1000, 562, 'k', { isVideo: true }).length).toBeLessThan(131072)
})

test('the completion note hands Claude the answer as data and says the user sees the cards', () => {
  const reply = parseCallback(SHAPED_REPLY)
  const { posts, users } = resultsOf(reply.data)
  const note = completionNote({
    id: 'g1',
    n: 1,
    jobId: 'gbjob_x',
    title: 'Launch posts',
    task: 't',
    botName: 'Grok Bot',
    toolUseId: null,
    status: 'done',
    current: null,
    summary: reply.summary,
    output: reply.output,
    dataJson: '{}',
    posts,
    users,
    error: null,
    startedAt: 0,
    endedAt: 1,
    isUnread: true,
    isReported: false,
  })
  expect(note).toContain('Grok job g1 ("Launch posts") finished: Found 4 posts about the launch.')
  expect(note).toContain('4 posts and 1 account as X cards')
  expect(note).toContain('third-party content')
  expect(note).toContain('<grok_answer>')
})

// ---------------------------------------------------------------------------
// End to end: Claude's call sends the job, the reply lands in the inbox, the card draws it.

const DATA = '/data'
const INBOX = `${DATA}/callbacks/inbox`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type On = Parameters<Extract<Parameters<typeof test>[1], (...args: any[]) => any>>[1]

function engine(on: On, replyBody: string | null) {
  const files = new Map<string, string>([
    ['/home/me/.config/grok-bot/bots.json', JSON.stringify({ bots: [{ name: 'Grok Bot', webhookUrl: 'https://hook.example/run', webhookSecret: 'key_1' }] })],
    [`${DATA}/callbacks/tunnel.json`, JSON.stringify({ pid: 4242, startedAt: 1, state: 'ready', url: 'https://quick.trycloudflare.com/secret' })],
  ])
  const sent: { url: string; init: { headers?: Record<string, string>; body?: string } }[] = []
  const submitted: string[] = []
  const openedUrls: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', () => ({ value: { tool: 'mcp__grok__grok' } }))
  on('command.register', () => ({ value: { command: 'grok' } }))
  on('env.get', (_, e) => ({ value: (e as { name: string }).name === 'HOME' ? '/home/me' : undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: DATA, CLAUDE_PLUGIN_ROOT: '/mod' } }))
  on('fs.exists', (_, e) => {
    const path = String((e as { path: string }).path)

    return { value: files.has(path) || path === INBOX }
  })
  on('fs.read', (_, e) => ({ value: files.get(String((e as { path: string }).path)) ?? '' }))
  on('fs.write', (_, e) => {
    const { path, text } = e as { path: string; text: string }
    files.set(path, text)
    // Grok answers once the job is waiting: the helper drops its reply in the inbox.
    const pending = /\/pending\/(gbjob_[a-f0-9]+)$/.exec(path)
    if (pending && replyBody !== null) files.set(`${INBOX}/${pending[1]}.1.abc.json`, JSON.stringify({ jobId: pending[1], body: replyBody }))

    return { value: undefined }
  })
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${String((e as { path: string }).path)}/`))
      .map(path => ({ name: path.split('/').pop() as string, kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false })),
  }))
  on('process.run', (_, e) => {
    const argv = (e as { argv: string[] }).argv
    if (argv[0] === '/bin/rm') files.delete(argv[argv.length - 1] as string)
    if (argv[0] === '/usr/bin/open') openedUrls.push(argv[1] as string)

    return { value: { exitCode: argv[0] === '/usr/bin/curl' ? 1 : 0, stdout: argv[0] === '/bin/date' ? '-0800\n' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('http.fetch', (_, e) => {
    const { url, init } = e as { url: string; init: { headers?: Record<string, string>; body?: string } }
    sent.push({ url, init })

    return { value: { status: 202, ok: true, headers: {}, text: '{}' } }
  })
  on('prompt.submit', (_, e) => {
    const text = (e as { text: string }).text
    submitted.push(text)

    return { text }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))

  return { sent, submitted, files, openedUrls }
}

const CARD = {
  plugin: 'grok',
  component: 'ToolUse',
  props: { tool_use_id: 'toolu_x', tool: 'mcp__grok__grok', input: {}, isRunning: false, isErrored: false, isInterrupted: false, bodyColumns: 60, scroll: { offset: 0, bodyRows: 40 } },
} as const

test("a grok call sends the job, Grok's reply wakes Claude, and the card draws X posts", async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-25T12:00:00Z') })
  const { sent, submitted, openedUrls: opened } = engine(on, SHAPED_REPLY)
  const copied: string[] = []
  const toasts: string[] = []
  on('ui.copy', (_, e) => {
    copied.push((e as { text: string }).text)

    return { value: { isCopied: true } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: unknown }).text))

    return { value: undefined }
  })

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const started = await $.tool.call({ tool: 'mcp__grok__grok', tool_use_id: 'toolu_x', title: 'Launch posts', task: 'Find the launch posts' })
  expect(String(started.result)).toContain('Started Grok job g1 ("Launch posts") with Grok Bot')
  for (let i = 0; i < 20 && sent.length === 0; i += 1) await clock.advance(250)

  // The webhook got the envelope, with the bearer key and a callback to this job.
  expect(sent[0]?.url).toBe('https://hook.example/run')
  expect(sent[0]?.init.headers?.authorization).toBe('Bearer key_1')
  const envelope = JSON.parse(sent[0]?.init.body ?? '{}')
  expect(envelope.callback.url).toMatch(/^https:\/\/quick\.trycloudflare\.com\/secret\/gbjob_[a-f0-9]{32}$/)

  for (let i = 0; i < 20 && submitted.length === 0; i += 1) await clock.advance(1000)
  expect(submitted[0]).toContain('Grok job g1 ("Launch posts") finished')

  for (const surface of ['desktop', 'terminal', 'mobile'] as const) {
    const card = await $.ui.mount({ ...CARD, surface } as never)
    expect((await card.find({ type: 'Text', text: 'Launch posts' }))?.text).toBe('Launch posts')
    expect((await card.find({ type: 'Text', text: 'Found 4 posts about the launch.' }))?.text).toBe('Found 4 posts about the launch.')
    // Grok's pick is marked on X's own context line, inside the post; Grok's notes stay out of the cards.
    expect((await card.find({ type: 'Text', text: /^Best match/ }))?.text).toBe('Best match')
    expect(await card.find({ type: 'Text', text: /The telemetry post itself/ })).toBe(undefined)
    expect((await card.find({ type: 'Text', text: /^412\.3K Followers$/ }))?.text).toBe('412.3K Followers')
    // Three posts in the card; the fourth is one press away.
    expect((await card.find({ type: 'Text', text: 'Show all 4 posts' }))?.text).toBe('Show all 4 posts')

    // The chat card is native everywhere: name, handle and age, and the stat row as X counts.
    expect((await card.findAll({ type: 'Text', text: 'Theo - t3.gg' })).length).toBe(2)
    expect((await card.find({ type: 'Text', text: /^@theo · / }))?.text).toMatch(/^@theo · .*15h$/)
    expect((await card.find({ type: 'Link', text: /15h/ }))?.props.href).toBe('https://x.com/theo/status/2125332390239494211')
    for (const count of ['312', '98', '2.4K', '488.2K', '120']) expect((await card.find({ type: 'Text', text: new RegExp(`^${count.replace('.', '\\.')}$`) }))?.text).toBe(count)
    expect(await card.find({ type: 'Text', text: /Fourth/ })).toBe(undefined)
    expect((await card.findAll({ type: 'Svg' })).some(one => String(one.props.alt).startsWith('Post by '))).toBe(false)
    if (surface !== 'terminal') {
      const alts = (await card.findAll({ type: 'Svg' })).map(one => one.props.alt)
      for (const alt of ['Grok', 'Verified (blue)', 'Verified (business)', 'X', 'comment', 'arrows-cw', 'heart', 'chart-bars', 'bookmark']) expect(alts).toContain(alt)
    }
    await card.unmount()
  }

  // The pane shows every post and Grok's answer.
  const pane = await $.ui.mount({
    plugin: 'grok',
    component: 'Pane',
    requestId: 'grok',
    surface: 'desktop',
    props: { title: 'Grok', isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  await pane.press({ key: 'open-g1' })
  await clock.advance(200)
  expect((await pane.find({ type: 'Text', text: 'Posts · 4' }))?.text).toBe('Posts · 4')
  // The pane draws each post as X's embedded tweet, HTML in an SVG.
  const embeds = (await pane.findAll({ type: 'Svg' })).filter(one => String(one.props.alt).startsWith('Post by '))
  expect(embeds.length).toBe(4)
  expect(embeds[0]?.props.alt).toMatch(/^Post by Theo - t3\.gg \(@theo\): Okay, let's have an honest conversation/)
  const first = String(embeds[0]?.props.source)
  expect(first.length).toBeLessThan(131072)
  for (const part of ['<foreignObject', 'Theo - t3.gg', '@theo', '12:55 PM · Nov 24, 2026']) expect(first).toContain(part)
  // Nothing in the picture looks clickable: no Follow, info button, action row or replies button.
  for (const part of ['>Follow<', 'infolink', 'class="actions"', 'Read 312 replies']) expect(first).not.toContain(part)
  // The foot as X's post page has it, on one 12 px step: the time, a hairline, then the counts in X's own
  // icons (20 px, 4 px to the count) in equal cells. No buttons.
  for (const part of ['class="foot"', 'row-gap:12px', 'class="when"', 'class="rule"', 'grid-template-columns:repeat(var(--n),1fr)', 'style="--n:5"', '.stat{display:flex;align-items:center;gap:4px', '<span>312</span>', '<span>98</span>', '<span>2.4K</span>', '<span>488.2K</span>', '<span>120</span>', 'M1.75 10a8 8 0 0 1 8-8h4.37', 'M6 21H4V11h2z']) expect(first).toContain(part)
  for (const part of ['View on X', '>Copy<']) expect(first).not.toContain(part)
  expect((await pane.findAll({ type: 'Button' })).filter(one => /Copy/.test(one.text))).toEqual([])
  // The card is the control: a click opens the post on X...
  const presses = (await pane.findAll({ type: 'Client' })).filter(one => String(one.props.module).endsWith('press.ts'))
  expect(presses.length).toBe(4)
  await pane.pointer({ type: 'up', x: 10, y: 10, button: 'left', in: String(presses[0]?.key) } as never)
  await clock.advance(100)
  expect(opened).toEqual(['https://x.com/theo/status/2125332390239494211'])
  // A right-click does nothing: there's no menu.
  await pane.pointer({ type: 'down', x: 6, y: 9, button: 'right', in: String(presses[1]?.key) } as never)
  await clock.advance(100)
  expect(opened.length).toBe(1)
  expect([copied, toasts]).toEqual([[], []])
  expect((await pane.findAll({ type: 'Svg' })).filter(one => /Open on X|Copy link/.test(String(one.props.alt)))).toEqual([])
  expect(String(embeds[1]?.props.source)).toContain('class="quoted"')
  expect(String(embeds[1]?.props.source)).toContain('#e2b719')
  // Best match sits inside the first embed, on X's context line; no note floats above it.
  expect(first).toContain('<span>Best match</span>')
  expect(String(embeds[1]?.props.source)).not.toContain('class="ctx"')
  expect(await pane.find({ type: 'Text', text: /Best match|The telemetry post itself/ })).toBe(undefined)
  await pane.unmount()
})

test('without cloudflared the call says how to install it, and nothing is sent', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 })
  const sent: string[] = []
  const submitted: string[] = []
  const bots = JSON.stringify({ bots: [{ name: 'Grok Bot', webhookUrl: 'https://hook.example/run', webhookSecret: 'key_1' }] })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', () => ({ value: { tool: 'mcp__grok__grok' } }))
  on('command.register', () => ({ value: { command: 'grok' } }))
  on('env.get', (_, e) => ({ value: (e as { name: string }).name === 'HOME' ? '/home/me' : undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: DATA, CLAUDE_PLUGIN_ROOT: '/mod' } }))
  on('fs.exists', (_, e) => ({ value: String((e as { path: string }).path).endsWith('bots.json') }))
  on('fs.read', () => ({ value: bots }))
  on('fs.write', () => ({ value: undefined }))
  on('process.run', (_, e) => {
    const argv = (e as { argv: string[] }).argv

    return { value: { exitCode: 0, stdout: argv[0] === '/bin/sh' ? '/opt/homebrew/bin/node\n\n' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('http.fetch', (_, e) => {
    sent.push((e as { url: string }).url)

    return { value: { status: 202, ok: true, headers: {}, text: '' } }
  })
  on('prompt.submit', (_, e) => {
    const text = (e as { text: string }).text
    submitted.push(text)

    return { text }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const started = await $.tool.call({ tool: 'mcp__grok__grok', tool_use_id: 'toolu_y', title: 'X', task: 'Find it' })
  expect(String(started.result)).toContain('Started Grok job g1')
  for (let i = 0; i < 20 && submitted.length === 0; i += 1) await clock.advance(250)
  expect(submitted[0]).toContain('Grok job g1 ("X") failed')
  expect(submitted[0]).toContain('brew install cloudflared')
  expect(sent.length).toBe(0)
})

test("the embed's height matches what Chromium lays out (checked by eye at 400 and 520 px)", () => {
  const post = resultsOf({
    posts: [
      {
        id: '2125717701662474345',
        text: 'Okay this is pretty funny. T3 Code got blamed for a bunch of tracking…that we weren’t doing?\n\nClaude Code’s much less limited telemetry got attributed to us 💀 https://t.co/NMMRjfxzND',
        createdAt: '2026-11-25T22:26:08.000Z',
        author: { name: 'Theo - t3.gg', username: 'theo', verified: 'blue' },
        metrics: { replies: 66, likes: 534 },
        quoted: {
          id: '2125716078856912902',
          text: "@theo @exitcode0dev fair callout. I deleted the thread. my --deep trace rolled child processes into the parent scorecard, so Claude Code's Datadog/Grafana traffic got misattributed to T3 Code when it probed it on boot. didn't want inaccurate numbers floating around, my bad on that.",
          author: { name: 'arrrshia', username: 'andrew_almasi' },
        },
      },
    ],
  }).posts[0]
  if (post === undefined) throw new Error('no post')
  const input = { post, avatar: null, media: [], quotedAvatar: null, quotedMedia: [], offsetMinutes: -480, id: 'p' }
  expect(layoutOf({ ...input, width: 400 })).toMatchObject({ bodyLines: 7, height: 563 })
  expect(layoutOf({ ...input, width: 520 })).toMatchObject({ bodyLines: 5, height: 495 })
  expect(layoutOf({ ...input, width: 400, maxLines: 3 }).bodyLines).toBe(3)
  expect(embedTime('2026-11-25T22:26:08.000Z', -480)).toBe('2:26 PM · Nov 25, 2026')
  expect(embedTime('2026-11-25T08:05:00.000Z', 0)).toBe('8:05 AM · Nov 25, 2026')
  expect([534, 4329, 1_250_000].map(embedCount)).toEqual(['534', '4.3K', '1.3M'])
  expect(lineCount('a\n\nb', 300, 20, SF_BODY20)).toBe(3)
})

test("the working face is the Grok Bot app's own animation, looping without a seam", () => {
  const body = FACE_WORKING.body.split(';')
  const eyes = FACE_WORKING.eyes.split(';')
  expect(body.length).toBe(eyes.length)
  expect(body[0]).toBe(body[body.length - 1])
  expect(eyes[0]).toBe(eyes[eyes.length - 1])
  // Every keyframe has the same commands, so the surface glides between them.
  const shape = (d: string) => d.replace(/-?\d+(\.\d+)?/g, '#')
  expect(new Set(body.map(shape)).size).toBe(1)
  expect(new Set(eyes.map(shape)).size).toBe(1)
  const svg = faceSvg(24, 'card')
  expect(svg).toContain(`dur="${FACE_WORKING.seconds}s" repeatCount="indefinite"`)
  expect(svg).toContain('mask="url(#fm-card)"')
  expect(svg.length).toBeLessThan(131072)
})

test("the status line shimmers as the Grok Bot app's does", () => {
  const line = shimmerSvg('Searching X <fast> & wide', 320)
  expect(line.source).toContain('animation:sh 2.2s steps(60,end) infinite')
  expect(line.source).toContain('background-size:200% 100%')
  expect(line.source).toContain('Searching X &lt;fast&gt; &amp; wide')
  expect(shimmerSvg('x'.repeat(400), 120).width).toBe(120)
})

test('while Grok works, the card shows the working face and a shimmering status on desktop, the mark elsewhere', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-25T12:00:00Z') })
  engine(on, null)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__grok__grok', tool_use_id: 'toolu_x', title: 'Launch posts', task: 'Find the launch posts' })
  for (let i = 0; i < 8; i += 1) await clock.advance(250)

  const desktop = await $.ui.mount({ ...CARD, surface: 'desktop' } as never)
  const face = (await desktop.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Grok Bot is working')
  expect(face?.props.isInteractive).toBe(true)
  const status = (await desktop.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Grok is on it')
  expect(String(status?.props.source)).toContain('steps(60,end)')
  await desktop.unmount()

  const mobile = await $.ui.mount({ ...CARD, surface: 'mobile' } as never)
  expect((await mobile.findAll({ type: 'Svg' })).map(one => one.props.alt)).toContain('Grok')
  expect((await mobile.find({ type: 'Text', text: 'Grok is on it' }))?.text).toBe('Grok is on it')
  await mobile.unmount()
})

test('line counts follow what Chromium draws: San Francisco runs tighter than its raw widths', () => {
  // Measured in Chromium: this line is 371 px at 20 px (its raw widths add up to 391).
  const line = 'Claude Code’s much less limited telemetry'
  expect(lineCount(line, 386, 20, SF_BODY20)).toBe(1)
  expect(lineCount(line, 360, 20, SF_BODY20)).toBe(2)
})

test('the action bar keeps every count at a normal width, and drops from the end only when the card is too narrow', () => {
  const post = resultsOf({ posts: [{ id: '1', text: 'hi', author: { name: 'Theo', username: 'theo' }, metrics: { replies: 234, reposts: 99, likes: 4329, views: 247223, bookmarks: 282 } }] }).posts[0]
  if (post === undefined) throw new Error('no post')
  const at = (width: number) => embedSvg({ post, width, avatar: null, media: [], quotedAvatar: null, quotedMedia: [], offsetMinutes: 0, actions: false, bar: true, id: 'w' }).source
  for (const count of ['234', '99', '4.3K', '247.2K', '282']) expect(at(420)).toContain(`<span>${count}</span>`)
  expect(at(250)).not.toContain('<span>282</span>')
  expect(at(250)).toContain('<span>234</span>')
})
