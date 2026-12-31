import * as fs from 'node:fs';
import * as path from 'node:path';
import { Browser, BrowserContext, Page } from '@playwright/test';

/**
 * Catalogue of Casdoor seed users for the owncast-ui e2e matrix. Adapted from
 * the proven hugmesh.games/e2e helper, but keyed to THIS app's session model:
 * the owncast-ui (and its host) persist a {@link SnapSession} under the
 * `hug.session` localStorage key (see src/app/session.service.ts), whose
 * `roles: string[]` drives every guard — owncastStreamGuard, owncastManageGuard,
 * owncastModGuard — via the lowercased, reserved-prefix-stripped role flags
 * canStream / canManage / canManageAll / canModerate.
 *
 * The owncast remote is the OPTIONAL streaming service's UI half, so the
 * catalogue exercises the THREE coverage classes the wave demands:
 *   - USER-SITUATIONAL  — each owncast view, ALLOW + DENY-to-forbidden, plus the
 *                         streamer's disabled+helptext public-visibility gate.
 *   - MULTIUSER         — an admin grants a streamer broadcast; a mod moderates.
 *   - CROSS-USER        — a domain-A admin DENIED on a domain-B streamer (server
 *                         domain-scope), and a plain streamer DENIED on the
 *                         grants/moderation consoles.
 *
 * The owncast role model (mirrors hugmesh-owncast-bff-api SecurityConfig):
 *   STREAM   = ROLE_OWNCAST              → the streamer's OWN "My Stream" console.
 *   MANAGE   = ADMIN | SUPERADMIN        → the Broadcast Grants console.
 *   MANAGE-ALL = SUPERADMIN              → list-active + history read panels.
 *   MODERATE = MOD | ADMIN | SUPERADMIN  → the moderation view.
 *
 * NOTE the platform quirk encoded in session.service.ts: a SUPERADMIN does NOT
 * automatically carry the bare 'owncast' role, so a superadmin WITHOUT 'owncast'
 * cannot reach "My Stream" (canStream is hasOwncastRole only). The seed users
 * model that explicitly.
 *
 * Passwords resolve via {@link passwordFor} — per-user override env, then the
 * shared `E2E_PASSWORD` env, then the run-state credentials file that
 * `make stack-seed` (hugmesh-generator) writes. There is no literal fallback:
 * an unresolved password throws rather than silently authenticating with a
 * guessable default.
 */
export type RoleKind = 'streamer' | 'mod' | 'admin' | 'superadmin' | 'user';

export interface SeedUser {
  /** CLI-friendly username referenced from .feature lines. */
  username: string;
  /** env var the compose overlay routes the cred through. */
  passwordEnv: string;
  /** Identity provider — owncast-ui sessions are google- or discord-backed. */
  provider: 'google' | 'discord';
  /** The lowercased Casdoor roles this user carries in `hug.session.roles`. */
  roles: string[];
  /** Drives role-specific assertions. */
  kind: RoleKind;
  /** Brand/domain this user belongs to — used by the cross-domain DENY specs. */
  domain?: string;
}

export const SEED_USERS: SeedUser[] = [
  // ── Plain streamer — ROLE_OWNCAST only. Sees ONLY "My Stream"; the grants and
  //    moderation guards send them to /owncast/forbidden. Their public-visibility
  //    radio is DISABLED with helptext until an admin grants broadcast.
  { username: 'e2e-owncast', passwordEnv: 'E2E_OWNCAST_PASSWORD', provider: 'google', roles: ['user', 'owncast'], kind: 'streamer', domain: 'domain-a' },
  // A second streamer in a DIFFERENT brand — the cross-domain isolation target.
  { username: 'e2e-tenant2-owncast', passwordEnv: 'E2E_TENANT2_OWNCAST_PASSWORD', provider: 'discord', roles: ['user', 'owncast'], kind: 'streamer', domain: 'domain-b' },

  // ── Mod — MODERATE (mod). Sees Moderation; the grants guard forbids them; and
  //    WITHOUT 'owncast' the My-Stream guard forbids them too (mods aren't
  //    automatically streamers). Their moderation actions are domain-scoped.
  { username: 'e2e-mod', passwordEnv: 'E2E_MOD_PASSWORD', provider: 'google', roles: ['user', 'mod'], kind: 'mod', domain: 'domain-a' },

  // ── Domain admins — MANAGE (admin) + MODERATE (admin inherits). e2e-owncast-admin
  //    governs ONLY brand A; the cross-user isolation scenario asserts a domain-B
  //    streamer's grant is out of A's reach at the bff. Admin carries 'owncast'
  //    too so they have their own stream surface.
  { username: 'e2e-owncast-admin', passwordEnv: 'E2E_OWNCAST_ADMIN_PASSWORD', provider: 'google',  roles: ['user', 'owncast', 'admin'], kind: 'admin', domain: 'domain-a' },
  { username: 'e2e-tenant2-owncast-admin', passwordEnv: 'E2E_TENANT2_OWNCAST_ADMIN_PASSWORD', provider: 'discord', roles: ['user', 'owncast', 'admin'], kind: 'admin', domain: 'domain-b' },

  // ── Superadmin — MANAGE-ALL (the list-active + history SUPERADMIN read
  //    panels) + cross-domain. Carries 'owncast' here so the superadmin also has
  //    a My-Stream surface; canManageAll is the superadmin-only gate.
  { username: 'e2e-owncast-superadmin', passwordEnv: 'E2E_OWNCAST_SUPERADMIN_PASSWORD', provider: 'google', roles: ['user', 'owncast', 'superadmin'], kind: 'superadmin' },

  // ── Plain user — no owncast role at all. Even though the host let them reach
  //    the /owncast mount, EVERY child guard forbids them, and the default
  //    route (owncastLandingRedirect: first of stream/grants/moderation the
  //    role can open) has nowhere to send them but /owncast/forbidden. The
  //    floor of the DENY matrix and the "feature greyed-out / no access" surface.
  { username: 'e2e-user', passwordEnv: 'E2E_USER_PASSWORD', provider: 'google', roles: ['user'], kind: 'user', domain: 'domain-a' },
];

