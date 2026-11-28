// Grok Bot's wire protocol (the protocol name it expects) and the shapes
// the mod draws: posts and people. Pure functions, so the tests cover them.

import type { GrokMedia, GrokPost, GrokUser, GrokVerified } from '../types'

export const PROTOCOL = 'grok-bot/v1'
export const MAX_PAYLOAD_BYTES = 1024 * 1024

// ---------------------------------------------------------------------------
// Bots

export type BotDefinition = {
  id: string
  name: string
  webhookUrl: string
  webhookSecret: string
  description?: string
  isPrimary: boolean
  enabled: boolean
}

/** The bots in ~/.config/grok-bot/bots.json. */
export function botsOf(text: string | null): BotDefinition[] {
  if (text === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  const list = isRecord(parsed) && Array.isArray(parsed.bots) ? parsed.bots : []
  const bots: BotDefinition[] = []
  list.forEach((entry, index) => {
    if (!isRecord(entry)) return
    const name = str(entry.name)
    const webhookUrl = str(entry.webhookUrl)
    if (name === null || webhookUrl === null) return
    bots.push({
      id: str(entry.id) ?? `bot-${index + 1}`,
      name,
      webhookUrl,
      webhookSecret: typeof entry.webhookSecret === 'string' ? entry.webhookSecret.trim() : '',
      ...(str(entry.description) !== null ? { description: str(entry.description) as string } : {}),
      isPrimary: typeof entry.isPrimary === 'boolean' ? entry.isPrimary : index === 0,
      enabled: typeof entry.enabled === 'boolean' ? entry.enabled : true,
    })
  })

  return bots
}

/** The named bot, or the primary; a sentence saying why not otherwise. */
export function pickBot(bots: readonly BotDefinition[], selector: string | null): BotDefinition | string {
  const enabled = bots.filter(bot => bot.enabled)
  const names = enabled.map(bot => bot.name).join(', ')
  if (selector !== null && selector.trim() !== '') {
    const lower = selector.trim().toLowerCase()
    const found = bots.find(bot => bot.id === selector.trim() || bot.id.toLowerCase() === lower || bot.name.toLowerCase() === lower)
    if (found === undefined) return `There's no Grok Bot "${selector}".${names ? ` Configured: ${names}.` : ''}`
    if (!found.enabled) return `Grok Bot "${found.name}" is disabled.`

    return found
  }
  const primary = enabled.find(bot => bot.isPrimary) ?? enabled[0]

  return primary ?? 'No Grok Bot is set up.'
}

/** A Bearer key as people paste it: raw, `Bearer <key>` or `Authorization: Bearer <key>`. */
export function bearerOf(secret: string): string | null {
  let key = secret.trim().replace(/^authorization\s*:\s*/i, '').replace(/^bearer(?:\s+|$)/i, '').trim()
  if (key === '' || /[\s\u0000-\u001f\u007f]/.test(key)) return null

  return key
}

// ---------------------------------------------------------------------------
// What Grok is sent

/**
 * How Grok should shape posts and people, so the mod can draw them as X does.
 * Mirrors the X card model of the Grok Bot app itself.
 */
export const RESPONSE_FORMAT = {
  posts:
    'Array of every X post your answer is about, most relevant first. Each: { id, url, text (full, untruncated), createdAt (ISO 8601), ' +
    'author: { name, username, avatarUrl (profile_image_url), verified ("blue" | "business" | "government" | null) }, ' +
    'metrics: { replies, reposts, likes, quotes, bookmarks, views } (numbers; omit any you could not read), ' +
    'media: [{ type ("photo" | "video" | "gif"), url (the image, or a video\'s preview image), alt }], ' +
    'quoted (the quoted post in this same shape, or null), replyTo (username or null), ' +
    'linkPreview ({ url, title, domain, imageUrl } or null), isBestMatch (true for the single best match when you were asked to find one), note (one short line on why it is included, optional) }',
  users:
    'Array of X accounts, ONLY when the task itself asks about an account (its profile, bio, followers, following or post count). ' +
    'Never include an account just because it wrote, quoted or was mentioned in a post; for a task about posts, leave data.users out. Each:{ name, username, avatarUrl, verified, bio, location, url, joinedAt (ISO 8601), followersCount, followingCount, postsCount }',
} as const

export const TASK_SUFFIX = [
  '',
  '---',
  'Reply format: besides `output` (your full answer in markdown), put structured results in `data`:',
  `- data.posts: ${RESPONSE_FORMAT.posts}`,
  `- data.users: ${RESPONSE_FORMAT.users}`,
  'Use the X API values as you read them; do not round or abbreviate numbers. Leave data.posts or data.users out when none apply.',
].join('\n')

export type Envelope = {
  protocol: typeof PROTOCOL
  jobId: string
  bot: { id: string; name: string }
  task: string
  context?: Record<string, unknown>
  source: { interface: string }
  callback: {
    url: string
    method: 'POST'
    headers: Record<string, string>
    expectedBody: Record<string, string>
    instructions: string
  }
}

export function envelopeOf(input: {
  jobId: string
  bot: Pick<BotDefinition, 'id' | 'name'>
  task: string
  context: Record<string, unknown> | null
  callbackUrl: string
}): Envelope {
  return {
    protocol: PROTOCOL,
    jobId: input.jobId,
    bot: { id: input.bot.id, name: input.bot.name },
    task: input.task + TASK_SUFFIX,
    context: { ...(input.context ?? {}), responseFormat: RESPONSE_FORMAT },
    source: { interface: 'claude-code' },
    callback: {
      url: input.callbackUrl,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      expectedBody: {
        status: '"progress" | "completed" | "failed"',
        summary: 'Short one-line summary of progress or the final outcome',
        output: 'Full markdown or plain-text answer (optional on progress updates)',
        data: 'Structured JSON object: { posts, users } as described in the task',
        error: 'Optional error explanation when status is failed',
      },
      instructions:
        'Optionally HTTP POST JSON with {"status":"progress","summary":"..."} to callback.url for live status updates on long tasks. When finished, always HTTP POST your final result with status ("completed" or "failed"), summary, output and data (or plain text if JSON is unavailable).',
    },
  }
}

// ---------------------------------------------------------------------------
// What Grok sends back

export type CallbackStatus = 'progress' | 'completed' | 'failed'
export type Callback = { status: CallbackStatus; summary: string; output: string; data?: unknown; error?: string }

function firstLine(text: string, max: number): string {
  const line =
    text
      .split(/\r?\n/)
      .map(one => one.trim())
      .find(one => one.length > 0) ?? ''

  return line.length <= max ? line : `${line.slice(0, max - 1)}…`
}

function field(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }

  return undefined
}

