import { expect, mock, test } from 'claude-code/testing'

import { clock as clockOf, completionNote, NOTE_DIGEST_POSTS, NOTE_OUTPUT_CAP, NOTE_POST_TEXT_CAP, NOTE_RAW_DATA_CAP, pagesOf } from '../hooks/register'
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
  expect(envelope.task).toContain('concise summary')
  expect(envelope.task).toContain('top 5–8')
  expect(envelope.task).toContain('data.posts')
  // Accounts come back only when the task asks about one, not for every post's author.
  expect(envelope.task).toContain('ONLY when the task itself asks about an account')
  expect(Object.keys(envelope.context ?? {})).toContain('responseFormat')
  expect(envelope.callback.expectedBody.output).toContain('Short markdown summary')
  expect(envelope.callback.expectedBody.data).toContain('{ posts, users }')
})

test('a task off X goes to Grok as written, without the X reply format', () => {
  const envelope = envelopeOf({ jobId: 'gbjob_2', bot: { id: 'b', name: 'Grok Bot' }, task: 'Write a haiku about autumn', context: { mood: 'calm' }, callbackUrl: 'https://x.trycloudflare.com/s/gbjob_2', isOnX: false })
  expect(envelope.task).toBe('Write a haiku about autumn')
  expect(envelope.context).toEqual({ mood: 'calm' })
  expect(envelope.callback.expectedBody.output).toContain('Concise')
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
  // Compact digest keeps handles, URLs and exact counts, and leaves UI-only image URLs out.
  expect(note).toContain('1. @adapark (Ada Park)')
  expect(note).toContain('views: 488211')
  expect(note).toContain('followers: 412345')
  expect(note).not.toContain('pbs.twimg.com')
  expect(note).not.toContain('grok_read')
})

