# Grok Bot

Ask your Grok Bot for anything on X from Claude Code, and see what it finds the way X shows it. Ask in plain words, like "find the most-liked posts about a product launch" or "what are the metrics on my latest post", and Claude hands the task to Grok. When Grok answers, the posts it found appear under Claude's call as X cards, with every count: replies, reposts, likes, views and bookmarks. Open the task in the Grok pane to see each post as an X embed: profile picture, name and verified seal, the X mark, the text, photos, the quoted post and the time; then, under a hairline, the reply, repost, like, impression and bookmark counts in X's own icons (from x.com). As with a real embed, click anywhere on the card to open the post on X.

It speaks Grok Bot's webhook protocol and reads its bots from `~/.config/grok-bot/bots.json`.

## Install

```
/plugin install grok-bot --marketplace ishuagrawal/claude-code-mods
```

Grok needs two things on this Mac:

- **A Grok Bot.** Add it to `~/.config/grok-bot/bots.json`: `{ "bots": [{ "name": "Grok Bot", "webhookUrl": "https://…", "webhookSecret": "<the bot's webhook key>" }] }`. You can instead set `GROK_BOT_WEBHOOK_URL` and `GROK_BOT_WEBHOOK_SECRET`.
- **cloudflared**, installed with `brew install cloudflared`. See below for why.

## Use

| Where | What it shows |
| --- | --- |
| Claude's tool call in the chat | While Grok works: the Grok Bot face at work and its status shimmering, as in the Grok Bot app, and a timer. Once Grok answers: up to three posts as X cards (avatar, name and seal, `@handle · age`, the text, photos, quoted post, and the reply, repost, like, view and bookmark counts) and, when you asked about an account (its profile or followers), a profile card for it. The best match comes first. A long post starts as a short preview (four lines with words, ending in "…" as X cuts a post, a strip of its photos, the quoted post cut short); X's **Show more** under it opens it whole, and **Show less** folds it again. The time opens the post on X. With no posts, it shows the start of Grok's answer. |
| Pane (`/grok-bot`) | Every task this session. Open one to see all its posts as X embeds, the best match first, each a card you click to open on X, with its counts. Long posts start as short previews ending in "…", each with X's **Show more** under the text to open it (and **Show less** to fold it), and **Expand all** / **Collapse all** beside the posts' heading; plus any account you asked about, Grok's full answer and the brief Claude sent. |
| Row above the prompt | While Grok works: the working face, the task, its shimmering status and the time. |

The chat card is drawn with Claude Code's own elements, so it stays light, follows the app's font and theme, and its text can be selected. The pane's embeds (desktop app and VS Code) use the markup, stylesheet, colors and icons of [react-tweet](https://github.com/vercel/react-tweet) (MIT), the open-source copy of X's embed, drawn as HTML inside an SVG. That's a picture, so it draws nothing that looks clickable (no Follow, Reply or Read replies buttons). A click on the card reaches the mod through a transparent block laid over it (a `Client`, `hooks/press.ts`), as Relay's image tiles do, and opens the post in your browser. The embed's height is worked out from the character widths of San Francisco, the Mac's system font the embed draws in, so it fits its text exactly. The terminal and the phone apps can't draw HTML inside an SVG, so their pane shows the X cards instead.

Claude gets Grok's full answer and its structured data when the job ends, so you can keep going: "which of those got the most views?"

## How Grok answers

Grok Bot runs in the cloud and answers by calling back a URL, so the mod needs a URL Grok can reach:

1. The first time Claude asks Grok something, the mod starts a small helper (`helper/callback-relay.mjs`). It listens on `127.0.0.1` only and asks `cloudflared` for a temporary public address: a Cloudflare quick tunnel, which needs no account and stores nothing.
2. Each job gets a callback path made of a secret the helper creates when it starts, plus the job's id. The helper takes a reply only at that path, and only while the job is waiting. Anything else gets a 404.
3. The reply lands as a file only you can read, under the mod's data folder, and the mod picks it up.

The helper runs apart from Claude Code, so a reply still arrives while a session reloads. It stops by itself 15 minutes after the last job, and takes the tunnel with it.

Profile pictures and photos are fetched only from X's own image host (`pbs.twimg.com`), and resized on this Mac with `sips`.

## Troubleshooting

- "cloudflared isn't installed": run `brew install cloudflared`.
- "No Grok Bot is set up": add a bot to `~/.config/grok-bot/bots.json` (see Install).
- The webhook answers HTTP 401 or 403: check the bot's webhook key.
- No reply arrives: the helper's log is `callbacks/helper.log` in the mod's data folder (`~/.claude/plugins/data/…`).
- Signing secrets (`whsec_…`) aren't supported yet: use the bot's webhook key.

The Grok mark, the Grok Bot icon and the native card's icons are taken from the Grok Bot app, and so is the working face: its animation is baked from the app's own face engine (see `tools/face`), and the status line uses the app's shimmer style. The embed's icons and styles come from react-tweet. In the terminal and the phone apps, which don't run SVG animation, the Grok mark and plain text stand in.