function statusOf(record: Record<string, unknown>, hasError: boolean): CallbackStatus {
  const raw = field(record, ['status', 'outcome', 'state'])?.toLowerCase()
  if (raw === 'progress' || raw === 'running' || raw === 'in_progress' || raw === 'working') return 'progress'
  if (raw === 'failed' || raw === 'error' || raw === 'errored') return 'failed'
  if (raw === 'completed' || raw === 'ok' || raw === 'success' || raw === 'succeeded') return 'completed'
  if (record.ok === false || record.success === false) return 'failed'

  return hasError ? 'failed' : 'completed'
}

/** Grok's reply in whatever shape it chose: the exact schema, near-misses, other JSON, or plain text. */
export function parseCallback(bodyText: string): Callback {
  const trimmed = bodyText.trim()
  if (trimmed === '') return { status: 'completed', summary: 'Grok Bot completed with an empty response.', output: '' }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    parsed = undefined
  }
  if (!isRecord(parsed)) return { status: 'completed', summary: firstLine(trimmed, 180) || 'Grok Bot completed.', output: trimmed }

  const error = field(parsed, ['error', 'errorMessage', 'failure'])
  const status = statusOf(parsed, error !== undefined)
  const explicitOutput = field(parsed, ['output', 'result', 'response', 'answer', 'text', 'message', 'content'])
  const data = Object.hasOwn(parsed, 'data') ? parsed.data : undefined
  const explicitSummary = field(parsed, ['summary', 'title'])
  const output =
    explicitOutput ??
    (data !== undefined
      ? typeof data === 'string'
        ? data
        : JSON.stringify(data)
      : status === 'progress'
        ? (explicitSummary ?? '')
        : (error ?? JSON.stringify(parsed)))
  const summary =
    explicitSummary ??
    (firstLine(error ?? output, 180) || (status === 'failed' ? 'Grok Bot reported a failure.' : status === 'progress' ? 'Grok Bot is working.' : 'Grok Bot completed.'))

  return { status, summary, output, ...(data !== undefined ? { data } : {}), ...(error !== undefined ? { error } : {}) }
}

