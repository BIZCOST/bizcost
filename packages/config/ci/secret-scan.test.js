import { execFileSync } from 'node:child_process'
import { createHash, createHmac, generateKeyPairSync, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Once the repository is private (D-367), nothing on GitHub stops a pushed key: on a private
// repository of a personal account push protection and secret scanning end (D-369). This is our own
// guard, and it runs while the repository is still public too. It reads every file git would commit
// (tracked, and untracked but not ignored) and fails on a key-shaped string of a provider this project
// uses. It runs in `pnpm check`, which passes before every commit, and in CI's `check` job, which can
// only report: the commit is on GitHub by then, so a key found there is rotated (docs/ARCHITECTURE.md
// §Runbooks › "Keys and secrets rotation"), not just deleted. It reads every package's files, so
// Turborepo never replays this package's tests from its cache (packages/config/turbo.json): a cached
// pass would hide a key added elsewhere.
//
// Never write a key-shaped literal, in a test either: build it at runtime, as the tests below do.

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const THIS_FILE = 'packages/config/ci/secret-scan.test.js'

// Supabase's local stack signs its demo keys with this published secret (supabase/seed.sql,
// packages/api/demo/local-stack.ts), so a JWT it verifies is no secret.
const LOCAL_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long'

/** Upper case, lower case and digits together: a random key, not a snake_case name. */
const mixed = (text) => /[A-Z]/.test(text) && /[a-z]/.test(text) && /\d/.test(text)

function signedWithTheLocalSecret(jwt) {
  const [header, payload, signature] = jwt.split('.')
  try {
    if (JSON.parse(Buffer.from(header, 'base64url').toString('utf8')).alg !== 'HS256') return false
  } catch {
    return false
  }
  const expected = createHmac('sha256', LOCAL_JWT_SECRET).update(`${header}.${payload}`)
  return expected.digest('base64url') === signature
}

// `hints`: a file with none of them is not searched with the pattern (most files have none).
// `real`: a match it says no to is a look-alike, not a key.
const RULES = [
  { name: 'Supabase secret key', hints: ['sb_secret_'], pattern: /\bsb_secret_[\w-]{20,}/g },
  {
    name: 'Supabase access token',
    hints: ['sbp_'],
    pattern: /\bsbp_(?:oauth_)?[\da-f]{40}\b/g,
  },
  {
    name: 'Supabase database URL with its password',
    hints: ['supabase.co'],
    pattern: /\bpostgres(?:ql)?:\/\/[^\s:/@]+:[^\s@<>[\]{}$`'"]{8,}@[\w.-]*\bsupabase\.com?\b/g,
  },
  { name: 'Resend API key', hints: ['re_'], pattern: /\bre_\w{24,}\b/g, real: mixed },
  {
    name: 'GitHub token',
    hints: ['gh', 'github_pat_'],
    pattern: /\b(?:gh[oprsu]_[\dA-Za-z]{36,}|github_pat_\w{60,})\b/g,
  },
  {
    name: 'private key',
    hints: ['PRIVATE KEY'],
    pattern: /-----BEGIN (?:[\dA-Z]+ )*PRIVATE KEY(?: BLOCK)?-----(?:\s|\\[nr])*[\d+/A-Za-z]{32}/g,
  },
  {
    name: 'JWT',
    hints: ['eyJ'],
    pattern: /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{16,}/g,
    real: (jwt) => !signedWithTheLocalSecret(jwt),
  },
  { name: 'Turnstile secret key', hints: ['0x4AAAAAAA'], pattern: /\b0x4A{7}[\w-]{18,}/g },
  { name: 'AWS access key ID', hints: ['AKIA', 'ASIA'], pattern: /\bA(?:KI|SI)A[\dA-Z]{16}\b/g },
  {
    name: 'AWS secret access key',
    hints: ['ecret', 'ECRET'],
    pattern: /aws_?secret_?access_?key\W{1,4}[\d+/A-Za-z]{40}(?![\d+/A-Za-z])/gi,
    real: (match) => mixed(match.slice(-40)),
  },
]

// A harmless fixture that must keep its key shape: its file, its rule and the SHA-256 of the matched
// text in hex (never the text: that would be a key-shaped literal of its own). Keep it short: build a
// test's key at runtime instead. None is needed today.
const ALLOWED = []

const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const allows = (entry, key) =>
  entry.path === key.path && entry.rule === key.rule && entry.sha256 === sha256(key.text)

/** Every key-shaped string in `text`, with its rule and line. */
function keysIn(text) {
  const found = []
  for (const rule of RULES) {
    if (!rule.hints.some((hint) => text.includes(hint))) continue
    for (const match of text.matchAll(rule.pattern)) {
      if (rule.real && !rule.real(match[0])) continue
      const line = text.slice(0, match.index).split('\n').length
      found.push({ rule: rule.name, text: match[0], line })
    }
  }
  return found
}

/** The files git would commit: tracked, and untracked but not ignored. */
function committable() {
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 },
  )
  return [...new Set(listed.toString('utf8').split('\0').filter(Boolean))]
}

/** A file's text; nothing for a deleted file, a folder or a binary file (a NUL byte, as git sees it). */
function textOf(path) {
  let bytes
  try {
    bytes = readFileSync(join(ROOT, path))
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return undefined
    throw error
  }
  return bytes.subarray(0, 8000).includes(0) ? undefined : bytes.toString('utf8')
}

let scanned
/** Every key-shaped string in the files git would commit, the allowed ones included (read once). */
function scan() {
  if (scanned) return scanned
  const files = committable()
  const keys = files.flatMap((path) => keysIn(textOf(path) ?? '').map((key) => ({ path, ...key })))
  scanned = { files, keys }
  return scanned
}

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const randomFrom = (alphabet, length) =>
  Array.from(randomBytes(length), (byte) => alphabet[byte % alphabet.length]).join('')
/** Random letters and digits, all three kinds present. */
const alnum = (length) => `Aa1${randomFrom(ALNUM, length - 3)}`
const glue = (...parts) => parts.join('')

function jwt(header, secret) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const claims = { sub: 'someone', role: 'service_role', exp: 2_000_000_000 }
  const signed = `${encode(header)}.${encode(claims)}`
  return `${signed}.${createHmac('sha256', secret).update(signed).digest('base64url')}`
}

// Fakes in each provider's shape, built here so that no file holds one: [what, its rule, the fake].
function fakes() {
  const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  })
  const supabaseUrl = glue(
    'postgresql://bizcost_api.abcdefghijklmnopqrst:',
    alnum(32),
    '@aws-0-ap-south-1.pooler.supabase',
    '.com:6543/postgres',
  )
  return [
    ['a Supabase secret key', 'Supabase secret key', glue('sb_', 'secret_', alnum(32))],
    [
      'a Supabase access token',
      'Supabase access token',
      glue('sbp', '_', randomBytes(20).toString('hex')),
    ],
    ['a database URL with its password', 'Supabase database URL with its password', supabaseUrl],
    ['a Resend API key', 'Resend API key', glue('re', '_', alnum(8), '_', alnum(24))],
    ['a GitHub token', 'GitHub token', glue('gh', 'p_', alnum(36))],
    [
      'a fine-grained GitHub token',
      'GitHub token',
      glue('github', '_pat_', alnum(22), '_', alnum(59)),
    ],
    ['a private key', 'private key', pem],
    ['a private key inside JSON', 'private key', JSON.stringify({ key: pem })],
    ['a JWT signed with another secret', 'JWT', jwt({ alg: 'HS256', typ: 'JWT' }, randomBytes(32))],
    ['a JWT signed with a key pair', 'JWT', jwt({ alg: 'ES256', kid: 'k' }, randomBytes(32))],
    ['a Turnstile secret key', 'Turnstile secret key', glue('0x4', 'AAAAAAA', alnum(25))],
    [
      'an AWS access key ID',
      'AWS access key ID',
      glue('AK', 'IA', randomFrom('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 16)),
    ],
    [
      'an AWS secret access key',
      'AWS secret access key',
      glue('aws_secret', '_access_key = "', alnum(40), '"'),
    ],
  ]
}

describe('no key in the files git would commit (D-369)', () => {
  it.each(fakes())('finds %s', (_what, rule, fake) => {
    expect(keysIn(`const value = ${fake}\n`).map((key) => key.rule)).toEqual([rule])
  })

  it('leaves alone what only looks like one', () => {
    const lookalikes = [
      glue('sb_', 'secret_x'),
      glue('sb_', 'secret_…'),
      glue('sb_', 'publishable_', alnum(30)), // public
      glue('1x', '0'.repeat(31), 'AA'), // Turnstile's published test secret
      glue('0x4', 'AAAAAAA', alnum(14)), // a Turnstile site key, which is public
      jwt({ alg: 'HS256', typ: 'JWT' }, LOCAL_JWT_SECRET),
      glue('-----BEGIN ', 'PRIVATE KEY-----'),
      'postgresql://bizcost_api.<prod-ref>:<password>@<pooler-host>:6543/postgres',
      'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
      glue('re', '_render_the_whole_page_once_more'),
      glue('re', '_123456789'),
    ]
    expect(keysIn(lookalikes.join('\n'))).toEqual([])
  })

  it('finds none outside the allowlist', () => {
    const { files, keys } = scan()
    // It read the files: this one is among them, tracked or still untracked.
    expect(files).toContain(THIS_FILE)
    const found = keys
      .filter((key) => !ALLOWED.some((entry) => allows(entry, key)))
      .map((key) => `${key.path}:${key.line} ${key.rule} (${key.text.slice(0, 4)}…)`)
    expect(
      found,
      'Remove each key, rotate it if it was ever pushed, build test keys at runtime',
    ).toEqual([])
  })

  it('keeps no allowlist entry that no longer matches', () => {
    const { keys } = scan()
    expect(ALLOWED.filter((entry) => !keys.some((key) => allows(entry, key)))).toEqual([])
  })
})
