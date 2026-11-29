import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import { resultsOf } from '../hooks/protocol'
import { embedSvg, layoutOf } from '../hooks/embed'
import { ARIAL_FACE, SF_FACE, useFace } from '../hooks/font'
import { shimmerSvg } from '../hooks/shimmer'
import type { Host, Tools } from '../hooks/host'
import {
  bytesOf,
  download,
  findTools,
  hostOf,
  imageSize,
  installHint,
  isAlive,
  launchHelper,
  nativePath,
  openUrl,
  pause,
  platformOf,
  removeFile,
  resize,
  smallerCopies,
  utcOffset,
} from '../hooks/host'

type Ran = { argv: string[]; env?: Record<string, string> }

/** Just the two parts of `$` the OS layer uses: processes, answered by `answer`, and files that exist. */
function fake(answer: (argv: readonly string[]) => { exitCode?: number; stdout?: string } = () => ({}), existing: readonly string[] = []) {
  const ran: Ran[] = []
  const $ = {
    process: {
      run: async (argv: readonly string[], init?: { env?: Record<string, string> }) => {
        ran.push({ argv: [...argv], env: init?.env })

        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...answer(argv) }
      },
    },
    fs: { exists: async (path: string) => existing.includes(path) },
  } as unknown as EngineInterface

  return { $, ran }
}

const WINDOWS: Host = hostOf('windows', { userProfile: 'C:\\Users\\ada', systemRoot: 'C:\\Windows', localAppData: 'C:\\Users\\ada\\AppData\\Local' })
const LINUX: Host = hostOf('linux', { home: '/home/ada' })
const WSL: Host = hostOf('wsl', { home: '/home/ada' })
const MAC: Host = hostOf('macos', { home: '/Users/ada' })

test('the platform the engine names picks the host, and an unknown one is treated as Unix', () => {
  expect(platformOf('windows')).toBe('windows')
  expect(platformOf('wsl')).toBe('wsl')
  expect(platformOf('macos')).toBe('macos')
  expect(platformOf('unknown')).toBe('linux')
  expect(platformOf(undefined)).toBe('linux')
  expect(WINDOWS.home).toBe('C:\\Users\\ada')
  expect(hostOf('windows', {}).systemRoot).toBe('C:\\Windows')
  expect(nativePath(WINDOWS, 'C:\\Users\\ada/.claude/data/callbacks/tunnel.json')).toBe('C:\\Users\\ada\\.claude\\data\\callbacks\\tunnel.json')
  expect(nativePath(LINUX, '/a/b')).toBe('/a/b')
})

