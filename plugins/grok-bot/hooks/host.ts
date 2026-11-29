// What differs from one operating system to the next: where the tools are, how
// a file is removed, a process checked, a pause taken, a page opened, the time
// zone read and a picture made smaller. macOS, Linux (and WSL) and Windows each
// get their own commands here, so the rest of the mod never names a path.

import type { EngineInterface } from 'claude-code'

export type Platform = 'macos' | 'linux' | 'wsl' | 'windows'

export type Host = {
  platform: Platform
  /** The user's home folder. */
  home: string
  /** Windows' own folder (C:\Windows), where its built-in tools live; '' elsewhere. */
  systemRoot: string
  /** Where per-user programs go on Windows (%LOCALAPPDATA%); '' elsewhere. */
  localAppData: string
}

/** How a picture is made smaller: the tool, and which kind it is. */
export type Resizer = { kind: 'sips' | 'magick' | 'convert' | 'powershell'; path: string }

/** The programs the mod runs; '' for one that isn't installed. */
export type Tools = { node: string; cloudflared: string; curl: string; resizer: Resizer | null }

export function platformOf(value: string | undefined): Platform {
  return value === 'windows' || value === 'wsl' || value === 'linux' ? value : value === 'macos' ? 'macos' : 'linux'
}

export function hostOf(platform: Platform, env: { home?: string; userProfile?: string; systemRoot?: string; localAppData?: string }): Host {
  const isWindows = platform === 'windows'

  return {
    platform,
    home: (isWindows ? env.userProfile || env.home : env.home || env.userProfile) ?? '',
    systemRoot: isWindows ? env.systemRoot || 'C:\\Windows' : '',
    localAppData: isWindows ? (env.localAppData ?? '') : '',
  }
}