test('long posts, extra posts and long answers are capped in the completion note, and empty off-X data is omitted', () => {
  const longText = `Start of a very long X post. ${'Detail sentence here. '.repeat(200)}END_MARKER`
  const longOutput = `Summary header.\n\n${'Analysis paragraph. '.repeat(250)}OUTPUT_END_MARKER`
  const rawPosts = Array.from({ length: NOTE_DIGEST_POSTS + 3 }, (_, i) => ({
    id: String(i + 1),
    url: `https://x.com/u${i + 1}/status/${i + 1}`,
    text: i === 0 ? longText : `Post number ${i + 1} with normal length.`,
    author: { name: `User ${i + 1}`, username: `u${i + 1}`, avatarUrl: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
    metrics: { likes: (i + 1) * 10, views: (i + 1) * 1000 },
  }))
  const { posts, users } = resultsOf({ posts: rawPosts })
  const note = completionNote({
    id: 'g2',
    n: 2,
    jobId: 'gbjob_long',
    title: 'Long thread',
    task: 't',
    botName: 'Grok Bot',
    toolUseId: null,
    status: 'done',
    current: null,
    summary: 'Found 11 posts.',
    output: longOutput,
    dataJson: JSON.stringify({ posts: rawPosts }),
    posts,
    users,
    error: null,
    startedAt: 0,
    endedAt: 1,
    isUnread: true,
    isReported: false,
  })
  expect(note.length).toBeLessThan(NOTE_OUTPUT_CAP + 4000)
  expect(note).not.toContain('END_MARKER')
  expect(note).not.toContain('OUTPUT_END_MARKER')
  expect(note).not.toContain('pbs.twimg.com')
  expect(note).toContain(`(${longText.length} chars)`)
  expect(note).toContain('more post')
  expect(note).toContain('Call grok_read with jobId "g2"')

  // Off-X job with empty data omits <grok_data> completely; non-empty raw data is capped.
  const baseOffX = {
    id: 'g3',
    n: 3,
    jobId: 'gbjob_offx',
    title: 'Off X',
    task: 't',
    botName: 'Grok Bot',
    toolUseId: null,
    status: 'done' as const,
    current: null,
    summary: 'Done.',
    output: 'Short answer.',
    posts: [],
    users: [],
    error: null,
    startedAt: 0,
    endedAt: 1,
    isUnread: true,
    isReported: false,
  }
  const emptyDataNote = completionNote({ ...baseOffX, dataJson: '{}' })
  expect(emptyDataNote).not.toContain('<grok_data>')
  expect(emptyDataNote).not.toContain('grok_read')

  const bigRaw = JSON.stringify({ items: 'x'.repeat(NOTE_RAW_DATA_CAP + 500) })
  const rawDataNote = completionNote({ ...baseOffX, dataJson: bigRaw })
  expect(rawDataNote).toContain('<grok_data>')
  expect(rawDataNote).toContain('…(cut;')
  expect(rawDataNote).toContain('Call grok_read with jobId "g3"')
})

test('grok_read retrieves full untruncated posts, output and users on demand while the UI keeps full posts', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-25T12:00:00Z') })
  const fullLongText = `Opening line of a long essay. ${'More context about the architecture. '.repeat(40)}FINAL SECRET SENTENCE`
  const fullLongOutput = `Concise takeaway.\n\n${'Extra detail. '.repeat(300)}FULL OUTPUT TAIL`
  const reply = JSON.stringify({
    status: 'completed',
    summary: 'Found 1 long post.',
    output: fullLongOutput,
    data: {
      posts: [
        {
          id: '1900000000000000999',
          url: 'https://x.com/adapark/status/1900000000000000999',
          text: fullLongText,
          createdAt: '2026-11-24T20:55:03.000Z',
          author: { name: 'Ada Park', username: 'adapark' },
          metrics: { likes: 900, views: 50000 },
          urls: [{ url: 'https://t.co/abc', expandedUrl: 'https://example.com/essay', displayUrl: 'example.com/essay' }],
        },
      ],
      users: [{ name: 'Ada Park', username: 'adapark', bio: 'Building @lumenapp', followersCount: 42000 }],
    },
  })
  const { submitted, registered } = engine(on, reply)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  expect(registered.find(one => one.name === 'grok_read')?.isDeferred).toBe(true)
  await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_r', title: 'Long essay', task: 'Find the essay post', onX: true })
  for (let i = 0; i < 20 && submitted.length === 0; i += 1) await clock.advance(1000)

  // The completion message shortened both the post and the output and pointed to grok_read.
  expect(submitted[0]).not.toContain('FINAL SECRET SENTENCE')
  expect(submitted[0]).not.toContain('FULL OUTPUT TAIL')
  expect(submitted[0]).toContain('Call grok_read with jobId "g1"')
  expect(submitted[0].length).toBeLessThan(NOTE_OUTPUT_CAP + NOTE_POST_TEXT_CAP + 1200)

  // The UI card still holds the full post when expanded ("Show more").
  const card = await $.ui.mount({ ...CARD, surface: 'desktop', props: { ...CARD.props, tool_use_id: 'toolu_r' } } as never)
  await card.press({ key: 'card-g1-t-p0-card-fold-btn' })
  await clock.advance(100)
  const cardTexts = (await card.findAll({ type: 'Markdown' })).map(one => String(one.props.text ?? ''))
  expect(cardTexts.some(text => text.includes('FINAL SECRET SENTENCE'))).toBe(true)
  await card.unmount()

  // grok_read returns the full original tweet, full output, and users on demand.
  const readPost = String((await $.tool.call({ tool: 'mcp__grok-bot__grok_read', tool_use_id: 'toolu_r1', jobId: 'g1', post: 1 } as never)).result)
  expect(readPost).toContain('FINAL SECRET SENTENCE')
  expect(readPost).toContain('https://example.com/essay')
  expect(readPost).toContain('views: 50000')
  expect(readPost).toContain('Third-party content')

  const readOutput = String((await $.tool.call({ tool: 'mcp__grok-bot__grok_read', tool_use_id: 'toolu_r2', jobId: 'g1', section: 'output' } as never)).result)
  expect(readOutput).toContain('FULL OUTPUT TAIL')

  const readUsers = String((await $.tool.call({ tool: 'mcp__grok-bot__grok_read', tool_use_id: 'toolu_r3', jobId: 'g1', section: 'users' } as never)).result)
  expect(readUsers).toContain('@adapark (Ada Park)')
  expect(readUsers).toContain('followers: 42000')

  const missingPost = String((await $.tool.call({ tool: 'mcp__grok-bot__grok_read', tool_use_id: 'toolu_r4', jobId: 'g1', post: 9 } as never)).result)
  expect(missingPost).toContain('Job g1 has 1 post (1–1).')

  const missingJob = String((await $.tool.call({ tool: 'mcp__grok-bot__grok_read', tool_use_id: 'toolu_r5', jobId: 'g99' } as never)).result)
  expect(missingJob).toContain('No Grok Bot job "g99"')
})

