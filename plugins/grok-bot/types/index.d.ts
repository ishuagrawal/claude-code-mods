/** X's verified seals: the blue check, gold for businesses, grey for governments. */
export type GrokVerified = 'blue' | 'business' | 'government'

/** An X account, as Grok read it. */
export type GrokUser = {
  name: string
  username: string
  avatarUrl: string | null
  verified: GrokVerified | null
  bio: string | null
  location: string | null
  /** The account on X. */
  url: string
  /** Their own website, from the profile. */
  website?: string | null
  /** ISO 8601. */
  joinedAt: string | null
  followersCount: number | null
  followingCount: number | null
  postsCount: number | null
}

export type GrokMedia = {
  type: 'photo' | 'video' | 'gif'
  /** The image, or a video's preview image (twimg.com only). */
  url: string
  alt: string | null
}

/** Counts Grok could read; null for the ones it couldn't. */
export type GrokMetrics = {
  replies: number | null
  reposts: number | null
  likes: number | null
  quotes: number | null
  bookmarks: number | null
  views: number | null
}

/** An X post, as Grok read it. */
export type GrokPost = {
  id: string
  url: string | null
  text: string
  /** ISO 8601. */
  createdAt: string | null
  author: GrokUser
  metrics: GrokMetrics
  media: GrokMedia[]
  quoted: GrokPost | null
  replyTo: string | null
  /** Each link in `text`: its t.co address, the page it opens, and the short form X shows (the API's entities.urls). */
  urls: { url: string; expandedUrl: string; displayUrl: string }[]
  linkPreview: { url: string; title: string; domain: string; imageUrl: string | null } | null
  isBestMatch: boolean
  note: string | null
}

export type GrokStatus = 'sending' | 'working' | 'done' | 'failed' | 'cancelled'

/** One task handed to Grok Bot. */
export type GrokJob = {
  /** g1, g2… in this session. */
  id: string
  n: number
  /** The protocol's job id (gbjob_…), the last part of its callback path. */
  jobId: string
  title: string
  task: string
  /** The task is about X, so Grok was asked for posts and accounts; missing on jobs from before. */
  isOnX?: boolean
  botName: string
  toolUseId: string | null
  status: GrokStatus
  /** Grok's latest progress line, or what the mod is doing before Grok has it. */
  current: string | null
  summary: string | null
  /** Grok's full answer, as markdown. */
  output: string | null
  /** Grok's `data`, as JSON, cut to a size a state value holds. */
  dataJson: string | null
  posts: GrokPost[]
  users: GrokUser[]
  error: string | null
  startedAt: number
  lastActivityAt?: number
  recoveries?: number
  endedAt: number | null
  isUnread: boolean
  /** Claude was sent the result. */
  isReported: boolean
}

/** An image fetched from X for a drawing: an SVG wrapping a small JPEG. */
export type GrokPicture = { source: string; width: number; height: number }

/** The local listener and its tunnel. */
export type GrokTunnel = { state: 'off' | 'starting' | 'ready' | 'failed'; detail: string | null }

/** What the pane shows: the list, or one job with its sections opened. */
export type GrokView = { jobId: string | null; expanded: string[] }

/** Which page of an open job's posts the pane shows. */
export type GrokPage = { jobId: string | null; page: number }

declare module 'claude-code' {
  interface PluginState {
    'grok-bot': {
      /** Job ids, oldest first. */
      order: Shaped<string[]>
      job: StateFamily<Shaped<GrokJob | null>>
      picture: StateFamily<Shaped<GrokPicture | null>>
      view: Shaped<GrokView>
      /** Posts shown whole rather than as short previews, as `jobId:postKey`. */
      opened: Shaped<string[]>
      page: Shaped<GrokPage>
      tunnel: Shaped<GrokTunnel>
      /** Counts seconds while a job works, so its clock runs. */
      second: number
    }
  }
}