/**
 * Walk up from `dir` looking for `filename`, the way you'd look for a `.git`
 * or `package.json` root. This repo is a CONSUMER of hugmesh-generator's
 * credentials file, not the generator: Playwright runs in its own process
 * (possibly its own container) and may be invoked with `cwd` at the repo root
 * or at `e2e/`, either of which the generator could consider "here" when it
 * wrote `.e2e-credentials`. Returns `undefined` — never throws — when the walk
 * reaches the filesystem root without a match.
 */
function findUpward(filename: string, dir: string): string | undefined {
  for (;;) {
    const candidate = path.join(dir, filename);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
}

/**
 * The run-state credentials file path to use: `E2E_CREDENTIALS_FILE` verbatim
 * if set (its existence is checked when reading, not here — an explicit path
 * that doesn't exist yet should show up in the error message, not be silently
 * swapped for something else), otherwise the nearest `.e2e-credentials`
 * walking up from `cwd`, otherwise the conventional `<cwd>/.e2e-credentials`
 * path (used only for the "not found" error message).
 */
function credentialsFilePath(): string {
  return (
    process.env['E2E_CREDENTIALS_FILE']
    ?? findUpward('.e2e-credentials', process.cwd())
    ?? path.join(process.cwd(), '.e2e-credentials')
  );
}

/**
 * Parse the plain `KEY=value` run-state credentials file written by
 * hugmesh-generator's `e2e_password_ensure()` (`tests/stack/e2e-password.sh`
 * in that repo — no quoting, no `export` keyword, so it also sources with
 * `set -a; . file; set +a` and loads via `docker compose --env-file`).
 *
 * A missing or unreadable file is the expected, common case — a fresh
 * checkout before anyone has run `make stack-seed` — so this returns an empty
 * map rather than throwing; the caller turns "nothing resolved" into one clear
 * error instead of letting an `ENOENT` stack trace stand in for it.
 */
function readCredentialsFile(filePath: string): Map<string, string> {
  const values = new Map<string, string>();
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return values;
  }
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      continue;
    }
    values.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  return values;
}

/**
 * Resolve a seed user's password. Precedence (Rule 4 of the random-password
 * contract — consumers RESOLVE, they never invent):
 *
 *   1. the per-user override, `process.env[user.passwordEnv]`
 *   2. the shared override/propagation var, `process.env.E2E_PASSWORD`
 *   3. the run-state credentials file (`E2E_CREDENTIALS_FILE` or a
 *      `.e2e-credentials` walked up from `cwd`), checked under the same two
 *      keys in the same order
 *
 * If none of those resolve, this THROWS — naming `make stack-seed` and the
 * file path it looked for — instead of ever falling back to a literal. A
 * silent literal default is the exact bug this replaces: it would let a
 * misconfigured run authenticate with a guessable password and still go
 * green.
 */
export function passwordFor(user: SeedUser): string {
  const perUser = process.env[user.passwordEnv];
  if (perUser) {
    return perUser;
  }

  const shared = process.env['E2E_PASSWORD'];
  if (shared) {
    return shared;
  }

  const filePath = credentialsFilePath();
  const fromFile = readCredentialsFile(filePath);
  const fileValue = fromFile.get(user.passwordEnv) ?? fromFile.get('E2E_PASSWORD');
  if (fileValue) {
    return fileValue;
  }

  throw new Error(
    `No e2e password for seed user "${user.username}": neither $${user.passwordEnv} nor $E2E_PASSWORD is ` +
      `set, and neither key was found in the run-state credentials file (${filePath}). Run \`make stack-seed\` ` +
      `(hugmesh-generator) to seed the stack and write that file, or export E2E_CREDENTIALS_FILE to point at ` +
      `wherever it was written, then re-run.`,
  );
}

