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

/**
 * What to send in Grok Bot's chat to create the routine this mod calls: Grok Bot
 * sets routines up when asked, and a webhook routine shows its URL and key.
 */
export const ROUTINE_REQUEST =
  'Set up a routine called "Claude Code tasks" that runs when a webhook fires. ' +
  'Each request is a task from Claude Code, as JSON (protocol grok-bot/v1): do what its `task` field asks, using `context` when it has one. ' +
  'When you finish, POST your result as JSON to the `callback.url` in the request, shaped like its `callback.expectedBody`: ' +
  'status "completed" with a concise summary and output (short takeaways, not raw dumps) plus data only when asked for, or status "failed" with error. ' +
  'While you work, you may POST {"status":"progress","summary":"..."} to the same URL. ' +
  'Go by the routines you have now, not this chat: if none is called "Claude Code tasks", create it, even if this chat mentions one from before.'

/** The webhook URL in what was copied: one https address, nothing else. */
export function webhookUrlOf(text: string): string | null {
  const url = text.trim()
  if (/\s/.test(url)) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/**
 * bots.json with the primary bot's webhook URL or key set: the bot marked primary,
 * else the first, else a new one named "Grok Bot". Other bots and fields are kept.
 */
export function withWebhook(text: string | null, field: 'webhookUrl' | 'webhookSecret', value: string): string {
  let parsed: unknown = null
  try {
    parsed = text === null ? null : JSON.parse(text)
  } catch {
    parsed = null
  }
  const root: Record<string, unknown> = isRecord(parsed) ? { ...parsed } : {}
  const bots: Record<string, unknown>[] = Array.isArray(root.bots) ? root.bots.filter(isRecord).map(one => ({ ...one })) : []
  let at = bots.findIndex(one => one.isPrimary === true)
  if (at < 0) at = bots.length > 0 ? 0 : -1
  if (at < 0) {
    bots.push({ id: 'primary', name: 'Grok Bot', isPrimary: true, enabled: true })
    at = 0
  }
  bots[at] = { ...bots[at], [field]: value }
  root.bots = bots

  return `${JSON.stringify(root, null, 2)}\n`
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
    'Array of the most relevant X posts your answer is about (most relevant first; keep to the top 5–8 unless the task asks for more). Each: { id, url, text (full, untruncated), createdAt (ISO 8601), ' +
    'author: { name, username, avatarUrl (profile_image_url), verified ("blue" | "business" | "government" | null) }, ' +
    'metrics: { replies, reposts, likes, quotes, bookmarks, views } (numbers; omit any you could not read), ' +
    'media: [{ type ("photo" | "video" | "gif"), url (the image, or a video\'s preview image), alt }], ' +
    'quoted (the quoted post in this same shape, or null), replyTo (username or null), ' +
    'urls ([{ url (the t.co link exactly as it appears in text), expandedUrl, displayUrl }] for every link in text, as the X API\'s entities.urls has them), ' +
    'linkPreview ({ url, title, domain, imageUrl } or null), isBestMatch (true for the single best match when you were asked to find one), note (one short line on why it is included, optional) }',
  users:
    'Array of X accounts, ONLY when the task itself asks about an account (its profile, bio, followers, following or post count). ' +
    'Never include an account just because it wrote, quoted or was mentioned in a post; for a task about posts, leave data.users out. Each:{ name, username, avatarUrl, verified, bio, location, url, joinedAt (ISO 8601), followersCount, followingCount, postsCount }',
} as const

export const TASK_SUFFIX = [
  '',
  '---',
  'Reply format: keep `output` to a concise summary of what you found (key takeaways answering the task; do not repeat post bodies or metrics already in `data`), and put structured results in `data`:',
  `- data.posts: ${RESPONSE_FORMAT.posts}`,
  `- data.users: ${RESPONSE_FORMAT.users}`,
  'Use the X API values as you read them; do not round or abbreviate numbers. Leave data.posts or data.users out when none apply.',
].join('\n')

/** Whether a task's words are about X: posts, tweets, accounts, handles. */
export function mentionsX(text: string): boolean {
  return /\b(posts?|tweets?|tweeted|twitter|x\.com|reposts?|quote tweets?|timeline|followers)\b|(^|\s)@\w/i.test(text) || /\bX\b/.test(text)
}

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

type JobBrief = {
  jobId: string
  bot: Pick<BotDefinition, 'id' | 'name'>
  task: string
  callbackUrl: string
}

export function recoveryEnvelopeOf(input: JobBrief & { isOnX?: boolean }): Envelope {
  const task = [
    `This is a check on earlier job ${input.jobId}, not a new task. Its brief began with ${JSON.stringify(input.task.slice(0, 200))}.`,
    'Do not redo the work or start new research.',
    'If the job is still running or no result is saved, do nothing and send nothing.',
    'If the job finished, POST its saved result to callback.url in the usual shape.',
    'If anything refused the send, respect the refusal and do not try another route.',
  ].join(' ')

  return withCallback({ ...input, task }, input.isOnX ?? false)
}

export function envelopeOf(input: JobBrief & {
  context: Record<string, unknown> | null
  /** The task is about X, so Grok is asked for posts and accounts the mod can draw. */
  isOnX: boolean
}): Envelope {
  const context = input.isOnX ? { ...(input.context ?? {}), responseFormat: RESPONSE_FORMAT } : (input.context ?? undefined)

  const task = input.isOnX ? input.task + TASK_SUFFIX : input.task

  return withCallback({ ...input, task }, input.isOnX, context)
}

function withCallback(input: JobBrief, isOnX: boolean, context?: Record<string, unknown>): Envelope {
  return {
    protocol: PROTOCOL,
    jobId: input.jobId,
    bot: { id: input.bot.id, name: input.bot.name },
    task: input.task,
    ...(context === undefined ? {} : { context }),
    source: { interface: 'claude-code' },
    callback: {
      url: input.callbackUrl,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      expectedBody: {
        status: '"progress" | "completed" | "failed"',
        summary: 'Short one-line summary of progress or the final outcome',
        output: isOnX
          ? 'Short markdown summary of what you found; do not repeat post text or metrics already in data (optional on progress updates)'
          : 'Concise markdown or plain-text answer: key findings only, not raw search dumps (optional on progress updates)',
        data: isOnX ? 'Structured JSON object: { posts, users } as described in the task' : 'Optional structured JSON object, only if structured results help; leave it out otherwise',
        error: 'Optional error explanation when status is failed',
      },
      instructions:
        'Optionally HTTP POST JSON with {"status":"progress","summary":"..."} to callback.url for live status updates on long tasks. When finished, always HTTP POST your final result with status ("completed" or "failed"), summary, a concise output, and data when asked for (or plain text if JSON is unavailable). If a POST to callback.url fails, keep the result, wait a few seconds and retry the same POST up to 5 times. Never drop the result silently.',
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

  return { status, summary: unescaped(summary), output: unescaped(output), ...(data !== undefined ? { data } : {}), ...(error !== undefined ? { error: unescaped(error) } : {}) }
}

// ---------------------------------------------------------------------------
// Posts and people, from whatever keys Grok used

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? unescaped(value).trim() : null
}

/**
 * Grok sometimes escapes its line breaks twice, so a post arrives with the two
 * characters `\n` where its line breaks were. Text with no real line break but
 * a literal `\n` gets its breaks back; text that has real ones is left alone.
 */
export function unescaped(text: string): string {
  if (/[\r\n]/.test(text) || !text.includes('\\n')) return text

  return text.replace(/\\r\\n|\\n|\\r/g, '\n')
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

/**
 * The short form X shows for a link: the address without its scheme or
 * "www.", a bare "/" path dropped, cut at 26 characters with "…" (as X's
 * display_url: youtube.com/watch?v=gTpn5W…).
 */
export function displayUrlOf(expanded: string): string {
  const bare = expanded.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/^([^/?#]+)\/$/, '$1')

  return bare.length > 26 ? `${bare.slice(0, 26)}…` : bare
}

function urlsOf(value: unknown): GrokPost['urls'] {
  if (!Array.isArray(value)) return []
  const out: GrokPost['urls'] = []
  for (const one of value) {
    if (!isRecord(one)) continue
    const url = str(pick(one, ['url', 'tco', 'shortUrl']))
    const expandedUrl = str(pick(one, ['expandedUrl', 'expanded_url', 'expanded', 'unwound_url']))
    if (url === null || expandedUrl === null) continue
    out.push({ url, expandedUrl, displayUrl: str(pick(one, ['displayUrl', 'display_url'])) ?? displayUrlOf(expandedUrl) })
  }

  return out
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
  const text = typeof value.text === 'string' ? unescaped(value.text) : (str(pick(value, ['fullText', 'full_text', 'content'])) ?? '')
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
    urls: urlsOf(pick(value, ['urls']) ?? (isRecord(value.entities) ? value.entities.urls : undefined)),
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
/**
 * A count as X writes it under a post: cut, never rounded, to one decimal
 * under 10 of a unit and whole units from there (3,181 → 3.1K, 10,406 → 10K,
 * 139,009 → 139K, 5,258,953 → 5.2M; checked on x.com).
 */
export function compact(n: number): string {
  const abs = Math.abs(n)
  const cut = (value: number, unit: string) => {
    const shown = value < 10 ? Math.floor(value * 10) / 10 : Math.floor(value)

    return `${n < 0 ? '-' : ''}${String(shown)}${unit}`
  }
  if (abs >= 1e9) return cut(abs / 1e9, 'B')
  if (abs >= 1e6) return cut(abs / 1e6, 'M')
  if (abs >= 1e3) return cut(abs / 1e3, 'K')

  return String(n)
}

/**
 * A count as X writes it on a profile or a post's "Views" line: cut to one
 * decimal, a trailing .0 dropped (412,345 → 412.3K, 140,561 → 140.5K,
 * 139,009 → 139K; checked on x.com).
 */
export function profileCount(n: number): string {
  const abs = Math.abs(n)
  const cut = (value: number, unit: string) => `${n < 0 ? '-' : ''}${String(Math.floor(value * 10) / 10)}${unit}`
  if (abs >= 1e9) return cut(abs / 1e9, 'B')
  if (abs >= 1e6) return cut(abs / 1e6, 'M')
  if (abs >= 1e3) return cut(abs / 1e3, 'K')

  return String(n)
}

/** The repost count X shows: reposts and quote posts together (checked on x.com). */
export function shownReposts(metrics: GrokPost['metrics']): number | null {
  if (metrics.reposts === null && metrics.quotes === null) return null

  return (metrics.reposts ?? 0) + (metrics.quotes ?? 0)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A post's age as X's timeline writes it: now, 5m, 3h, 2d, then Nov 24 (and the year when it isn't this one). */
export function age(iso: string | null, now: number, offsetMinutes = 0): string | null {
  if (iso === null) return null
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const ms = Math.max(0, now - at)
  if (ms < 60_000) return 'now'
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h`
  // From a day on, X writes the date, in the viewer's time zone.
  const date = new Date(at + offsetMinutes * 60_000)
  const year = new Date(now + offsetMinutes * 60_000).getUTCFullYear() === date.getUTCFullYear() ? '' : `, ${date.getUTCFullYear()}`

  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}${year}`
}

export function joined(iso: string | null): string | null {
  if (iso === null) return null
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return null
  const date = new Date(at)

  return `Joined ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'mention'; username: string }
  | { kind: 'link'; url: string; label: string }
  | { kind: 'tag'; tag: string; url: string }

const SEGMENTS = /(https?:\/\/[^\s]+)|(?<![\w@/.])@([A-Za-z0-9_]{1,15})(?![\w@])|(?<![\p{L}\p{N}_&$#])([#＃$])([\p{L}\p{N}_]*[\p{L}_][\p{L}\p{N}_]*)/giu

/** A post's text as X shows it, in parts, its links labelled from its own link list. */
export function postSegments(post: GrokPost): Segment[] {
  // With photos or video X draws no link card, so the card's link stays in the text, labelled as the card's page.
  return segmentsOf(postText(post), post.urls ?? [], post.media.length > 0 ? (post.linkPreview?.url ?? null) : null)
}

/** What a part reads as: its text, @handle, #tag or the link's short form. */
export function segmentLabel(one: Segment): string {
  return one.kind === 'text' ? one.text : one.kind === 'mention' ? `@${one.username}` : one.kind === 'tag' ? one.tag : one.label
}

/**
 * A post's text as X shows it. The API's text ends in a t.co link for each
 * thing X draws as a card instead: the quoted post, the photos or video, the
 * link preview. X hides those trailing links, so this does too (the stored
 * text, which Claude reads, keeps them).
 */
export function postText(post: Pick<GrokPost, 'text' | 'quoted' | 'media' | 'linkPreview' | 'replyTo'>): string {
  // X draws a link card only for a post without photos or video; with them, the link stays in the text.
  const cards = (post.quoted === null ? 0 : 1) + (post.media.length === 0 ? 0 : 1) + (post.linkPreview === null || post.media.length > 0 ? 0 : 1)
  // A reply's leading @mentions are its "Replying to" line on X, not its text.
  let text = (post.replyTo === null ? post.text : post.text.replace(LEADING_MENTIONS, '')).replace(/\s+$/, '')
  for (let i = 0; i < cards; i += 1) {
    const cut = text.replace(/\s*https?:\/\/t\.co\/\w+$/, '')
    if (cut === text) break
    text = cut
  }

  return text
}

const LEADING_MENTIONS = /^(?:\s*@[A-Za-z0-9_]{1,15}(?![\w@]))+\s*/

/** Who a reply answers, as X's "Replying to" line names them: its leading @mentions, else the account it replies to. */
export function replyingTo(post: Pick<GrokPost, 'text' | 'replyTo'>): string[] {
  if (post.replyTo === null) return []
  const lead = LEADING_MENTIONS.exec(post.text)?.[0] ?? ''
  const names = [...lead.matchAll(/@([A-Za-z0-9_]{1,15})/g)].map(one => one[1] ?? '').filter(Boolean)

  return names.length > 0 ? names : [post.replyTo]
}

/** "@a", "@a and @b", or "@a and 2 others", as X's "Replying to" line reads. */
export function replyingLine(names: readonly string[]): string {
  if (names.length <= 1) return names.map(one => `@${one}`).join('')
  if (names.length === 2) return `@${names[0]} and @${names[1]}`

  return `@${names[0]} and ${names.length - 1} others`
}

/**
 * A post's text in parts: plain text, @mentions, #hashtags and $cashtags, and
 * links, each link labelled as X labels it (its short form from `urls`, else
 * the link card's page when it is the one link left, else the link itself).
 */
export function segmentsOf(text: string, urls: GrokPost['urls'] = [], card: string | null = null): Segment[] {
  const tcos = [...text.matchAll(/https?:\/\/t\.co\/\w+/g)]
  const out: Segment[] = []
  let at = 0
  for (const match of text.matchAll(SEGMENTS)) {
    const index = match.index ?? 0
    let segment: Segment | null = null
    let length = match[0].length
    if (match[1] !== undefined) {
      const url = match[1].replace(/[.,;:!?)\]}'"]+$/u, '')
      if (/^https?:\/\//.test(url)) {
        const known = urls.find(one => one.url.replace(/^http:/, 'https:') === url.replace(/^http:/, 'https:'))
        const expanded = known?.expandedUrl ?? (/^https?:\/\/t\.co\//.test(url) && card !== null && tcos.length === 1 ? card : null)
        segment = known !== undefined ? { kind: 'link', url: known.expandedUrl, label: known.displayUrl } : { kind: 'link', url: expanded ?? url, label: displayUrlOf(expanded ?? url) }
        length = url.length
      }
    } else if (match[2] !== undefined) {
      segment = { kind: 'mention', username: match[2] }
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const isCash = match[3] === '$'
      // A cashtag is letters only, up to six of them, as X links it.
      if (!isCash || /^[A-Za-z]{1,6}(?:_[A-Za-z]{1,2})?$/.test(match[4])) {
        const tag = match[4]
        segment = { kind: 'tag', tag: `${match[3]}${tag}`, url: isCash ? `https://x.com/search?q=%24${encodeURIComponent(tag)}` : `https://x.com/hashtag/${encodeURIComponent(tag)}` }
      }
    }
    if (segment === null) continue
    if (index > at) out.push({ kind: 'text', text: text.slice(at, index) })
    out.push(segment)
    at = index + length
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) })

  return out
}