// ---------------------------------------------------------------------------
// End to end: Claude's call sends the job, the reply lands in the inbox, the card draws it.

const DATA = '/data'
const INBOX = `${DATA}/callbacks/inbox`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TestArgs = Parameters<Extract<Parameters<typeof test>[1], (...args: any[]) => any>>
type On = TestArgs[1]

/** A fake engine; with `picture`, every picture arrives as that JPEG (base64). */
function engine(on: On, replyBody: string | null, picture: string | null = null, recoveryStatus = 202) {
  const files = new Map<string, string>([
    ['/home/me/.config/grok-bot/bots.json', JSON.stringify({ bots: [{ name: 'Grok Bot', webhookUrl: 'https://hook.example/run', webhookSecret: 'key_1' }] })],
    [`${DATA}/callbacks/tunnel.json`, JSON.stringify({ pid: 4242, startedAt: 1, state: 'ready', url: 'https://quick.trycloudflare.com/secret' })],
  ])
  const sent: { url: string; init: { headers?: Record<string, string>; body?: string } }[] = []
  const submitted: string[] = []
  const openedUrls: string[] = []
  const registered: { name: string; isDeferred?: boolean }[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { platform: 'macos' as const, transcriptPath: '/home/me/.claude/t.jsonl' } }))
  on('tool.register', (_, e) => {
    const req = e as { name?: string; isDeferred?: boolean }
    if (req.name) registered.push({ name: req.name, isDeferred: req.isDeferred })

    return { value: { tool: `mcp__grok-bot__${req.name ?? 'grok'}` } }
  })
  on('command.register', () => ({ value: { command: 'grok-bot' } }))
  on('env.get', (_, e) => ({ value: (e as { name: string }).name === 'HOME' ? '/home/me' : undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: DATA, CLAUDE_PLUGIN_ROOT: '/mod' } }))
  on('fs.exists', (_, e) => {
    const path = String((e as { path: string }).path)

    return { value: files.has(path) || path === INBOX }
  })
  on('fs.read', (_, e) => {
    const path = String((e as { path: string }).path)
    if (picture !== null && /\.(jpg|raw)$/.test(path)) return { value: { base64: picture } }

    return { value: files.get(path) ?? '' }
  })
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

    return { value: { exitCode: argv[0] === '/usr/bin/curl' && picture === null ? 1 : 0, stdout: argv[0] === '/bin/date' ? '-0800\n' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('http.fetch', (_, e) => {
    const { url, init } = e as { url: string; init: { headers?: Record<string, string>; body?: string } }
    sent.push({ url, init })

    const status = sent.length === 1 ? 202 : recoveryStatus

    return { value: { status, ok: status < 300, headers: {}, text: '{}' } }
  })
  on('prompt.submit', (_, e) => {
    const text = (e as { text: string }).text
    submitted.push(text)

    return { text }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' as const } }))

  return { sent, submitted, files, openedUrls, registered }
}

const MINUTE = 60_000

async function waitingJob($: TestArgs[0], on: On, recoveryStatus = 202) {
  const clock = mock.clock(on, { now: 1_000 })
  const { sent, submitted, files } = engine(on, null, null, recoveryStatus)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_x', title: 'Launch posts', task: 'Find posts'.repeat(20) + 'tail', onX: true })
  for (let i = 0; i < 8; i += 1) await clock.advance(250)
  expect(sent.length).toBe(1)
  const { jobId } = JSON.parse(sent[0]!.init.body!)
  const reply = async (body: string) => {
    files.set(`${INBOX}/${jobId}.1.abc.json`, JSON.stringify({ jobId, body }))
    await clock.advance(5000)
  }

  return { clock, sent, submitted, files, jobId, reply }
}

test('after six quiet minutes Grok gets a check on the same job at the current callback address', async ($, on) => {
  const { clock, sent, submitted, files, jobId, reply } = await waitingJob($, on)
  files.set(`${DATA}/callbacks/tunnel.json`, JSON.stringify({ pid: 4243, state: 'ready', url: 'https://new.trycloudflare.com/secret' }))
  await clock.advance(6 * MINUTE + 5000)
  expect(sent.length).toBe(2)
  const check = JSON.parse(sent[1]!.init.body!)
  expect(check.jobId).toBe(jobId)
  expect(check.callback.expectedBody).toEqual(JSON.parse(sent[0]!.init.body!).callback.expectedBody)
  expect(check.callback.url).toBe(`https://new.trycloudflare.com/secret/${jobId}`)
  expect(check.task).toContain(jobId)
  expect(check.task).toContain(JSON.stringify('Find posts'.repeat(20)))
  expect(check.task).not.toContain('tail')
  files.set(`${INBOX}/${jobId}.2.abc.json`, JSON.stringify({ jobId, body: 'Late duplicate' }))
  await reply(SHAPED_REPLY)
  expect(submitted.length).toBe(1)
  expect(submitted[0]).toContain('Found 4 posts about the launch.')
})

test('a job answered normally sends just one request', async ($, on) => {
  const { clock, sent, submitted, reply } = await waitingJob($, on)
  await reply(SHAPED_REPLY)
  await clock.advance(7 * MINUTE)
  expect(submitted.length).toBe(1)
  expect(sent.length).toBe(1)
})

test('progress starts another six minutes of waiting', async ($, on) => {
  const { clock, sent, reply } = await waitingJob($, on)
  await clock.advance(5 * MINUTE)
  await reply('{"status":"progress","summary":"Searching X"}')
  await clock.advance(5 * MINUTE)
  expect(sent.length).toBe(1)
  await clock.advance(MINUTE + 5000)
  expect(sent.length).toBe(2)
})

test('Grok gets at most two checks before the original 30 minute deadline', async ($, on) => {
  const { clock, sent, submitted } = await waitingJob($, on)
  for (const count of [2, 3, 3, 3]) {
    await clock.advance(7 * MINUTE)
    expect(sent.length).toBe(count)
    expect(submitted.length).toBe(0)
  }
  await clock.advance(2 * MINUTE + 5000)
  expect(submitted[0]).toContain('No reply from Grok Bot in 30 minutes.')
})

test('a failed check leaves the job waiting for its answer', async ($, on) => {
  const { clock, sent, submitted, reply } = await waitingJob($, on, 503)
  await clock.advance(7 * MINUTE)
  expect(sent.length).toBe(2)
  expect(submitted.length).toBe(0)
  await reply(SHAPED_REPLY)
  expect(submitted[0]).toContain('Found 4 posts about the launch.')
})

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

test('a task with eight posts (videos, quoted posts, long text) opens in the pane', async ($, on) => {
  const clock = mock.clock(on, { now: Date.parse('2026-11-28T12:00:00Z') })
  const long = 'Introducing Lumen Tots, a companion for Lumen!\n\neverything you can do in Lumen, it can do better.\n\nit does the boring bits and only brings up the things that need you.\n\nif you use several computers, this is a lifesaver, trust me.\n\nname credit: @rui :)'
  const post = (n: number, extra: Record<string, unknown> = {}) => ({
    id: `19000000000000004${n}0`,
    url: `https://x.com/user${n}/status/19000000000000004${n}0`,
    text: n % 2 === 0 ? long : `Post ${n}: the Lumen MCP now works with any connector. Add it and drive your threads from there. https://t.co/abc${n}`,
    createdAt: '2026-11-20T11:44:11.000Z',
    author: { name: `User ${n}`, username: `user${n}`, avatarUrl: `https://pbs.twimg.com/profile_images/${n}/a_normal.jpg`, verified: 'blue' },
    metrics: { replies: 264, reposts: 58, likes: 2092, quotes: 60, bookmarks: 1028, views: 293810 },
    media: [{ type: 'video', url: `https://pbs.twimg.com/amplify_video_thumb/${n}/img/x.jpg` }],
    urls: [{ url: `https://t.co/abc${n}`, expandedUrl: `https://x.com/user${n}/status/19000000000000004${n}0/video/1`, displayUrl: `pic.x.com/abc${n}` }],
    isBestMatch: n === 0,
    note: 'A note on why it is here.',
    ...extra,
  })
  const quoted = { ...post(9), quoted: null }
  const reply = JSON.stringify({
    status: 'completed',
    summary: 'Found 8 posts.',
    output: `# Eight posts\n\n${'A long answer paragraph about integrations. '.repeat(160)}`,
    data: { posts: [post(0, { quoted }), post(1), post(2), post(3, { quoted, media: [] }), post(4), post(5), post(6), post(7)] },
  })
  // Every picture arrives, as a real JPEG.
  const { submitted } = engine(on, reply, JPEG)
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'mcp__grok-bot__grok', tool_use_id: 'toolu_x', title: 'Eight posts', task: 'Find posts about Lumen', onX: true })
  for (let i = 0; i < 40 && submitted.length === 0; i += 1) await clock.advance(500)
  expect(submitted.length).toBe(1)

  const pane = await $.ui.mount({
    plugin: 'grok-bot',
    component: 'Pane',
    requestId: 'grok-bot',
    surface: 'desktop',
    props: { title: 'Grok Bot', isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  await pane.press({ key: 'open-g1' })
  for (let i = 0; i < 20; i += 1) await clock.advance(500)
  expect((await pane.find({ type: 'Text', text: 'Posts · 8' }))?.text).toBe('Posts · 8')
  // Eight posts with photos are too heavy for one pane drawing (the desktop app drops one of about
  // 490,000 characters), so they come a page at a time, each page well under that.
  const drawn = async () => (await pane.findAll({ type: 'Svg' })).filter(one => String(one.props.alt).startsWith('Post by '))
  const weight = async () => (await drawn()).reduce((sum, one) => sum + String(one.props.source).length, 0)
  const first = await drawn()
  expect(first.length).toBeGreaterThan(0)
  expect(first.length).toBeLessThan(8)
  expect(first.every(one => String(one.props.source).includes('data:image/jpeg'))).toBe(true)
  expect(await weight()).toBeLessThan(300_000)
  expect(String((await pane.find({ type: 'Text', text: /^Posts 1–\d of 8$/ }))?.text)).toMatch(/^Posts 1–\d of 8$/)
  expect((await pane.find({ type: 'Text', text: '‹ Previous' }))?.props.dimColor).toBe(true)
  // Next shows the following posts, and so on to the last page.
  const seen = new Set(first.map(one => String(one.props.alt)))
  for (let i = 0; i < 8 && (await pane.find({ key: 'page-next' })) !== undefined; i += 1) {
    await pane.press({ key: 'page-next' })
    await clock.advance(200)
    for (const one of await drawn()) seen.add(String(one.props.alt))
    expect(await weight()).toBeLessThan(300_000)
  }
  expect(seen.size).toBe(8)
  expect((await pane.find({ type: 'Text', text: 'Next ›' }))?.props.dimColor).toBe(true)
  await pane.press({ key: 'page-back' })
  await clock.advance(200)
  expect(await pane.find({ key: 'page-next' })).not.toBe(undefined)
  await pane.unmount()
})

test('posts split into pages by what their pictures may weigh, at least one a page', () => {
  const post = (media: number, quoted = false) =>
    resultsOf({ posts: [{ id: String(media), text: 'hi', author: { name: 'Ada', username: 'adapark' }, media: Array.from({ length: media }, (_, i) => ({ type: 'photo', url: `https://pbs.twimg.com/media/${i}.jpg` })), quoted: quoted ? { id: 'q', text: 'q', author: { name: 'Rui', username: 'rui' } } : null }] }).posts[0]!
  // Text-only posts are light: eight fit one page.
  expect(pagesOf(Array.from({ length: 8 }, () => post(0)))).toEqual([[0, 8]])
  // Posts with photos fill a page in twos.
  expect(pagesOf([post(1), post(1, true), post(1), post(0)])).toEqual([[0, 2], [2, 4]])
  expect(pagesOf([])).toEqual([])
})

// A real JPEG (192 px), for tests that need pictures to arrive.
const JPEG = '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'