// ---------------------------------------------------------------------------
// Posts and people, from whatever keys Grok used

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\s*[\d,]+(\.\d+)?\s*$/.test(value)) return Number(value.replace(/,/g, ''))

  return null
}

function pick(record: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key]

  return undefined
}

const STATUS_URL = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d+)/i

/** An https URL on a host Grok's media and avatars come from; null for anything else. */
export function imageUrl(value: unknown): string | null {
  const url = str(value)
  if (url === null) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return null
    if (!/(^|\.)twimg\.com$/i.test(parsed.hostname)) return null

    return parsed.toString()
  } catch {
    return null
  }
}

/** A profile picture at a size that stays sharp at 40–56 px (X serves 48 px as `_normal`). */
export function avatarAt(url: string | null): string | null {
  return url === null ? null : url.replace(/_(normal|bigger|mini)(\.[a-z]+)$/i, '_200x200$2')
}

function verifiedOf(value: unknown, record: Record<string, unknown>): GrokVerified | null {
  const raw = typeof value === 'string' ? value.toLowerCase() : null
  if (raw === 'blue' || raw === 'business' || raw === 'government') return raw
  if (raw === 'gold' || raw === 'organization') return 'business'
  if (raw === 'grey' || raw === 'gray') return 'government'
  if (value === true) return 'blue'
  const type = str(record.verified_type)?.toLowerCase()
  if (type === 'business') return 'business'
  if (type === 'government') return 'government'
  if (type === 'blue' || record.is_blue_verified === true) return 'blue'

  return null
}

function websiteOf(value: unknown): string | null {
  const url = str(value)
  if (url === null || STATUS_URL.test(url) || /^https?:\/\/(www\.)?(x|twitter)\.com(\/|$)/i.test(url)) return null

  return /^https?:\/\//i.test(url) ? url : null
}

export function userOf(value: unknown): GrokUser | null {
  if (!isRecord(value)) return null
  const username = str(pick(value, ['username', 'handle', 'screen_name', 'screenName']))?.replace(/^@/, '') ?? null
  if (username === null) return null
  const metrics = isRecord(value.public_metrics) ? value.public_metrics : {}

  return {
    name: str(pick(value, ['name', 'displayName', 'display_name'])) ?? username,
    username,
    avatarUrl: avatarAt(imageUrl(pick(value, ['avatarUrl', 'avatar', 'profile_image_url', 'profileImageUrl', 'image']))),
    verified: verifiedOf(pick(value, ['verified', 'verifiedType']), value),
    bio: str(pick(value, ['bio', 'description'])),
    location: str(value.location),
    // The account's page on X; a `url` Grok gives that isn't X is the person's own website.
    url: `https://x.com/${username}`,
    website: websiteOf(pick(value, ['website', 'url'])),
    joinedAt: str(pick(value, ['joinedAt', 'created_at', 'createdAt'])),
    followersCount: num(pick(value, ['followersCount', 'followers', 'followers_count'])) ?? num(metrics.followers_count),
    followingCount: num(pick(value, ['followingCount', 'following', 'following_count'])) ?? num(metrics.following_count),
    postsCount: num(pick(value, ['postsCount', 'tweet_count', 'statuses_count'])) ?? num(metrics.tweet_count),
  }
}

