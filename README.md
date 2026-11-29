# claude-code-mods

Mods for [Claude Code](https://claude.com/claude-code). Each one is a plugin you install on its own.

## Mods

| Mod | What it does | Preview |
| --- | --- | --- |
| [Budget fence](plugins/budget-fence) | Pauses a prompt or background agent before it runs too long, uses too many tokens, or uses too much of your usage limit. | <a href="plugins/budget-fence"><img src="plugins/budget-fence/banner.png" alt="Budget fence" width="400"></a> |
| [Grok Bot](plugins/grok-bot) | Hands any task to your Grok Bot, anything from X or whatever you ask Grok for, and shows the posts and accounts it finds the way X shows them: avatars, verified seals, photos, quoted posts and every count, as cards in the chat and embeds in a pane. Claude gets Grok's full answer to keep going. | <a href="plugins/grok-bot"><img src="plugins/grok-bot/banner.png" alt="Grok Bot" width="400"></a> |

Some mods work with an app or service of yours, set up once on the computer where Claude Code runs:

| Mod | Needs |
| --- | --- |
| Budget fence | Nothing |
| Grok Bot | A Grok Bot's webhook, Node and `cloudflared` |

Each mod's README says how to set it up.

## Install

Install a mod by its name (`budget-fence`, say); each mod's README covers how to use it. At the prompt of a Claude Code session:

```
/plugin install <mod> --marketplace ishuagrawal/claude-code-mods
```

From a shell:

```bash
claude plugin install <mod> --marketplace ishuagrawal/claude-code-mods
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `ishuagrawal/claude-code-mods`, then add the mod.

The first install asks to add the marketplace (`y`), then for a scope. To get updates later, run `claude plugin marketplace update claude-code-mods`, then `/reload-plugins` in a session.

## Develop

Each mod lives in `plugins/<mod>` and is listed in `.claude-plugin/marketplace.json`. A mod's folder holds:

| Path | What it is |
| --- | --- |
| `.claude-plugin/plugin.json` | Its name, version and description |
| `hooks/hooks.json`, `hooks/register.tsx` | Its hooks module, and the files it imports |
| `types/index.d.ts` | The values it keeps in the session's state |
| `tests/` | Its tests |
| `README.md` | How to set it up and use it, how it works, and what it's built from |

Some mods have more: Grok Bot has `helper/` (a program it starts) and `tools/` (scripts that rebuild its assets).

Check and test a mod:

```bash
claude plugin validate plugins/<mod>
```

```bash
claude plugin test plugins/<mod>
```

Try your copy of a mod in a session without installing it:

```bash
claude --plugin-dir plugins/<mod>
```

The session reloads the mod each time you save one of its files. An installed copy reads a change only after `claude plugin marketplace update claude-code-mods` and `/reload-plugins`.

A mod's README covers, in this order and where they apply: what the mod does, Install (with anything it needs), Use (a table of where it shows up and what it shows), how it works (what it runs, what it sends and to where, and what Claude is told), what it's built from, and Troubleshooting.

## License

[MIT](LICENSE). Grok Bot's embed uses markup, styles and icons from [react-tweet](https://github.com/vercel/react-tweet) (MIT); its Grok and X marks and icons belong to their owners.