test('on Windows the tools are found with where.exe and their usual install folders, and pictures shrink with PowerShell', async () => {
  const { $, ran } = fake(
    argv => (argv[0]?.endsWith('where.exe') ? { exitCode: 1, stdout: 'C:\\Program Files\\nodejs\\node.exe\r\n' } : {}),
    ['C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Windows\\System32\\curl.exe'],
  )
  const tools = await findTools($, WINDOWS)
  expect(ran[0]?.argv).toEqual(['C:\\Windows\\System32\\where.exe', 'node', 'cloudflared', 'magick'])
  expect(tools).toEqual({
    node: 'C:\\Program Files\\nodejs\\node.exe',
    cloudflared: 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    curl: 'C:\\Windows\\System32\\curl.exe',
    resizer: { kind: 'powershell', path: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' },
  })

  // ImageMagick, where installed, shrinks pictures in PowerShell's place.
  const withMagick = await findTools(fake(argv => (argv[0]?.endsWith('where.exe') ? { stdout: 'C:\\Tools\\magick.exe\r\nC:\\Tools\\cloudflared.exe\r\n' } : {})).$, WINDOWS)
  expect(withMagick.resizer).toEqual({ kind: 'magick', path: 'C:\\Tools\\magick.exe' })
  expect(withMagick.cloudflared).toBe('C:\\Tools\\cloudflared.exe')
  expect(withMagick.node).toBe('')
  expect(installHint(WINDOWS, 'cloudflared')).toContain('winget install --id Cloudflare.cloudflared')
  expect(installHint(WINDOWS, 'node')).toContain('winget install --id OpenJS.NodeJS.LTS')
})

test("on Windows files, processes, pauses, the helper, the browser and the clock use Windows' own commands", async () => {
  const tools: Tools = { node: 'C:\\node\\node.exe', cloudflared: 'C:\\cf\\cloudflared.exe', curl: 'C:\\Windows\\System32\\curl.exe', resizer: null }
  const { $, ran } = fake(argv => {
    if (argv[0]?.endsWith('tasklist.exe')) return { stdout: argv[2] === 'PID eq 4242' ? '"node.exe","4242","Console","1","40,000 K"\r\n' : 'INFO: No tasks are running which match the specified criteria.\r\n' }
    if (argv[0]?.endsWith('powershell.exe')) return { stdout: '-480\r\n' }

    return {}
  })

  await removeFile($, WINDOWS, 'C:\\Users\\ada/.claude/data/callbacks/tunnel.json')
  expect(ran.at(-1)?.argv).toEqual(['C:\\Windows\\System32\\cmd.exe', '/d', '/c', 'del', '/f', '/q', 'C:\\Users\\ada\\.claude\\data\\callbacks\\tunnel.json'])
  expect(await isAlive($, WINDOWS, 4242)).toBe(true)
  expect(await isAlive($, WINDOWS, 4243)).toBe(false)
  expect(await isAlive($, WINDOWS, undefined)).toBe(false)
  await pause($, WINDOWS, tools, 500)
  expect(ran.at(-1)?.argv).toEqual(['C:\\node\\node.exe', '-e', 'setTimeout(() => {}, 500)'])
  await launchHelper($, WINDOWS, tools, 'C:\\mod/helper/callback-listener.mjs', 'C:\\data/callbacks')
  expect(ran.at(-1)?.argv).toEqual(['C:\\node\\node.exe', 'C:\\mod\\helper\\callback-listener.mjs', '--detach', 'C:\\data\\callbacks', 'C:\\cf\\cloudflared.exe'])
  await openUrl($, WINDOWS, 'https://x.com/adapark/status/1?s=20&t=a')
  expect(ran.at(-1)?.argv).toEqual(['C:\\Windows\\System32\\rundll32.exe', 'url.dll,FileProtocolHandler', 'https://x.com/adapark/status/1?s=20&t=a'])
  expect(await utcOffset($, WINDOWS)).toBe(-480)

  // A picture: curl.exe fetches it, PowerShell's System.Drawing shrinks it, the paths passed in its environment.
  expect(await download($, WINDOWS, tools, 'https://pbs.twimg.com/media/A.jpg', 'C:\\data/pictures/p.raw')).toBe(true)
  expect(ran.at(-1)?.argv).toContain('C:\\data\\pictures\\p.raw')
  await resize($, WINDOWS, { kind: 'powershell', path: 'ps.exe' }, 'C:\\data/pictures/p.raw', 'C:\\data/pictures/p.jpg', 640, 48)
  expect(ran.at(-1)?.argv.slice(0, 4)).toEqual(['ps.exe', '-NoProfile', '-NonInteractive', '-Command'])
  expect(ran.at(-1)?.argv[4]).toContain('System.Drawing')
  expect(ran.at(-1)?.env).toEqual({ GB_IN: 'C:\\data\\pictures\\p.raw', GB_OUT: 'C:\\data\\pictures\\p.jpg', GB_EDGE: '640', GB_QUALITY: '48' })
})

test('on Linux the tools are found on the PATH, pictures shrink with ImageMagick, and pages open with xdg-open (wslview under WSL)', async () => {
  const { $, ran } = fake(argv => (argv[0] === '/bin/sh' && String(argv[2]).includes('command -v') ? { stdout: '/usr/bin/node\n/usr/local/bin/cloudflared\n/usr/bin/curl\n\n/usr/bin/convert\n' } : {}))
  const tools = await findTools($, LINUX)
  expect(ran[0]?.argv[2]).toContain('/home/linuxbrew/.linuxbrew/bin')
  expect(tools).toEqual({ node: '/usr/bin/node', cloudflared: '/usr/local/bin/cloudflared', curl: '/usr/bin/curl', resizer: { kind: 'convert', path: '/usr/bin/convert' } })

  await resize($, LINUX, { kind: 'convert', path: '/usr/bin/convert' }, '/d/p.raw', '/d/p.jpg', 96, 80)
  expect(ran.at(-1)?.argv).toEqual(['/usr/bin/convert', '/d/p.raw[0]', '-auto-orient', '-resize', '96x96>', '-background', 'white', '-flatten', '-quality', '80', 'jpeg:/d/p.jpg'])
  await openUrl($, LINUX, 'https://x.com/a/status/1')
  expect(ran.at(-1)?.argv).toEqual(['/bin/sh', '-c', 'exec xdg-open "$1"', 'sh', 'https://x.com/a/status/1'])
  await openUrl($, WSL, 'https://x.com/a/status/1')
  expect(ran.at(-1)?.argv[2]).toContain('wslview')
  await removeFile($, LINUX, '/d/tunnel.json')
  expect(ran.at(-1)?.argv).toEqual(['/bin/rm', '-f', '/d/tunnel.json'])
  expect(await isAlive($, LINUX, 4242)).toBe(true)
  expect(ran.at(-1)?.argv).toEqual(['/bin/sh', '-c', 'kill -0 "$1" 2>/dev/null', 'sh', '4242'])
  expect(installHint(LINUX, 'cloudflared')).toContain('developers.cloudflare.com')

  // Without ImageMagick nothing shrinks pictures; X's smaller copies stand in.
  const bare = await findTools(fake(argv => (argv[0] === '/bin/sh' ? { stdout: '/usr/bin/node\n/usr/bin/cloudflared\n/usr/bin/curl\n\n\n' } : {})).$, LINUX)
  expect(bare.resizer).toBe(null)
})

test('on macOS sips shrinks pictures and open opens pages, as before', async () => {
  const { $, ran } = fake(argv => (argv[0] === '/bin/sh' ? { stdout: '/opt/homebrew/bin/node\n/opt/homebrew/bin/cloudflared\n\n\n\n' } : {}))
  const tools = await findTools($, MAC)
  expect(tools).toEqual({ node: '/opt/homebrew/bin/node', cloudflared: '/opt/homebrew/bin/cloudflared', curl: '/usr/bin/curl', resizer: { kind: 'sips', path: '/usr/bin/sips' } })
  await resize($, MAC, tools.resizer!, '/d/p.raw', '/d/p.jpg', 96, 80)
  expect(ran.at(-1)?.argv).toEqual(['/usr/bin/sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', '96', '/d/p.raw', '--out', '/d/p.jpg'])
  await openUrl($, MAC, 'https://x.com/a/status/1')
  expect(ran.at(-1)?.argv).toEqual(['/usr/bin/open', 'https://x.com/a/status/1'])
  expect(installHint(MAC, 'cloudflared')).toBe('`brew install cloudflared`')
})

test("a picture's size comes from its own header, JPEG or PNG", () => {
  expect([...bytesOf('/9j/')]).toEqual([0xff, 0xd8, 0xff])
  expect([...bytesOf('aGVsbG8=')]).toEqual([...'hello'].map(ch => ch.charCodeAt(0)))
  // SOI, an APP0 segment, then a baseline frame of 200 × 100.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc4, 0x00, 0x02, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0xc8, 0x03, 0, 0, 0, 0])
  expect(imageSize(jpeg)).toEqual({ width: 200, height: 100, type: 'image/jpeg' })
  const png = new Uint8Array(32)
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 48, 0, 0, 0, 48])
  expect(imageSize(png)).toEqual({ width: 48, height: 48, type: 'image/png' })
  expect(imageSize(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe(null)
})

test("X's image servers' smaller copies stand in where nothing can shrink a picture", () => {
  expect(smallerCopies('https://pbs.twimg.com/profile_images/123/abc_400x400.jpg')).toEqual([
    'https://pbs.twimg.com/profile_images/123/abc_bigger.jpg',
    'https://pbs.twimg.com/profile_images/123/abc_normal.jpg',
  ])
  expect(smallerCopies('https://pbs.twimg.com/profile_images/123/abc.png')[0]).toBe('https://pbs.twimg.com/profile_images/123/abc_bigger.png')
  expect(smallerCopies('https://pbs.twimg.com/media/GxYz.jpg?name=orig')).toEqual([
    'https://pbs.twimg.com/media/GxYz?format=jpg&name=small',
    'https://pbs.twimg.com/media/GxYz?format=jpg&name=360x360',
    'https://pbs.twimg.com/media/GxYz?format=jpg&name=240x240',
  ])
  expect(smallerCopies('https://example.com/a.jpg')).toEqual([])
  expect(smallerCopies('http://pbs.twimg.com/media/a.jpg')).toEqual([])
})

test('off a Mac the embed draws in Arial and counts its lines by Arial widths', () => {
  const post = resultsOf({
    posts: [{ id: '1', text: 'W'.repeat(30) + ' ' + 'i'.repeat(30), author: { name: 'Ada Park', username: 'adapark' }, createdAt: '2026-11-25T12:00:00Z' }],
  }).posts[0]!
  const input = { post, width: 400, avatar: null, media: [], quotedAvatar: null, quotedMedia: [], offsetMinutes: 0, actions: false, bar: true, id: 'a' } as const
  try {
    useFace(ARIAL_FACE)
    const arial = embedSvg(input).source
    expect(arial).toContain("--family:Arial,'Liberation Sans',Arimo")
    expect(shimmerSvg('Searching for a post', 300).source).toContain('Arial')
    const arialHeight = layoutOf(input).height
    useFace(SF_FACE)
    expect(embedSvg(input).source).toContain('--family:-apple-system')
    // Arial's W is wider than San Francisco's, so the same text can take another line.
    expect(arialHeight).toBeGreaterThanOrEqual(layoutOf(input).height)
  } finally {
    useFace(SF_FACE)
  }
})