function mediaOf(value: unknown): GrokMedia[] {
  if (!Array.isArray(value)) return []
  const media: GrokMedia[] = []
  for (const one of value) {
    const record: Record<string, unknown> = isRecord(one) ? one : { url: one }
    const kind = str(record.type)?.toLowerCase()
    const type: GrokMedia['type'] = kind === 'video' ? 'video' : kind === 'gif' || kind === 'animated_gif' ? 'gif' : 'photo'
    const url = imageUrl(pick(record, ['previewUrl', 'preview_image_url', 'url', 'imageUrl', 'media_url_https']))
    if (url === null) continue
    media.push({ type, url, alt: str(pick(record, ['alt', 'alt_text', 'altText'])) })
  }

  return media.slice(0, 4)
}

export function postOf(value: unknown, depth = 0): GrokPost | null {
  if (!isRecord(value)) return null
  const url = str(pick(value, ['url', 'link', 'postUrl', 'tweetUrl']))
  const fromUrl = url === null ? null : STATUS_URL.exec(url)
  const id = str(pick(value, ['id', 'postId', 'tweetId', 'id_str'])) ?? fromUrl?.[2] ?? null
  const rawAuthor = pick(value, ['author', 'user'])
  const author =
    userOf(rawAuthor) ??
    userOf({ username: typeof rawAuthor === 'string' ? rawAuthor : (pick(value, ['username', 'authorUsername']) ?? fromUrl?.[1]), name: pick(value, ['authorName', 'name']) })
  const text = typeof value.text === 'string' ? value.text : (str(pick(value, ['fullText', 'full_text', 'content'])) ?? '')
  if (author === null || (id === null && text === '')) return null
  const metrics = isRecord(value.metrics) ? value.metrics : isRecord(value.publicMetrics) ? value.publicMetrics : isRecord(value.public_metrics) ? value.public_metrics : {}
  const count = (...keys: string[]) => {
    for (const key of keys) {
      const found = num(metrics[key] ?? value[key])
      if (found !== null) return found
    }

    return null
  }
  const quoted = depth === 0 ? postOf(pick(value, ['quoted', 'quotedPost', 'quote']), 1) : null
  const preview = isRecord(value.linkPreview) ? value.linkPreview : null
  const previewUrl = preview === null ? null : str(preview.url)

  return {
    id: id ?? fromUrl?.[2] ?? '',
    url: url ?? (id === null ? null : `https://x.com/${author.username}/status/${id}`),
    text,
    createdAt: str(pick(value, ['createdAt', 'created_at', 'postedAt', 'postedAtUtc', 'date'])),
    author,
    metrics: {
      replies: count('replies', 'reply_count', 'replyCount'),
      reposts: count('reposts', 'retweets', 'repost_count', 'retweet_count', 'repostCount'),
      likes: count('likes', 'like_count', 'likeCount', 'favorite_count'),
      quotes: count('quotes', 'quote_count', 'quoteCount'),
      bookmarks: count('bookmarks', 'bookmark_count', 'bookmarkCount'),
      views: count('views', 'impressions', 'impression_count', 'viewCount', 'view_count'),
    },
    media: mediaOf(pick(value, ['media', 'images', 'photos'])),
    quoted,
    replyTo: str(pick(value, ['replyTo', 'inReplyTo', 'in_reply_to_username']))?.replace(/^@/, '') ?? null,
    linkPreview:
      preview === null || previewUrl === null
        ? null
        : {
            url: previewUrl,
            title: str(preview.title) ?? previewUrl,
            domain: str(preview.domain) ?? hostOf(previewUrl),
            imageUrl: imageUrl(preview.imageUrl),
          },
    isBestMatch: value.isBestMatch === true,
    note: str(pick(value, ['note', 'why', 'reason'])),
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function listOf(data: Record<string, unknown>, keys: readonly string[]): unknown[] {
  for (const key of keys) if (Array.isArray(data[key])) return data[key] as unknown[]

  return []
}

/** The posts and people in Grok's `data`, under the keys asked for or ones like them. */
export function resultsOf(data: unknown): { posts: GrokPost[]; users: GrokUser[] } {
  if (!isRecord(data)) return { posts: [], users: [] }
  const raw = [...listOf(data, ['posts', 'tweets', 'results', 'matches'])]
  // Grok's own earlier shape: a best match and other candidates.
  if (isRecord(data.bestMatch)) raw.unshift({ ...data.bestMatch, isBestMatch: true })
  raw.push(...listOf(data, ['otherCandidates', 'candidates']))
  if (raw.length === 0 && (data.text !== undefined || data.postId !== undefined)) raw.push(data)
  const seen = new Set<string>()
  const posts: GrokPost[] = []
  for (const one of raw) {
    const post = postOf(one)
    if (post === null) continue
    const key = post.id || post.url || post.text
    if (seen.has(key)) continue
    seen.add(key)
    posts.push(post)
  }
  const users = listOf(data, ['users', 'accounts', 'people', 'profiles'])
    .map(one => userOf(one))
    .filter((one): one is GrokUser => one !== null)
  if (users.length === 0 && posts.length === 0) {
    const single = userOf(isRecord(data.user) ? data.user : data.username !== undefined ? data : null)
    if (single !== null && (single.followersCount !== null || single.bio !== null)) users.push(single)
  }

  return { posts, users }
}

// ---------------------------------------------------------------------------
// Words and numbers as X shows them

/** Counts as X writes them: 987, 1.2K, 34.5K, 1.2M. */
export function compact(n: number): string {
  // As the Grok Bot app's X card counts: compact, one decimal at most.
  const abs = Math.abs(n)
  const one = (value: number, unit: string) => `${(Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '')}${unit}`
  if (abs >= 999_950_000) return one(n / 1e9, 'B')
  if (abs >= 999_950) return one(n / 1e6, 'M')
  if (abs >= 1000) return one(n / 1e3, 'K')

  return String(n)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A post's age as X's timeline writes it: now, 5m, 3h, 2d, then Nov 24 (and the year when it isn't this one). */
export function age(iso: string | null, now: number): string | null {
  if (iso === null) return null
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const ms = Math.max(0, now - at)
  if (ms < 60_000) return 'now'
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h`
  if (ms < 7 * 86_400_000) return `${Math.floor(ms / 86_400_000)}d`
  const date = new Date(at)
  const year = new Date(now).getUTCFullYear() === date.getUTCFullYear() ? '' : `, ${date.getUTCFullYear()}`

  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}${year}`
}

export function joined(iso: string | null): string | null {
  if (iso === null) return null
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const date = new Date(at)

  return `Joined ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

export type Segment = { kind: 'text'; text: string } | { kind: 'mention'; username: string } | { kind: 'link'; url: string; label: string }

const SEGMENTS = /(https?:\/\/[^\s]+)|(?<![\w@/.])@([A-Za-z0-9_]{1,15})(?![\w@])/giu

/** A post's text split as the Grok Bot app splits it: plain text, @mentions and links. */
/**
 * A post's text as X shows it. The API's text ends in a t.co link for each
 * thing X draws as a card instead: the quoted post, the photos or video, the
 * link preview. X hides those trailing links, so this does too (the stored
 * text, which Claude reads, keeps them).
 */
export function postText(post: Pick<GrokPost, 'text' | 'quoted' | 'media' | 'linkPreview'>): string {
  const cards = (post.quoted === null ? 0 : 1) + (post.media.length === 0 ? 0 : 1) + (post.linkPreview === null ? 0 : 1)
  let text = post.text.replace(/\s+$/, '')
  for (let i = 0; i < cards; i += 1) {
    const cut = text.replace(/\s*https?:\/\/t\.co\/\w+$/, '')
    if (cut === text) break
    text = cut
  }

  return text
}

export function segmentsOf(text: string): Segment[] {
  const out: Segment[] = []
  let at = 0
  for (const match of text.matchAll(SEGMENTS)) {
    const index = match.index ?? 0
    let segment: Segment | null = null
    let length = match[0].length
    if (match[1] !== undefined) {
      const url = match[1].replace(/[.,;:!?)\]}'"]+$/u, '')
      if (/^https?:\/\//.test(url)) {
        segment = { kind: 'link', url, label: url.replace(/^https?:\/\//i, '').replace(/\/$/, '') }
        length = url.length
      }
    } else if (match[2] !== undefined) {
      segment = { kind: 'mention', username: match[2] }
    }
    if (segment === null) continue
    if (index > at) out.push({ kind: 'text', text: text.slice(at, index) })
    out.push(segment)
    at = index + length
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) })

  return out
}