/** A path as Windows' own commands want it (backslashes); unchanged elsewhere. */
export function nativePath(host: Host, path: string): string {
  return host.platform === 'windows' ? path.replace(/\//g, '\\') : path
}

function system32(host: Host, name: string): string {
  return `${host.systemRoot}\\System32\\${name}`
}

function powershell(host: Host): string {
  return system32(host, 'WindowsPowerShell\\v1.0\\powershell.exe')
}

async function run($: EngineInterface, argv: readonly string[], timeoutMs: number, env?: Record<string, string>) {
  return $.process.run(argv, env === undefined ? { timeoutMs } : { timeoutMs, env })
}

// ---------------------------------------------------------------------------
// Finding the tools

/** Where package managers put programs that a GUI app's PATH often leaves out. */
const UNIX_EXTRA_PATH = ['/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin', '$HOME/.local/bin', '$HOME/bin', '/snap/bin']

export async function findTools($: EngineInterface, host: Host): Promise<Tools> {
  return host.platform === 'windows' ? findWindowsTools($, host) : findUnixTools($, host)
}

async function findUnixTools($: EngineInterface, host: Host): Promise<Tools> {
  const names = ['node', 'cloudflared', 'curl', 'magick', 'convert']
  const script = `PATH="$PATH:${UNIX_EXTRA_PATH.join(':')}"; for t in ${names.join(' ')}; do command -v "$t" || echo; done`
  const found = await run($, ['/bin/sh', '-c', script], 10000)
  const [node = '', cloudflared = '', curl = '', magick = '', convert = ''] = found.stdout.split('\n').map(line => line.trim())
  const resizer: Resizer | null =
    host.platform === 'macos'
      ? { kind: 'sips', path: '/usr/bin/sips' }
      : magick !== ''
        ? { kind: 'magick', path: magick }
        : convert !== ''
          ? { kind: 'convert', path: convert }
          : null

  return { node, cloudflared, curl: curl || (host.platform === 'macos' ? '/usr/bin/curl' : ''), resizer }
}

async function findWindowsTools($: EngineInterface, host: Host): Promise<Tools> {
  const names = ['node', 'cloudflared', 'magick']
  let lines: string[] = []
  try {
    // `where` lists every match it finds and leaves out what it doesn't.
    lines = (await run($, [system32(host, 'where.exe'), ...names], 10000)).stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  } catch {
    lines = []
  }
  const onPath = (name: string) => lines.find(line => /[^\\/]+$/.exec(line)?.[0].toLowerCase().replace(/\.(exe|cmd|bat)$/, '') === name) ?? ''
  const firstThere = async (paths: readonly string[]) => {
    for (const path of paths) if (await $.fs.exists(path).catch(() => false)) return path

    return ''
  }

  const node = onPath('node') || (await firstThere(['C:\\Program Files\\nodejs\\node.exe', `${host.localAppData}\\Programs\\nodejs\\node.exe`]))
  const cloudflared =
    onPath('cloudflared') ||
    (await firstThere([
      'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
      'C:\\Program Files\\cloudflared\\cloudflared.exe',
      `${host.localAppData}\\Microsoft\\WinGet\\Links\\cloudflared.exe`,
    ]))
  const curl = await firstThere([system32(host, 'curl.exe')])
  const magick = onPath('magick')
  const resizer: Resizer | null = magick !== '' ? { kind: 'magick', path: magick } : { kind: 'powershell', path: powershell(host) }

  return { node, cloudflared, curl, resizer }
}

/** How to install what's missing, in the words of each system's package manager. */
export function installHint(host: Host, tool: 'cloudflared' | 'node'): string {
  if (host.platform === 'macos') return tool === 'cloudflared' ? '`brew install cloudflared`' : '`brew install node`'
  if (host.platform === 'windows') return tool === 'cloudflared' ? '`winget install --id Cloudflare.cloudflared`' : '`winget install --id OpenJS.NodeJS.LTS`'

  return tool === 'cloudflared'
    ? "your package manager or Cloudflare's own package (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)"
    : 'your package manager (`apt install nodejs`, `dnf install nodejs`, …)'
}

// ---------------------------------------------------------------------------
// Files, processes, pauses

export async function removeFile($: EngineInterface, host: Host, path: string): Promise<void> {
  const argv = host.platform === 'windows' ? [system32(host, 'cmd.exe'), '/d', '/c', 'del', '/f', '/q', nativePath(host, path)] : ['/bin/rm', '-f', path]
  await run($, argv, 5000).catch(() => undefined)
}

export async function isAlive($: EngineInterface, host: Host, pid: number | undefined): Promise<boolean> {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false
  try {
    if (host.platform === 'windows') {
      const listed = await run($, [system32(host, 'tasklist.exe'), '/FI', `PID eq ${pid}`, '/NH', '/FO', 'CSV'], 10000)

      return listed.stdout.includes(`"${pid}"`)
    }

    return (await run($, ['/bin/sh', '-c', 'kill -0 "$1" 2>/dev/null', 'sh', String(pid)], 5000)).exitCode === 0
  } catch {
    return false
  }
}

/** Waits `ms` in a process of its own: a tool-call hook's budget doesn't run through it. */
export async function pause($: EngineInterface, host: Host, tools: Tools, ms: number): Promise<void> {
  const argv = host.platform === 'windows' ? [tools.node, '-e', `setTimeout(() => {}, ${Math.round(ms)})`] : ['/bin/sleep', String(ms / 1000)]
  await run($, argv, ms + 5000)
}

/** Starts the callback helper apart from Claude Code: it launches itself detached and returns. */
export async function launchHelper($: EngineInterface, host: Host, tools: Tools, script: string, dir: string): Promise<void> {
  await run($, [tools.node, nativePath(host, script), '--detach', nativePath(host, dir), tools.cloudflared], 15000)
}

// ---------------------------------------------------------------------------
// The clipboard and private files

/** What's on the clipboard of this computer, as text; null where nothing could read it. */
export async function readClipboard($: EngineInterface, host: Host): Promise<string | null> {
  const argv =
    host.platform === 'macos'
      ? ['/usr/bin/pbpaste']
      : host.platform === 'windows'
        ? [powershell(host), '-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw']
        : host.platform === 'wsl'
          ? ['/bin/sh', '-c', 'powershell.exe -NoProfile -NonInteractive -Command "Get-Clipboard -Raw"']
          : ['/bin/sh', '-c', 'wl-paste --no-newline 2>/dev/null || xclip -selection clipboard -o 2>/dev/null || xsel --clipboard --output']
  const got = await run($, argv, 10000).catch(() => null)

  return got === null || got.exitCode !== 0 ? null : got.stdout.replace(/\r\n/g, '\n')
}

/** Empties the clipboard, so a key saved from it doesn't linger there. */
export async function clearClipboard($: EngineInterface, host: Host): Promise<void> {
  const argv =
    host.platform === 'macos'
      ? ['/bin/sh', '-c', 'printf "" | /usr/bin/pbcopy']
      : host.platform === 'windows'
        ? [powershell(host), '-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -Value " "']
        : host.platform === 'wsl'
          ? ['/bin/sh', '-c', 'printf " " | clip.exe']
          : ['/bin/sh', '-c', 'printf "" | wl-copy 2>/dev/null || printf "" | xclip -selection clipboard 2>/dev/null || printf "" | xsel --clipboard --input']
  await run($, argv, 10000).catch(() => undefined)
}

/** Makes a file readable by its owner alone (macOS, Linux); a Windows profile folder already is. */
export async function makePrivate($: EngineInterface, host: Host, file: string, folder: string): Promise<void> {
  if (host.platform === 'windows') return
  await run($, ['/bin/chmod', '700', folder], 5000).catch(() => undefined)
  await run($, ['/bin/chmod', '600', file], 5000).catch(() => undefined)
}

// ---------------------------------------------------------------------------
// The browser and the clock

/** Opens an https address in the default browser. */
export async function openUrl($: EngineInterface, host: Host, url: string): Promise<void> {
  const argv =
    host.platform === 'macos'
      ? ['/usr/bin/open', url]
      : host.platform === 'windows'
        ? // rundll32 hands the address to the browser whole: no shell reads its & or %.
          [system32(host, 'rundll32.exe'), 'url.dll,FileProtocolHandler', url]
        : host.platform === 'wsl'
          ? ['/bin/sh', '-c', 'if command -v wslview >/dev/null; then exec wslview "$1"; else exec explorer.exe "$1"; fi', 'sh', url]
          : ['/bin/sh', '-c', 'exec xdg-open "$1"', 'sh', url]
  await run($, argv, 10000).catch(() => undefined)
}

/** This computer's offset from UTC in minutes (-0800 → -480), for the dates a post shows. */
export async function utcOffset($: EngineInterface, host: Host): Promise<number> {
  try {
    if (host.platform === 'windows') {
      const said = await run($, [powershell(host), '-NoProfile', '-NonInteractive', '-Command', '[int][TimeZoneInfo]::Local.GetUtcOffset([DateTime]::Now).TotalMinutes'], 15000)
      const minutes = Number(said.stdout.trim())

      return Number.isFinite(minutes) ? minutes : 0
    }
    const found = /^([+-])(\d{2})(\d{2})/.exec((await run($, ['/bin/date', '+%z'], 5000)).stdout.trim())
    if (found === null) return 0

    return (found[1] === '-' ? -1 : 1) * (Number(found[2]) * 60 + Number(found[3]))
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------
// Pictures

/** Fetches an https address to a file. */
export async function download($: EngineInterface, host: Host, tools: Tools, url: string, out: string): Promise<boolean> {
  if (tools.curl === '') return false
  const got = await run(
    $,
    [tools.curl, '-sS', '-L', '--proto', '=https', '--max-time', '20', '--max-filesize', '8000000', '-o', nativePath(host, out), url],
    30000,
  ).catch(() => null)

  return got !== null && got.exitCode === 0
}

// Windows' own image library, which every Windows has: scale to fit `edge`, flatten onto white, save as a JPEG at `quality`.
const POWERSHELL_RESIZE = [
  'Add-Type -AssemblyName System.Drawing',
  '$src = [System.Drawing.Image]::FromFile($env:GB_IN)',
  '$edge = [double]$env:GB_EDGE',
  '$scale = [Math]::Min(1.0, [Math]::Min($edge / $src.Width, $edge / $src.Height))',
  '$w = [Math]::Max(1, [int][Math]::Round($src.Width * $scale)); $h = [Math]::Max(1, [int][Math]::Round($src.Height * $scale))',
  '$bmp = New-Object System.Drawing.Bitmap $w, $h',
  '$g = [System.Drawing.Graphics]::FromImage($bmp)',
  '$g.Clear([System.Drawing.Color]::White); $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
  '$g.DrawImage($src, 0, 0, $w, $h); $g.Dispose(); $src.Dispose()',
  "$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }",
  '$params = New-Object System.Drawing.Imaging.EncoderParameters 1',
  '$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$env:GB_QUALITY)',
  '$bmp.Save($env:GB_OUT, $codec, $params); $bmp.Dispose()',
].join('; ')

/** Makes `raw` into a JPEG at most `edge` px on its longer side, at `quality` (0–100). */
export async function resize($: EngineInterface, host: Host, resizer: Resizer, raw: string, out: string, edge: number, quality: number): Promise<boolean> {
  let argv: string[]
  let env: Record<string, string> | undefined
  switch (resizer.kind) {
    case 'sips':
      argv = [resizer.path, '-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), '-Z', String(edge), raw, '--out', out]
      break
    case 'magick':
    case 'convert':
      // The first frame of a GIF, turned upright, shrunk only (never enlarged), onto white.
      argv = [resizer.path, `${nativePath(host, raw)}[0]`, '-auto-orient', '-resize', `${edge}x${edge}>`, '-background', 'white', '-flatten', '-quality', String(quality), `jpeg:${nativePath(host, out)}`]
      break
    case 'powershell':
      argv = [resizer.path, '-NoProfile', '-NonInteractive', '-Command', POWERSHELL_RESIZE]
      env = { GB_IN: nativePath(host, raw), GB_OUT: nativePath(host, out), GB_EDGE: String(edge), GB_QUALITY: String(quality) }
      break
  }
  const made = await run($, argv, 30000, env).catch(() => null)

  return made !== null && made.exitCode === 0
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Standard base64 as bytes (padding and anything else ignored). */
export function bytesOf(base64: string): Uint8Array {
  const out = new Uint8Array(Math.floor((base64.length * 3) / 4))
  let bits = 0
  let value = 0
  let n = 0
  for (const ch of base64) {
    const digit = BASE64.indexOf(ch)
    if (digit < 0) continue
    value = ((value << 6) | digit) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[n++] = (value >> bits) & 0xff
    }
  }

  return out.subarray(0, n)
}

/** A JPEG's or PNG's size in pixels, read from its header; null for anything else. */
export function imageSize(bytes: Uint8Array): { width: number; height: number; type: 'image/jpeg' | 'image/png' } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const at = (i: number) => ((bytes[i] ?? 0) << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)

    return { width: at(16), height: at(20), type: 'image/png' }
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1
      continue
    }
    const marker = bytes[i + 1] ?? 0
    // Start-of-frame markers carry the size; DHT (C4), JPG (C8) and DAC (CC) share the range but don't.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0)
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0)

      return width > 0 && height > 0 ? { width, height, type: 'image/jpeg' } : null
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    i += 2 + (((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0))
  }

  return null
}

/**
 * Smaller copies X's image servers already keep of a picture, smallest last:
 * where nothing on this computer can shrink a picture, one of these may fit as is.
 */
export function smallerCopies(url: string): string[] {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return []
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'pbs.twimg.com') return []
  // Profile pictures: name_normal.jpg (48 px), _bigger (73 px), _400x400, or none.
  const profile = /^(\/profile_images\/.+?)(?:_(?:normal|bigger|mini|\d+x\d+))?(\.[a-z]+)$/i.exec(parsed.pathname)
  if (profile !== null) return [`https://pbs.twimg.com${profile[1]}_bigger${profile[2]}`, `https://pbs.twimg.com${profile[1]}_normal${profile[2]}`]
  // Photos and video previews: ?format=jpg&name=small (680 px), 360x360, 240x240 (each fits inside).
  const path = parsed.pathname.replace(/\.(jpe?g|png|webp)$/i, '')

  return ['small', '360x360', '240x240'].map(name => `https://pbs.twimg.com${path}?format=jpg&name=${name}`)
}