/**
 * Create a fresh browser context that trusts the e2e self-signed cert AND uses
 * the same baseURL as the playwright config. The default `browser.newContext()`
 * does NOT inherit project-level `use` options (Playwright design choice), so a
 * spec that opens a manual context misses `ignoreHTTPSErrors: true` and every
 * HTTPS request fails the cert check — the native-federation manifest fetch is
 * the first casualty. Specs that need multiple users in parallel (the cross-user
 * isolation matrix) MUST call this instead of `browser.newContext()`.
 */
export async function newE2eContext(browser: Browser): Promise<BrowserContext> {
  return await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: process.env.E2E_BASE_URL ?? 'https://host.docker.internal:8443',
  });
}

/**
 * Drive the federated login form and wait for `hug.session` in localStorage.
 *
 * @cluster-only — this helper hits a LIVE Casdoor + host shell, so it is only
 * exercised by scenarios tagged `@cluster` today (wave 2b ships dark). It is
 * written now so a later wave can un-skip a feature without rewriting steps.
 *
 * The owncast-ui's host shell renders the login micro-frontend; on success the
 * SessionService writes `hug.session` (see set()/broadcast()) and the bff sets
 * the HttpOnly `bff_` session cookie via Set-Cookie. We wait for the
 * `hug.session` key to carry the (non-secret) identity so a follow-up guarded
 * navigation doesn't race the write.
 */
export async function login(page: Page, user: SeedUser): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  // The login remote exposes its form via formControlName selectors (the public
  // selector contract shared across the HugMesh UIs).
  await page.locator('input[formControlName="username"]').waitFor({ state: 'visible', timeout: 15_000 });
  await page.fill('input[formControlName="username"]', user.username);
  await page.fill('input[formControlName="password"]', passwordFor(user));
  await page.click('button.login-btn');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60_000 });
  await page.waitForFunction(
    () => {
      const raw = window.localStorage.getItem('hug.session');
      if (!raw) return false;
      try {
        return Boolean(JSON.parse(raw).id);
      } catch {
        return false;
      }
    },
    undefined,
    { timeout: 15_000 },
  );
}

/**
 * Seed a {@link SnapSession} directly into localStorage WITHOUT a Casdoor round
 * trip. Mirrors the shape SessionService.set() writes, so guards reading the
 * `roles` array behave exactly as in production. Used by the offline/dark
 * scenarios that assert pure client-side guard behaviour (forbidden redirect,
 * role-aware nav, skip-link focus, disabled+helptext) without needing the BFF.
 * No browser bearer is seeded — /bff/* is authenticated by the HttpOnly `bff_`
 * cookie (set server-side on a real login), so the dark/offline scenarios that
 * use this helper exercise pure client-side guard behaviour only.
 */
export async function seedSession(page: Page, user: SeedUser): Promise<void> {
  const session = {
    id: `${user.provider}:${user.username}@example.test`,
    label: user.username,
    provider: user.provider,
    roles: user.roles,
    registrationComplete: true,
  };
  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    ['hug.session', JSON.stringify(session)] as const,
  );
  await seedRealSession(page, user);
}

/**
 * Give a seeded persona a REAL gateway session too (hugmesh-generator#618).
 *
 * Against a live gateway the hug.session mirror alone mounts no remote: the
 * gateway serves each remoteEntry.json only to a request that carries a real
 * `bff_` session cookie, so a seeded row could never load the remote behind it.
 * With E2E_SEED_REAL_SESSION=1 the persona is also signed in through the
 * gateway's native POST /bff/login on this page's own context, so the HttpOnly
 * cookie lands in the cookie jar the page uses. Off by default: the offline
 * scenarios still need no BFF. A non-200 fails the step by name rather than
 * leaving a page that looks signed in and loads nothing.
 */
async function seedRealSession(page: Page, user: SeedUser): Promise<void> {
  if (process.env['E2E_SEED_REAL_SESSION'] !== '1') return;
  const res = await page.context().request.post('/bff/login', {
    data: { username: user.username, password: passwordFor(user) },
  });
  if (res.status() !== 200) {
    throw new Error(
      `E2E_SEED_REAL_SESSION=1: POST /bff/login for "${user.username}" answered ${res.status()}. ` +
        'The persona must exist on this stack: run `make stack-seed` (hugmesh-generator) first.',
    );
  }
}

/** Clear the session — used between role swaps so a stale identity doesn't carry
 *  into the next scenario's guard check. */
export async function clearSession(page: Page): Promise<void> {
  await page.evaluate(() => window.localStorage.removeItem('hug.session'));
}
