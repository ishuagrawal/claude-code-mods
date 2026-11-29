import { expect, mock, test } from 'claude-code/testing'

import { clock as clockOf, completionNote } from '../hooks/register'
import { age, bearerOf, botsOf, compact, displayUrlOf, envelopeOf, mentionsX, parseCallback, pickBot, postSegments, postText, profileCount, replyingLine, replyingTo, resultsOf, segmentLabel, segmentsOf, shownReposts, unescaped } from '../hooks/protocol'
import { postMarkdown } from '../hooks/cards'
import { embedCount, embedSvg, embedTime, hoverTint, isLongPost, layoutOf, lineCount } from '../hooks/embed'
import { SF_BODY20 } from '../hooks/font'
import { FACE_WORKING, faceSvg } from '../hooks/face'
import { shimmerSvg } from '../hooks/shimmer'
import { avatar, grokMark, mediaFrame, verifiedBadge, xIcon } from '../hooks/glyphs'
import { freeformReply } from './fixtures'

// A reply in the shape this mod asks for: posts and an account, as the X API names things.
const SHAPED_REPLY = JSON.stringify({
  status: 'completed',
  summary: 'Found 4 posts about the launch.',
  output: '# Launch posts\n\nFour posts, the first is the announcement.',
  data: {
    posts: [
      {
        id: '1900000000000000101',
        url: 'https://x.com/adapark/status/1900000000000000101',
        text: "Okay, let's have an honest conversation about sync speed in @lumenapp's desktop app. https://example.com/sync",
        createdAt: '2026-11-24T20:55:03.000Z',
        author: { name: 'Ada Park', username: 'adapark', avatarUrl: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg', verified: 'blue' },
        metrics: { replies: 312, reposts: 98, likes: 2412, views: 488211, bookmarks: 120 },
        media: [{ type: 'photo', url: 'https://pbs.twimg.com/media/HXXqhzEakAAGR7o.jpg' }],
        isBestMatch: true,
        note: 'The launch post itself.',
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
    users: [{ name: 'Ada Park', username: 'adapark', url: 'https://example.com', followers_count: 412345, following_count: 980, description: 'Building @lumenapp', verified: true }],
  },
})

// ---------------------------------------------------------------------------
// Where a click lands on a drawn card. The test kit hands a Client an event by
// its key, so it can't tell when something else is drawn on top of it. This
// lays a card's tree out as the pane does (columns 8.9 px, rows `rowPx`, an
// Svg scaled to its slot, absolute boxes over their parent, later siblings
// painted over earlier ones, overflow clipped) and says what is on top at a
// point: a click goes there, and a Box or an Svg on top eats it.
type Drawn = { type: string; key?: string; props: Record<string, unknown>; children: unknown[] }
type Painted = { node: Drawn; x: number; y: number; w: number; h: number; clip: [number, number, number, number] }

function isDrawn(one: unknown): one is Drawn {
  return typeof one === 'object' && one !== null && typeof (one as Drawn).type === 'string'
}

function paint(root: Drawn, width: number, rowPx: number): Painted[] {
  const out: Painted[] = []
  const svgSize = (node: Drawn, slot: number) => {
    const source = String(node.props.source)
    const w = Number(source.match(/width="([\d.]+)"/)?.[1])
    const h = Number(source.match(/height="([\d.]+)"/)?.[1])
    const ownW = typeof node.props.width === 'number' ? node.props.width : slot
    return { w: ownW, h: typeof node.props.height === 'number' ? node.props.height : (ownW * h) / w }
  }
  // A node's size in flow, in a slot `slot` px wide.
  const size = (node: Drawn, slot: number): { w: number; h: number } => {
    if (node.type === 'Svg') return svgSize(node, slot)
    if (node.type === 'Client') {
      const p = node.props.props as { columns: number; rows: number }
      return { w: p.columns * 8.9, h: p.rows * rowPx }
    }
    const kids = (node.children ?? []).filter(isDrawn).filter(kid => kid.props.position !== 'absolute' && kid.props.display !== 'none')
    if (node.props.flexDirection === 'row') {
      const sizes = kids.map(kid => size(kid, slot))
      return { w: slot, h: Math.max(0, ...sizes.map(one => one.h)) }
    }
    return { w: slot, h: kids.reduce((sum, kid) => sum + size(kid, slot).h, 0) }
  }
  const place = (node: Drawn, x: number, y: number, w: number, h: number, clip: Painted['clip']) => {
    if (node.props.display === 'none') return
    const own: Painted['clip'] = node.props.overflow === 'hidden' ? [Math.max(clip[0], x), Math.max(clip[1], y), Math.min(clip[2], x + w), Math.min(clip[3], y + h)] : clip
    out.push({ node, x, y, w, h, clip })
    let cx = x
    let cy = y
    for (const kid of (node.children ?? []).filter(isDrawn)) {
      if (kid.props.position === 'absolute') {
        const fills = kid.props.right === 0 && kid.props.bottom === 0
        const s = size(kid, w)
        place(kid, x + Number(kid.props.left ?? 0), y + Number(kid.props.top ?? 0), fills ? w : s.w, fills ? h : s.h, own)
        continue
      }
      const s = size(kid, w)
      place(kid, cx, cy, s.w, s.h, own)
      if (node.props.flexDirection === 'row') cx += s.w
      else cy += s.h
    }
  }
  const s = size(root, width)
  place(root, 0, 0, width, s.h, [0, 0, width, s.h])
  return out
}

/** What is on top at (x, y): the last painted node there, inside its clip. */
function onTop(painted: Painted[], x: number, y: number): Drawn | undefined {
  const at = painted.filter(one => x >= one.x && x < one.x + one.w && y >= one.y && y < one.y + one.h && x >= one.clip[0] && x < one.clip[2] && y >= one.clip[1] && y < one.clip[3])
  return at.at(-1)?.node
}

test('bots.json reads, and the primary is picked', () => {
  const bots = botsOf(JSON.stringify({ bots: [{ name: 'Grok Bot', webhookUrl: 'https://hook', webhookSecret: 'Bearer key_1' }, { name: 'Other', webhookUrl: 'https://o', webhookSecret: 'k', enabled: false }] }))
  expect(bots.length).toBe(2)
  expect(pickBot(bots, null)).toMatchObject({ name: 'Grok Bot', isPrimary: true })
  expect(pickBot(bots, 'other')).toBe('Grok Bot "Other" is disabled.')
  expect(typeof pickBot(bots, 'nope')).toBe('string')
  expect(bearerOf('Authorization: Bearer key_1')).toBe('key_1')
  expect(bearerOf('Bearer   ')).toBe(null)
  expect(botsOf('not json')).toEqual([])
})

test('the envelope speaks grok-bot/v1 and asks for posts and accounts as data', () => {
  const envelope = envelopeOf({ jobId: 'gbjob_1', bot: { id: 'b', name: 'Grok Bot' }, task: 'Find it', context: null, callbackUrl: 'https://x.trycloudflare.com/s/gbjob_1', isOnX: true })
  expect(envelope.protocol).toBe('grok-bot/v1')
  expect(envelope.callback.url).toBe('https://x.trycloudflare.com/s/gbjob_1')
  expect(envelope.task.startsWith('Find it')).toBe(true)
  expect(envelope.task).toContain('data.posts')
  // Accounts come back only when the task asks about one, not for every post's author.
  expect(envelope.task).toContain('ONLY when the task itself asks about an account')
  expect(Object.keys(envelope.context ?? {})).toContain('responseFormat')
  expect(envelope.callback.expectedBody.data).toContain('{ posts, users }')
})

test('a task off X goes to Grok as written, without the X reply format', () => {
  const envelope = envelopeOf({ jobId: 'gbjob_2', bot: { id: 'b', name: 'Grok Bot' }, task: 'Write a haiku about autumn', context: { mood: 'calm' }, callbackUrl: 'https://x.trycloudflare.com/s/gbjob_2', isOnX: false })
  expect(envelope.task).toBe('Write a haiku about autumn')
  expect(envelope.context).toEqual({ mood: 'calm' })
  expect('context' in envelopeOf({ jobId: 'gbjob_3', bot: { id: 'b', name: 'Grok Bot' }, task: 'Hi', context: null, callbackUrl: 'https://x.trycloudflare.com/s/gbjob_3', isOnX: false })).toBe(false)
  // A job from before `onX` was required is judged by its words.
  for (const text of ['Find the launch posts', 'Who replied to @adapark', 'Top tweets this week', 'Trending on X']) expect(mentionsX(text)).toBe(true)
  for (const text of ['Write a haiku about autumn', 'Explain the xz backdoor', 'Summarize this paper']) expect(mentionsX(text)).toBe(false)
})

test("Grok's free-form reply becomes posts: the best match first, then the other candidates", () => {
  const reply = parseCallback(freeformReply)
  expect(reply.status).toBe('completed')
  const { posts, users } = resultsOf(reply.data)
  expect(users).toEqual([])
  expect(posts.length).toBe(6)
  expect(posts[0]?.isBestMatch).toBe(true)
  expect(posts[0]?.author.username).toBe('adapark')
  expect(posts[0]?.url).toBe('https://x.com/adapark/status/1900000000000000101')
  expect(posts.slice(1).every(post => post.author.username === 'adapark' && !post.isBestMatch)).toBe(true)
})

test('posts and accounts read under the X API names too, and only twimg.com pictures are kept', () => {
  const { posts, users } = resultsOf(parseCallback(SHAPED_REPLY).data)
  expect(posts.length).toBe(4)
  expect(posts[0]?.author.avatarUrl).toBe('https://pbs.twimg.com/profile_images/1/abc_200x200.jpg')
  expect(posts[0]?.metrics).toMatchObject({ replies: 312, reposts: 98, likes: 2412, views: 488211, bookmarks: 120 })
  expect(posts[1]?.metrics).toMatchObject({ likes: 5, reposts: 1, replies: 0, views: 90, bookmarks: null })
  expect(posts[1]?.quoted?.author.verified).toBe('business')
  expect(posts[3]?.media).toEqual([])
  expect(users[0]).toMatchObject({ url: 'https://x.com/adapark', website: 'https://example.com', username: 'adapark', followersCount: 412345, followingCount: 980, verified: 'blue', bio: 'Building @lumenapp' })
})

test('plain-text and progress replies parse', () => {
  // Grok sometimes escapes its line breaks twice: a post with a literal \n and no real break gets its breaks back.
  const doubled = '{"status":"completed","summary":"Found it","output":"# Latest\\\\n\\\\nOne post.","data":{"posts":[{"id":"1","text":"Like a mirror 🤩\\\\n\\\\nThis barred galaxy.","author":{"username":"nasa"}}]}}'
  const reply = parseCallback(doubled)
  expect(reply.output).toBe('# Latest\n\nOne post.')
  expect(resultsOf(reply.data).posts[0]?.text).toBe('Like a mirror 🤩\n\nThis barred galaxy.')
  // Text with real line breaks is left as it is, a literal \n in it included.
  expect(unescaped('two lines\nwith a literal \\n in code')).toBe('two lines\nwith a literal \\n in code')
  expect(unescaped('no breaks at all')).toBe('no breaks at all')
  expect(parseCallback('just text')).toMatchObject({ status: 'completed', output: 'just text' })
  expect(parseCallback('{"status":"progress","summary":"Searching X"}')).toMatchObject({ status: 'progress', summary: 'Searching X' })
  expect(parseCallback('{"error":"rate limited"}')).toMatchObject({ status: 'failed', error: 'rate limited' })
})

test("a post's trailing t.co links for its quoted post, photos and link card are hidden, as X hides them", () => {
  const base = { quoted: null, media: [], linkPreview: null, replyTo: null }
  const quoted = resultsOf({ posts: [{ id: '2', text: 'fair callout', author: { username: 'ruicosta' } }] }).posts[0] ?? null
  // A quote post: the link at the end is the quoted post's own address.
  expect(postText({ ...base, quoted, text: 'attributed to us 💀 https://t.co/NMMRjfxzND' })).toBe('attributed to us 💀')
  // A photo and a quote: two trailing links, both hidden.
  expect(postText({ ...base, quoted, media: [{ type: 'photo', url: 'x', alt: null }], text: 'look https://t.co/aaa https://t.co/bbb' })).toBe('look')
  // A link card: its URL at the end is hidden; a link inside the text stays.
  expect(postText({ ...base, linkPreview: { url: 'u', title: 't', domain: 'd', imageUrl: null }, text: 'see https://t.co/a1 and https://t.co/b2' })).toBe('see https://t.co/a1 and')
  // Nothing drawn as a card: every link stays, the text as written.
  expect(postText({ ...base, text: 'All fixed now! https://t.co/mRy597vCnx' })).toBe('All fixed now! https://t.co/mRy597vCnx')
  // Only as many links as cards: a quote hides one, not two.
  expect(postText({ ...base, quoted, text: 'two https://t.co/a https://t.co/b' })).toBe('two https://t.co/a')
})

test("a post's text reads as X shows it: links by their short form, a reply's mentions in its Replying to line, tags in blue (checked on x.com)", () => {
  const base = { quoted: null, media: [], linkPreview: null, replyTo: null, urls: [] }
  const post = (over: Record<string, unknown>) => ({ ...(resultsOf({ posts: [{ id: '1', text: 'x', author: { username: 'a' } }] }).posts[0] as NonNullable<ReturnType<typeof resultsOf>['posts'][0]>), ...base, ...over })
  const read = (one: Parameters<typeof postSegments>[0]) => postSegments(one).map(segmentLabel).join('')
  // A link with its entity reads as X's short form: no scheme, no www., cut at 26 characters.
  const linked = post({ text: 'Watch it here https://t.co/hEwe', urls: [{ url: 'https://t.co/hEwe', expandedUrl: 'https://www.youtube.com/watch?v=gTpn5Whu2ao', displayUrl: 'youtube.com/watch?v=gTpn5W…' }] })
  expect(read(linked)).toBe('Watch it here youtube.com/watch?v=gTpn5W…')
  expect(postSegments(linked).find(one => one.kind === 'link')).toMatchObject({ url: 'https://www.youtube.com/watch?v=gTpn5Whu2ao' })
  expect(displayUrlOf('https://nasaexchange.com/')).toBe('nasaexchange.com')
  expect(displayUrlOf('https://go.nasa.gov/astro2026')).toBe('go.nasa.gov/astro2026')
  // Grok's own field names for the list read too.
  expect(resultsOf({ posts: [{ id: '2', text: 'see https://t.co/a', author: { username: 'a' }, entities: { urls: [{ url: 'https://t.co/a', expanded_url: 'https://example.com/page', display_url: 'example.com/page' }] } }] }).posts[0]?.urls).toEqual([{ url: 'https://t.co/a', expandedUrl: 'https://example.com/page', displayUrl: 'example.com/page' }])
  // With a video, X draws no link card: the video's link goes, the card's stays, read as the card's page.
  const video = post({ text: 'THEY CAUGHT A SHIP!\n\nhttps://t.co/hEwe https://t.co/4nuN', media: [{ type: 'video', url: 'v', alt: null }], linkPreview: { url: 'https://www.youtube.com/watch?v=gTpn5Whu2ao', title: 't', domain: 'youtube.com', imageUrl: null } })
  expect(read(video)).toBe('THEY CAUGHT A SHIP!\n\nyoutube.com/watch?v=gTpn5W…')
  // Without photos or video the card is drawn, and its link leaves the text.
  expect(read(post({ text: 'Big news https://t.co/card', linkPreview: { url: 'https://example.com/a', title: 't', domain: 'example.com', imageUrl: null } }))).toBe('Big news')
  // A reply: its leading mentions are the Replying to line, not text.
  const reply = post({ text: '@adapark @lin_dev fair point. I deleted the thread.', replyTo: 'adapark' })
  expect(read(reply)).toBe('fair point. I deleted the thread.')
  expect(replyingTo(reply)).toEqual(['adapark', 'lin_dev'])
  expect(replyingLine(['adapark', 'lin_dev'])).toBe('@adapark and @lin_dev')
  expect(replyingLine(['a', 'b', 'c'])).toBe('@a and 2 others')
  expect(replyingTo(post({ text: 'thanks!', replyTo: 'adapark' }))).toEqual(['adapark'])
  // A mention inside the text stays.
  expect(read(post({ text: 'Credit to @ruicosta for the fix', replyTo: null }))).toBe('Credit to @ruicosta for the fix')
  // Hashtags and cashtags are links, as on X; a number alone is not a tag.
  expect(segmentsOf('Go #Starship and $TSLA, not #1').filter(one => one.kind === 'tag').map(one => (one.kind === 'tag' ? one.tag : ''))).toEqual(['#Starship', '$TSLA'])
  // X's repost count takes in the quote posts (9,853 reposts and 553 quotes read 10K).
  expect(compact(shownReposts({ replies: null, reposts: 9853, likes: null, quotes: 553, bookmarks: null, views: null }) ?? 0)).toBe('10K')
  expect(profileCount(412_345)).toBe('412.3K')
  expect(profileCount(139_009)).toBe('139K')
})

test('numbers, ages and text read as X writes them', () => {
  // As X writes counts under a post: cut, never rounded; one decimal under 10 of a unit (checked on x.com).
  expect([999, 1000, 2412, 3181, 10_406, 34_567, 99_233, 139_009, 488_211, 999_950, 1_200_000, 5_258_953].map(compact)).toEqual(['999', '1K', '2.4K', '3.1K', '10K', '34K', '99K', '139K', '488K', '999K', '1.2M', '5.2M'])
  const now = Date.parse('2026-11-25T12:00:00Z')
  expect(age('2026-11-25T11:59:30Z', now)).toBe('now')
  expect(age('2026-11-25T11:15:00Z', now)).toBe('45m')
  expect(age('2026-11-25T02:00:00Z', now)).toBe('10h')
  // From a day on, X writes the date (a quoted post from Nov 25 reads "Nov 25" on Nov 28; checked on x.com).
  expect(age('2026-11-22T12:00:00Z', now)).toBe('Nov 22')
  expect(age('2026-11-24T13:00:00Z', now)).toBe('23h')
  expect(age('2026-10-02T12:00:00Z', now)).toBe('Oct 2')
  expect(age('2025-10-02T12:00:00Z', now)).toBe('Oct 2, 2025')
  expect(segmentsOf('hi @adapark see https://example.com.').map(one => one.kind)).toEqual(['text', 'mention', 'text', 'link', 'text'])
  expect(postMarkdown(segmentsOf('**not bold** @adapark\nnext'))).toBe('\\*\\*not bold\\*\\* [@adapark](https://x.com/adapark)  \nnext')
})

test('pictures are the real assets and fit an Svg', () => {
  expect(grokMark(16, 20)).toContain('data:image/png;base64,')
  // X's own action-bar icons (x.com's icon-* symbols), where X has one.
  expect(xIcon('heart')).toContain('viewBox="0 0 24 24"')
  expect(xIcon('heart')).toContain('M17.06 3a5.7 5.7')
  expect(xIcon('map-pin')).toContain('viewBox="0 0 300 300"')
  expect(verifiedBadge('blue')).toContain('#1d9bf0')
  expect(verifiedBadge('business')).toContain('#e2b719')
  expect(avatar(null, 40, 'adapark', 'k')).toContain('>A<')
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
  expect(note).toContain('Grok Bot job g1 ("Launch posts") finished: Found 4 posts about the launch.')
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
  on('session.info', () => ({ value: { platform: 'macos' as const, transcriptPath: '/home/me/.claude/t.jsonl' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__grok-bot__grok' } }))
  on('command.register', () => ({ value: { command: 'grok-bot' } }))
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
  plugin: 'grok-bot',
  component: 'ToolUse',
  props: { tool_use_id: 'toolu_x', tool: 'mcp__grok-bot__grok', input: {}, isRunning: false, isErrored: false, isInterrupted: false, bodyColumns: 60, scroll: { offset: 0, bodyRows: 40 } },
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
  const started = await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_x', title: 'Launch posts', task: 'Find the launch posts', onX: true })
  expect(String(started.result)).toContain('Started Grok Bot job g1 ("Launch posts") with Grok Bot')
  for (let i = 0; i < 20 && sent.length === 0; i += 1) await clock.advance(250)

  // The webhook got the envelope, with the bearer key and a callback to this job.
  expect(sent[0]?.url).toBe('https://hook.example/run')
  expect(sent[0]?.init.headers?.authorization).toBe('Bearer key_1')
  const envelope = JSON.parse(sent[0]?.init.body ?? '{}')
  expect(envelope.callback.url).toMatch(/^https:\/\/quick\.trycloudflare\.com\/secret\/gbjob_[a-f0-9]{32}$/)

  for (let i = 0; i < 20 && submitted.length === 0; i += 1) await clock.advance(1000)
  expect(submitted[0]).toContain('Grok Bot job g1 ("Launch posts") finished')

  for (const surface of ['desktop', 'terminal', 'mobile'] as const) {
    const card = await $.ui.mount({ ...CARD, surface } as never)
    expect((await card.find({ type: 'Text', text: 'Launch posts' }))?.text).toBe('Launch posts')
    expect((await card.find({ type: 'Text', text: 'Found 4 posts about the launch.' }))?.text).toBe('Found 4 posts about the launch.')
    // The cards are the posts themselves: no Grok label on the best match, and Grok's notes stay out.
    expect(await card.find({ type: 'Text', text: /Best match/ })).toBe(undefined)
    expect(await card.find({ type: 'Text', text: /The launch post itself/ })).toBe(undefined)
    expect((await card.find({ type: 'Text', text: /^412\.3K Followers$/ }))?.text).toBe('412.3K Followers')
    // Three posts in the card; the fourth is one press away.
    expect((await card.find({ type: 'Text', text: 'Show all 4 posts' }))?.text).toBe('Show all 4 posts')
    // A post with a photo starts as a short preview: X's "Show more" under its text, a real Button inside the card.
    expect((await card.find({ type: 'Button', key: 'card-g1-t-p0-card-fold-btn' }))?.text).toBe('Show more')
    expect((await card.findAll({ type: 'Client' })).filter(one => String(one.key).includes('fold'))).toEqual([])
    // Pressed, it opens the post in place and reads "Show less"; pressed again, the preview is back.
    await card.press({ key: 'card-g1-t-p0-card-fold-btn' })
    await clock.advance(100)
    expect((await card.find({ type: 'Button', key: 'card-g1-t-p0-card-fold-btn' }))?.text).toBe('Show less')
    await card.press({ key: 'card-g1-t-p0-card-fold-btn' })
    await clock.advance(100)
    expect((await card.find({ type: 'Button', key: 'card-g1-t-p0-card-fold-btn' }))?.text).toBe('Show more')

    // The chat card is native everywhere: name, handle and age, and the stat row as X counts.
    expect((await card.findAll({ type: 'Text', text: 'Ada Park' })).length).toBe(2)
    expect((await card.find({ type: 'Text', text: /^@adapark · / }))?.text).toMatch(/^@adapark · .*15h$/)
    expect((await card.find({ type: 'Link', text: /15h/ }))?.props.href).toBe('https://x.com/adapark/status/1900000000000000101')
    for (const count of ['312', '98', '2.4K', '488K', '120']) expect((await card.find({ type: 'Text', text: new RegExp(`^${count.replace('.', '\\.')}$`) }))?.text).toBe(count)
    expect(await card.find({ type: 'Text', text: /Fourth/ })).toBe(undefined)
    expect((await card.findAll({ type: 'Svg' })).some(one => String(one.props.alt).startsWith('Post by '))).toBe(false)
    if (surface !== 'terminal') {
      const alts = (await card.findAll({ type: 'Svg' })).map(one => one.props.alt)
      expect(alts).not.toContain('Grok')
      for (const alt of ['Verified (blue)', 'Verified (business)', 'X', 'comment', 'arrows-cw', 'heart', 'chart-bars', 'bookmark']) expect(alts).toContain(alt)
    }
    await card.unmount()
  }

  // The pane shows every post and Grok's answer.
  const pane = await $.ui.mount({
    plugin: 'grok-bot',
    component: 'Pane',
    requestId: 'grok-bot',
    surface: 'desktop',
    props: { title: 'Grok Bot', isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  // The task's row: the X mark for an X search (not the Grok mark), the title over Grok's summary, its time, Open.
  const rowAlts = (await pane.findAll({ type: 'Svg' })).map(one => String(one.props.alt))
  expect(rowAlts).toContain('X')
  expect(rowAlts.some(alt => alt === 'Grok')).toBe(false)
  expect((await pane.find({ type: 'Text', text: /^\d+s$/ }))?.text).toMatch(/^\d+s$/)
  await pane.press({ key: 'open-g1' })
  await clock.advance(200)
  expect((await pane.find({ type: 'Text', text: 'Posts · 4' }))?.text).toBe('Posts · 4')
  // The pane draws each post as X's embedded tweet, HTML in an SVG.
  const embeds = (await pane.findAll({ type: 'Svg' })).filter(one => String(one.props.alt).startsWith('Post by '))
  expect(embeds.length).toBe(4)
  expect(embeds[0]?.props.alt).toMatch(/^Post by Ada Park \(@adapark\): Okay, let's have an honest conversation/)
  const first = String(embeds[0]?.props.source)
  // A long post starts as a short preview (its photo a short strip) with X's "Show more" on its own line under the text.
  expect(first).toContain('<span class="fold">Show more</span>')
  expect(await pane.find({ type: 'Button', key: 'posts-p0-fold' })).toBe(undefined)
  // Only this post is long, so there's nothing for "Expand all" to do.
  expect(await pane.find({ type: 'Button', key: 'posts-head-btn' })).toBe(undefined)
  const foldTap = async () => {
    await pane.pointer({ type: 'up', x: 1, y: 1, button: 'left', in: 'posts-p0-card-fold-tap' } as never)
    await clock.advance(100)
    return String((await pane.findAll({ type: 'Svg' })).find(one => String(one.props.alt).startsWith('Post by Ada'))?.props.source)
  }
  // Opened, the link reads "Show less"; pressed again, the preview is back.
  expect(await foldTap()).toContain('<span class="fold">Show less</span>')
  expect(await foldTap()).toContain('<span class="fold">Show more</span>')
  // The link's click area is placed in px, not rows: a see-through spacer as tall as the card down to 8 px over the link pushes it down.
  const spacers = (await pane.findAll({ type: 'Svg' })).filter(one => one.props.alt === "Space over the post's Show more")
  expect(spacers.length).toBe(1)
  // The card draws the link 4 px under its text; the spacer ends 8 px above it.
  const shaped = resultsOf(JSON.parse(SHAPED_REPLY).data).posts[0]
  if (shaped === undefined) throw new Error('no post')
  const { foldTop } = layoutOf({ post: shaped, width: 425, avatar: null, media: [null], quotedAvatar: null, quotedMedia: [], offsetMinutes: 0, bar: true, id: 'p', isPreview: true, fold: 'more' })
  if (foldTop === null) throw new Error('no fold')
  // Under the pointer, the card's hover layer underlines "Show more" where the card draws it, as X underlines a link;
  // card, hover layer and spacer are all drawn at the card's own pixel size, so they line up.
  const cardSvg = (await pane.findAll({ type: 'Svg' })).find(one => String(one.props.alt).startsWith('Post by Ada'))
  const hover = (await pane.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Highlighted' && /text-decoration:underline/.test(String(one.props.source)))
  expect(String(hover?.props.source)).toContain(`<foreignObject x="17" y="${foldTop}"`)
  expect(String(hover?.props.source)).toContain('>Show more</span>')
  for (const one of [cardSvg, hover]) expect([one?.props.width, one?.props.height]).toEqual([425, Number(String(cardSvg?.props.source).match(/height="(\d+)"/)?.[1])])
  expect(spacers[0]?.props.width).toBe(425)
  // A card without "Show more" has the tint alone.
  expect(hoverTint(400, 200)).not.toContain('foreignObject')
  // Nothing is drawn over the link but its underline: the hover layer has no pill.
  expect((await pane.findAll({ type: 'Svg' })).filter(one => one.props.alt === 'Highlighted' && /class="fold"/.test(String(one.props.source)))).toEqual([])
  expect(String(spacers[0]?.props.source)).toContain(`height="${foldTop - 8}"`)

  // Every point of the card lands on a Client: "Show more" (and 8 px around it) folds, everything else opens the
  // post on X. Checked at every row height from 16 to 20 px, folded and opened, since the app doesn't say which.
  const W = Math.floor(48 * 8.9) - 2
  for (const state of ['preview', 'opened'] as const) {
    if (state === 'opened') await pane.pointer({ type: 'up', x: 1, y: 1, button: 'left', in: 'posts-p0-card-fold-tap' } as never)
    await clock.advance(100)
    const card = (await pane.findAll({ type: 'Box' })).find(one => one.key === 'posts-p0-card') as unknown as Drawn
    const top = layoutOf({ post: shaped, width: W, avatar: null, media: [null], quotedAvatar: null, quotedMedia: [], offsetMinutes: 0, bar: true, id: 'p', isPreview: state === 'preview', fold: state === 'preview' ? 'more' : 'less' })
    if (top.foldTop === null) throw new Error('no fold')
    // The card is drawn at its own pixel size, W wide, not stretched to the pane's 427 px.
    const scale = 1
    const label = { x0: 17 * scale, x1: (17 + 77) * scale, y0: top.foldTop * scale, y1: (top.foldTop + 20) * scale }
    for (const rowPx of [16, 17, 18, 19, 20]) {
      const painted = paint(card, 48 * 8.9, rowPx)
      const cardH = top.height * scale
      const wrong: string[] = []
      for (let y = 1; y < cardH - 1; y += 3) {
        for (let x = 1; x < W - 1; x += 4) {
          const hit = onTop(painted, x, y)
          const module = String(hit?.props.module ?? '')
          const inLabel = x > label.x0 && x < label.x1 && y > label.y0 && y < label.y1
          // Beyond the label's reach, plus a column and the rounding of two rows.
          const nearLabel = x < label.x1 + 8 + 8.9 && y > label.y0 - 8 - 1 && y < label.y0 - 8 + 2 * 20 + 1
          if (hit?.type !== 'Client') wrong.push(`${x},${y}: ${hit?.type ?? 'nothing'} on top`)
          else if (inLabel && !module.endsWith('tap.ts')) wrong.push(`${x},${y}: the label opens instead of folding`)
          else if (!nearLabel && !module.endsWith('press.ts')) wrong.push(`${x},${y}: ${module} instead of opening on X`)
        }
      }
      expect([state, rowPx, wrong.slice(0, 5)]).toEqual([state, rowPx, []])
    }
  }
  await pane.pointer({ type: 'up', x: 1, y: 1, button: 'left', in: 'posts-p0-card-fold-tap' } as never)
  await clock.advance(100)
  expect(first.length).toBeLessThan(131072)
  for (const part of ['<foreignObject', 'Ada Park', '@adapark', '12:55 PM · Nov 24, 2026']) expect(first).toContain(part)
  // Nothing in the picture looks clickable: no Follow, info button, action row or replies button.
  for (const part of ['>Follow<', 'infolink', 'class="actions"', 'Read 312 replies']) expect(first).not.toContain(part)
  // The foot as X's post page has it, on one 12 px step: the time, a hairline, then the counts in X's own
  // icons (20 px, 4 px to the count) in equal cells. No buttons.
  for (const part of ['class="foot"', 'row-gap:12px', 'class="when"', 'class="rule"', 'grid-template-columns:repeat(var(--n),1fr)', 'style="--n:5"', '.stat{display:flex;align-items:center;gap:4px', '<span>312</span>', '<span>98</span>', '<span>2.4K</span>', '<span>488K</span>', '<span>120</span>', 'M1.75 10a8 8 0 0 1 8-8h4.37', 'M6 21H4V11h2z']) expect(first).toContain(part)
  for (const part of ['View on X', '>Copy<']) expect(first).not.toContain(part)
  expect((await pane.findAll({ type: 'Button' })).filter(one => /Copy/.test(one.text))).toEqual([])
  // The card is the control: a click opens the post on X...
  const presses = (await pane.findAll({ type: 'Client' })).filter(one => String(one.props.module).endsWith('press.ts'))
  // One opener per short post; the long one's covers the card in three parts around its "Show more".
  expect(presses.map(one => String(one.key).replace(/^posts-p(\d+)-card-.*$/, '$1'))).toEqual(['0', '0', '0', '1', '2', '3'])
  await pane.pointer({ type: 'up', x: 10, y: 10, button: 'left', in: String(presses[0]?.key) } as never)
  await clock.advance(100)
  expect(opened).toEqual(['https://x.com/adapark/status/1900000000000000101'])
  // A right-click does nothing: there's no menu.
  await pane.pointer({ type: 'down', x: 6, y: 9, button: 'right', in: String(presses[1]?.key) } as never)
  await clock.advance(100)
  expect(opened.length).toBe(1)
  expect([copied, toasts]).toEqual([[], []])
  expect((await pane.findAll({ type: 'Svg' })).filter(one => /Open on X|Copy link/.test(String(one.props.alt)))).toEqual([])
  expect(String(embeds[1]?.props.source)).toContain('class="quoted"')
  expect(String(embeds[1]?.props.source)).toContain('#e2b719')
  // Each embed is the post alone: no Grok label on the best match, and no note floats above it.
  for (const embed of embeds) expect(String(embed.props.source)).not.toMatch(/Best match|class="ctx"/)
  expect(await pane.find({ type: 'Text', text: /Best match|The launch post itself/ })).toBe(undefined)
  await pane.unmount()
})

test('without cloudflared the call says how to install it, and nothing is sent', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 })
  const sent: string[] = []
  const submitted: string[] = []
  const bots = JSON.stringify({ bots: [{ name: 'Grok Bot', webhookUrl: 'https://hook.example/run', webhookSecret: 'key_1' }] })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { platform: 'macos' as const, transcriptPath: '/home/me/.claude/t.jsonl' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__grok-bot__grok' } }))
  on('command.register', () => ({ value: { command: 'grok-bot' } }))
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
  const started = await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_y', title: 'X', task: 'Find it', onX: true })
  expect(String(started.result)).toContain('Started Grok Bot job g1')
  for (let i = 0; i < 20 && submitted.length === 0; i += 1) await clock.advance(250)
  expect(submitted[0]).toContain('Grok Bot job g1 ("X") failed')
  expect(submitted[0]).toContain('brew install cloudflared')
  expect(sent.length).toBe(0)
})

test('a call without onX is refused, and nothing is sent', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-11-25T12:00:00Z') })
  const { sent } = engine(on, SHAPED_REPLY)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const started = await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_z', title: 'Launch posts', task: 'Find the launch posts' })
  expect(String(started.result)).toContain('Grok Bot needs `onX`')
  expect(sent.length).toBe(0)
})

test("the embed's height matches what Chromium lays out (checked at 400, 520, 800 and 1000 px)", () => {
  const post = resultsOf({
    posts: [
      {
        id: '1900000000000000201',
        text: 'Okay this is pretty funny. Our app got blamed for a slowdown…that we weren’t even causing?\n\nA much heavier background sync from another tool got attributed to us 💀 https://t.co/NMMRjfxzND',
        createdAt: '2026-11-25T22:26:08.000Z',
        author: { name: 'Ada Park', username: 'adapark', verified: 'blue' },
        metrics: { replies: 66, likes: 534 },
        quoted: {
          id: '1900000000000000202',
          text: "@adapark @lin_dev fair point. I deleted the thread. my profiler rolled child processes into the parent total, so another tool's sync traffic got blamed on Lumen when it started up. didn't want wrong numbers floating around, my bad on that.",
          author: { name: 'Rui Costa', username: 'ruicosta' },
        },
      },
    ],
  }).posts[0]
  if (post === undefined) throw new Error('no post')
  const input = { post, avatar: null, media: [], quotedAvatar: null, quotedMedia: [], offsetMinutes: -480, id: 'p' }
  // The trailing t.co link is the quoted post's own, which X hides, so the text is 6 lines at 400 px (checked in Chromium).
  expect(layoutOf({ ...input, width: 400 })).toMatchObject({ bodyLines: 6, height: 519 })
  expect(layoutOf({ ...input, width: 520 })).toMatchObject({ bodyLines: 5, height: 475 })
  expect(layoutOf({ ...input, width: 400, maxLines: 3 }).bodyLines).toBe(3)
  // A preview: four lines with words (the blank between the paragraphs doesn't count, so 5 drawn), the quoted post at two.
  const preview = layoutOf({ ...input, width: 400, isPreview: true })
  expect(preview).toMatchObject({ bodyLines: 5, isCut: true, quotedLines: 2, quotedMediaHeight: 0 })
  expect(preview.height).toBeLessThan(519)
  // With X's foot, the quoted post has no margin under it, so the body isn't stretched and "Show more" sits where
  // the hover underline is drawn (checked in Chromium).
  expect(layoutOf({ ...input, width: 400, bar: true }).height).toBe(469)
  // The card fills a wide pane (no longer stopping at X's 550 px), its lines still as Chromium draws them.
  expect(layoutOf({ ...input, width: 800, bar: true })).toMatchObject({ width: 800, bodyLines: 4, quotedLines: 3, height: 381 })
  expect(layoutOf({ ...input, width: 1000, bar: true })).toMatchObject({ width: 1000, bodyLines: 3, quotedLines: 2, height: 337 })
  // A photo stops growing at the height it has in a 550 px card; a wider card crops it, as X does.
  const photo = { ...post, quoted: null, media: [{ type: 'photo' as const, url: 'https://pbs.twimg.com/media/a.jpg', alt: null }] }
  expect(layoutOf({ ...input, post: photo, media: [{ data: 'x', width: 600, height: 1200 }], width: 1000, bar: true }).mediaHeight).toBe(688)
  expect(layoutOf({ ...input, post: photo, media: [null], width: 1000, bar: true }).mediaHeight).toBe(542)
  expect(layoutOf({ ...input, width: 400, bar: true, isPreview: true, maxLines: 4, fold: 'more' })).toMatchObject({ height: 409, foldTop: 197 })
  expect(isLongPost(post, 400)).toBe(true)
  expect(isLongPost({ ...post, text: 'Short.', quoted: null, media: [] }, 400)).toBe(false)
  // The cut never lands on a blank line: two short paragraphs fit whole, with nothing to open.
  const twoParagraphs = { ...post, text: 'I just removed the old crash reporter from Lumen.\n\nHere’s the PR:', quoted: null }
  expect(layoutOf({ ...input, post: twoParagraphs, width: 400, isPreview: true })).toMatchObject({ bodyLines: 4, isCut: false })
  expect(isLongPost(twoParagraphs, 400)).toBe(false)
  // ...and where the limit falls just before a blank line, the cut is on the line with words above it.
  const cutAtGap = { ...post, text: 'One.\nTwo.\nThree.\nFour.\n\nFive.', quoted: null }
  expect(layoutOf({ ...input, post: cutAtGap, width: 400, isPreview: true })).toMatchObject({ bodyLines: 4, isCut: true })
  // A cut preview ends in "…" as X cuts a post, clamped at the 5 lines it draws (the blank one included), with no fade.
  const faded = embedSvg({ ...input, width: 400, isPreview: true, fold: 'more', bar: true }).source
  expect(faded).toContain('<p class="body clamp" style="-webkit-line-clamp:5"')
  expect(faded).not.toContain('mask-image')
  // "Show more" sits 4 px under the text on its own 20 px line, adding 24 px.
  const folded = layoutOf({ ...input, width: 400, isPreview: true, fold: 'more' })
  expect(folded.foldTop).toBe(1 + 12 + 60 + 5 * 24 + 4)
  expect(folded.height - layoutOf({ ...input, width: 400, isPreview: true }).height).toBe(24)
  expect(faded).toContain('class="foldrow"')
  expect(faded.indexOf('class="foldrow"')).toBeGreaterThan(faded.indexOf('class="bodywrap"'))
  expect(faded.indexOf('class="foldrow"')).toBeLessThan(faded.indexOf('class="quoted"'))
  expect(embedTime('2026-11-25T22:26:08.000Z', -480)).toBe('2:26 PM · Nov 25, 2026')
  expect(embedTime('2026-11-25T08:05:00.000Z', 0)).toBe('8:05 AM · Nov 25, 2026')
  expect([534, 4329, 1_250_000].map(embedCount)).toEqual(['534', '4.3K', '1.2M'])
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
  // The body holds still at the centre (it would hop out of a small slot); only the eyes move, inside it.
  expect(new Set(body).size).toBe(1)
  for (const n of eyes.join(' ').match(/-?\d+(\.\d+)?/g) ?? []) expect(Math.abs(Number(n) - 20)).toBeLessThan(12.5)
  const svg = faceSvg(24, 'card')
  expect(svg).toContain(`dur="${FACE_WORKING.seconds}s" repeatCount="indefinite"`)
  expect(svg).toContain('mask="url(#fm-card)"')
  expect(svg.length).toBeLessThan(131072)
  // Each redraw starts the loop where it is now, not at its start (the surface rebuilds the image).
  expect(faceSvg(24, 'card', 5.3)).toContain('begin="-5.3s"')
  expect(faceSvg(24, 'card', FACE_WORKING.seconds + 1)).toContain('begin="-1s"')
  expect(faceSvg(24, 'card', 1_764_000_000.25)).toMatch(/begin="-\d+(\.\d+)?s"/)
})

test('a photo at its full budget still fits one Svg, its data written once', () => {
  const data = `data:image/jpeg;base64,${'A'.repeat(80000 - 23)}`
  const frame = mediaFrame({ source: `<svg><image href="${data}"/></svg>`, width: 600, height: 400 }, 504, 284, 'p')
  expect(frame.split(data).length - 1).toBe(1)
  expect(frame.length).toBeLessThan(131072)
})

test("the status line shimmers as the Grok Bot app's does", () => {
  const line = shimmerSvg('Searching X <fast> & wide', 320)
  expect(line.source).toContain('animation:sh 2.2s steps(60,end) -0s infinite')
  // A redraw rebuilds the picture: it starts where the sweep is at that moment, so it carries on.
  expect(shimmerSvg('Searching', 320, 3.3).source).toContain('steps(60,end) -1.1s infinite')
  expect(line.source).toContain('background-size:200% 100%')
  expect(line.source).toContain('Searching X &lt;fast&gt; &amp; wide')
  expect(shimmerSvg('x'.repeat(400), 120).width).toBe(120)
})

test('while Grok works, the card shows the working face and a shimmering status on desktop, the mark elsewhere', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-25T12:00:00Z') })
  engine(on, null)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_x', title: 'Launch posts', task: 'Find the launch posts', onX: true })
  for (let i = 0; i < 8; i += 1) await clock.advance(250)

  const desktop = await $.ui.mount({ ...CARD, surface: 'desktop' } as never)
  const face = (await desktop.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Grok Bot is working')
  expect(String(face?.props.source)).toContain('repeatCount="indefinite"')
  // A running clock, from the first second.
  expect((await desktop.find({ type: 'Text', text: /^\d+:\d\d$/ }))?.text).toBe('0:02')
  const status = (await desktop.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Grok Bot is on it')
  expect(String(status?.props.source)).toContain('steps(60,end)')
  await desktop.unmount()

  const mobile = await $.ui.mount({ ...CARD, surface: 'mobile' } as never)
  // Where nothing animates, the same face holds still.
  const still = (await mobile.findAll({ type: 'Svg' })).find(one => one.props.alt === 'Grok Bot is working')
  expect(String(still?.props.source)).toContain('mask="url(#fs-')
  expect(String(still?.props.source)).not.toContain('<animate')
  expect(still?.props.isInteractive).toBe(undefined)
  expect((await mobile.find({ type: 'Text', text: 'Grok Bot is on it' }))?.text).toBe('Grok Bot is on it')
  await mobile.unmount()

  // The band: the face on the title's line, and Open as plain Text with a click block over it, not a native Button
  // (desktop draws a Button's label above the Text beside it).
  const band = await $.ui.mount({ plugin: 'grok-bot', component: 'AbovePrompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} } } as never)
  expect((await band.findAll({ type: 'Svg' })).map(one => one.props.alt)).toEqual(['Grok Bot is working', 'Grok Bot is on it'])
  expect((await band.find({ type: 'Text', text: 'Open' }))?.text).toBe('Open')
  expect(await band.find({ type: 'Button' })).toBe(undefined)
  expect((await band.findAll({ type: 'Client' })).some(one => String(one.props.module).endsWith('tap.ts'))).toBe(true)
  await band.unmount()

  // The app redraws the band once a second and rebuilds its pictures each time, even identical ones, and a rebuilt
  // picture starts its animation over. So each redraw starts the face and the shimmer where their loops are now:
  // a second later, a second further on (a fixed start point replayed the same second of the loop).
  const starts = async () => {
    const view = await $.ui.mount({ plugin: 'grok-bot', component: 'AbovePrompt', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 80, scroll: { offset: 0, bodyRows: 6 }, view: {} } } as never)
    const drawn = (await view.findAll({ type: 'Svg' })).map(one => String(one.props.source))
    await view.unmount()

    return { face: Number(drawn[0]?.match(/begin="-([\d.]+)s"/)?.[1]), shimmer: Number(drawn[1]?.match(/steps\(60,end\) -([\d.]+)s/)?.[1]) }
  }
  const first = await starts()
  await clock.advance(1000)
  const second = await starts()
  const ahead = (a: number, b: number, loop: number) => Math.round(((((b - a) % loop) + loop) % loop) * 10) / 10
  expect(ahead(first.face, second.face, FACE_WORKING.seconds)).toBe(1)
  expect(ahead(first.shimmer, second.shimmer, 2.2)).toBe(1)

  // The clock counts each second: a minute on, it reads 1:03, and the card redraws by itself each second.
  await clock.advance(60000)
  const later = await $.ui.mount({ ...CARD, surface: 'desktop' } as never)
  expect((await later.find({ type: 'Text', text: /^\d+:\d\d$/ }))?.text).toBe('1:03')
  await clock.advance(1000)
  expect((await later.find({ type: 'Text', text: /^\d+:\d\d$/ }))?.text).toBe('1:04')
  await later.unmount()
  expect(clockOf(59_999)).toBe('0:59')
  expect(clockOf(3_723_000)).toBe('1:02:03')
})

test('a finished task off X shows the Grok Bot face held still', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-25T12:00:00Z') })
  const reply = JSON.stringify({ status: 'completed', summary: 'Wrote the haiku.', output: 'Autumn moonlight', data: {} })
  const { sent, submitted } = engine(on, reply)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_x', title: 'A haiku about autumn', task: 'Write a haiku about autumn', onX: false })
  for (let i = 0; i < 40 && submitted.length === 0; i += 1) await clock.advance(500)
  expect(submitted.length).toBe(1)
  // Off X, Grok gets the brief as Claude wrote it, and `data` is optional.
  const envelope = JSON.parse(sent[0]?.init.body ?? '{}')
  expect(envelope.task).toBe('Write a haiku about autumn')
  expect(envelope.callback.expectedBody.data).toContain('Optional')

  const pane = await $.ui.mount({
    plugin: 'grok-bot',
    component: 'Pane',
    requestId: 'grok-bot',
    surface: 'desktop',
    props: { title: 'Grok Bot', isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  // Motion means working: once done, the face holds still.
  const drawn = (await pane.findAll({ type: 'Svg' })).map(one => String(one.props.source))
  expect(drawn.some(source => source.includes('mask="url(#fs-'))).toBe(true)
  expect(drawn.some(source => source.includes('<animate'))).toBe(false)
  expect((await pane.findAll({ type: 'Svg' })).some(one => one.props.alt === 'X')).toBe(false)
  expect((await pane.find({ type: 'Text', text: 'Wrote the haiku.' }))?.text).toBe('Wrote the haiku.')
  await pane.unmount()
})

test('line counts follow what Chromium draws: San Francisco runs tighter than its raw widths', () => {
  // Measured in Chromium: this line is 371 px at 20 px (its raw widths add up to 391).
  const line = 'This is pretty funny our app got blamed for'
  expect(lineCount(line, 386, 20, SF_BODY20)).toBe(1)
  expect(lineCount(line, 360, 20, SF_BODY20)).toBe(2)
})

test('the action bar keeps every count at a normal width, and drops from the end only when the card is too narrow', () => {
  const post = resultsOf({ posts: [{ id: '1', text: 'hi', author: { name: 'Ada', username: 'adapark' }, metrics: { replies: 234, reposts: 99, likes: 4329, views: 247223, bookmarks: 282 } }] }).posts[0]
  if (post === undefined) throw new Error('no post')
  const at = (width: number) => embedSvg({ post, width, avatar: null, media: [], quotedAvatar: null, quotedMedia: [], offsetMinutes: 0, actions: false, bar: true, id: 'w' }).source
  for (const count of ['234', '99', '4.3K', '247K', '282']) expect(at(420)).toContain(`<span>${count}</span>`)
  expect(at(250)).not.toContain('<span>282</span>')
  expect(at(250)).toContain('<span>234</span>')
})
