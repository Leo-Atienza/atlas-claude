---
name: better-auth
description: "Better Auth 1.7 for Next.js 16: email/password, OAuth, magic links, passkeys, 2FA, organizations, SSO. proxy.ts route protection, the `auth` CLI, Drizzle + Neon adapter."
version: 2.0.0
license: MIT
---

# Better Auth for Next.js 16

The recommended auth library for new TypeScript projects: Lucia is deprecated (March 2025, per lucia-auth.com) and the Auth.js project is now part of Better Auth (per authjs.dev). Plugin-based, ships only what you import.

Before coding in a project, read its installed version (`npm ls better-auth`) and use the docs for that line: <https://www.better-auth.com/llms.txt> is versioned (1.7 latest, 1.6 maintenance, 1.8 beta).

## Version pairing (verified 2026-11-14 via `npm view`)

| Package | Version | Notes |
|---|---|---|
| `better-auth` | `^1.7` | Core + email/password + sessions. 1.7.0 GA 2026-08-18; `latest` 1.7.23. 1.6 is a maintenance line (`release-1.6` tag); 1.8 is in beta. |
| `@better-auth/drizzle-adapter` | same line | The Drizzle adapter the docs install now. The old subpath `better-auth/adapters/drizzle` still exports it. Drizzle v1 relations: `@better-auth/drizzle-adapter/relations-v2`. |
| `drizzle-orm` | `^0.45` | Peer range `^0.45.2 \|\| >=1.0.0-rc.1 <2.0.0`. Other adapters: `@better-auth/prisma-adapter`, `@better-auth/mongo-adapter`. |
| `auth` (CLI) | same line | `npx auth@latest <generate\|migrate\|check\|upgrade\|init\|info>`. **`@better-auth/cli` is deprecated** on npm and frozen at 1.4. Needs Node 22.12+. |

Upgrade `better-auth` and every `@better-auth/*` package together. Coming from 1.6: run `npx auth@latest upgrade` and read the [1.7 upgrade guide](https://better-auth.com/docs/guides/1-7-upgrade-guide) (MCP moved to `@better-auth/mcp`, `oidcProvider` removed, proxy-header trust off by default, cookie cache bound to the session token; databases that ran 1.7.0-1.7.2 have an `account.issuer` column to relax).

## Install

```bash
npm install better-auth @better-auth/drizzle-adapter
# DB driver: pick one (matches your existing setup)
npm install drizzle-orm @neondatabase/serverless
```

Add to `.env.local`:

```bash
BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
BETTER_AUTH_URL=http://localhost:3000

# OAuth (only what you actually use)
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

## Server setup

**`lib/auth.ts`** — the canonical config:

```ts
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { db } from '@/db';
import * as schema from '@/db/auth-schema';

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema,
  }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,    // set true once you wire up email sender
  },

  socialProviders: {
    github: {
      clientId: process.env.GITHUB_CLIENT_ID!,
      clientSecret: process.env.GITHUB_CLIENT_SECRET!,
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7,        // 7 days
    cookieCache: { enabled: true, maxAge: 60 * 5 },   // 5 min signed session_data cookie: skips the DB read, but a revoked session stays valid elsewhere until it expires
  },
});

export type Session = typeof auth.$Infer.Session;
```

## DB schema (auto-generated)

```bash
npx auth@latest generate --output ./db/auth-schema.ts
```

This writes `user`, `session`, `account`, `verification` tables typed for Drizzle. Without `--output` the Drizzle schema goes to `schema.ts` in the project root and the `@/db/auth-schema` import above does not resolve. Commit the file.

Then push to your DB:

```bash
npx drizzle-kit push    # dev
# or: npx drizzle-kit generate && npx drizzle-kit migrate    # prod
```

## Route handler — mounts auth endpoints

**`app/api/auth/[...all]/route.ts`**

```ts
import { auth } from '@/lib/auth';
import { toNextJsHandler } from 'better-auth/next-js';

export const { GET, POST } = toNextJsHandler(auth);
```

This single file exposes:
- `POST /api/auth/sign-up/email`
- `POST /api/auth/sign-in/email`
- `POST /api/auth/sign-out`
- `GET /api/auth/get-session`
- `GET /api/auth/callback/github`
- (and every other endpoint from enabled plugins)

## Client setup

**`lib/auth-client.ts`**

```ts
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_AUTH_URL ?? 'http://localhost:3000',
});

export const { signIn, signUp, signOut, useSession } = authClient;
```

## Sign-up / Sign-in components

```tsx
'use client';

import { signUp, signIn } from '@/lib/auth-client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function SignUpForm() {
  const router = useRouter();
  const [error, setError] = useState<string>();

  async function action(formData: FormData) {
    const { error } = await signUp.email({
      email: formData.get('email') as string,
      password: formData.get('password') as string,
      name: formData.get('name') as string,
    });
    if (error) return setError(error.message);
    router.push('/dashboard');
  }

  return (
    <form action={action} className="space-y-3">
      <input name="name" required className="w-full rounded border px-3 py-2" placeholder="Name" />
      <input name="email" type="email" required className="w-full rounded border px-3 py-2" placeholder="Email" />
      <input name="password" type="password" required className="w-full rounded border px-3 py-2" placeholder="Password" />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className="w-full rounded bg-zinc-900 px-3 py-2 text-white">Sign up</button>
    </form>
  );
}
```

OAuth (one button):

```tsx
'use client';
import { signIn } from '@/lib/auth-client';

export function GitHubButton() {
  return (
    <button onClick={() => signIn.social({ provider: 'github', callbackURL: '/dashboard' })}>
      Continue with GitHub
    </button>
  );
}
```

## Reading the session

### In a Server Component (most common)

```tsx
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

export default async function Dashboard() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect('/sign-in');

  return <h1>Hello {session.user.name}</h1>;
}
```

### In a Client Component (reactive)

```tsx
'use client';
import { useSession } from '@/lib/auth-client';

export function UserMenu() {
  const { data: session, isPending } = useSession();
  if (isPending) return <div>…</div>;
  if (!session) return <a href="/sign-in">Sign in</a>;
  return <div>{session.user.email}</div>;
}
```

### In a Route Handler / Server Action

```ts
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response('Unauthorized', { status: 401 });
  // …
}
```

## Proxy — protecting routes (Next.js 16)

Next.js 16 renamed `middleware` to `proxy`: the file is `proxy.ts` and the exported function is `proxy`. It runs on the Node.js runtime, so it can validate the session against the database.

**`proxy.ts`** (project root, or `src/`)

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';

export async function proxy(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.redirect(new URL('/sign-in', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*'],
};
```

Cheaper variant: `getSessionCookie(request)` from `better-auth/cookies` only checks that a cookie exists. It does **not** validate it, so it is good for an optimistic redirect and never the only check: every protected page, route handler and Server Action still calls `auth.api.getSession()`.

On Next.js 15 or older the file is `middleware.ts` with `export async function middleware`; the codemod `npx @next/codemod@latest middleware-to-proxy .` does the rename.

## Plugins (opt-in features)

```bash
npm install @better-auth/passkey   # passkey is its own package
```

```ts
import { twoFactor, organization, magicLink } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';

export const auth = betterAuth({
  // ... base config
  plugins: [
    twoFactor(),                                    // TOTP 2FA
    magicLink({ sendMagicLink: async ({ email, url }) => sendEmail({ to: email, body: url }) }),
    passkey(),                                      // WebAuthn / Touch ID / Face ID
    organization({ allowUserToCreateOrganization: true }),
  ],
});
```

The passkey client plugin is `passkeyClient` from `@better-auth/passkey/client`. Each plugin extends the schema (re-run `npx auth@latest generate --output ./db/auth-schema.ts` after adding one) and exposes its own endpoints. Enterprise SSO (OIDC + SAML) and SCIM are `@better-auth/sso` and `@better-auth/scim`.

## Common bugs

| Symptom | Cause | Fix |
|---|---|---|
| `BETTER_AUTH_SECRET is required` at runtime | Env not set in Vercel | Add `BETTER_AUTH_SECRET` to project env on Vercel dashboard |
| OAuth callback URL mismatch | Forgot to register `https://yourapp.vercel.app/api/auth/callback/github` in the OAuth app | Add the exact callback URL in GitHub/Google OAuth settings |
| `Cookie not set` after sign-in in prod | Cookie domain mismatch | Set `BETTER_AUTH_URL` to your actual production URL (no trailing slash) |
| `Cannot find module 'better-auth/next-js'` | Old version | `npm install better-auth@latest` (^1.7) |
| `passkey` is not exported from `better-auth/plugins` | It moved to its own package | `npm install @better-auth/passkey`, import from there |
| `npx @better-auth/cli` warns "no longer supported" | Deprecated CLI | `npx auth@latest generate` |
| Session always `null` in Server Component | Forgot `await headers()` | Next 16 requires async — `headers: await headers()` |
| Drizzle adapter complains about missing tables | Didn't push schema | Run `npx drizzle-kit push` after `auth generate` |
| Cookies not set from a Server Action | Server Actions cannot set cookies by themselves | Add `nextCookies()` from `better-auth/next-js` as the last plugin |

## When NOT to use Better Auth

- Existing NextAuth/Auth.js v4 project that works fine → don't migrate for its own sake (`next-auth` v5 never left beta; new work on Auth.js now happens inside Better Auth)
- You want auth as a hosted service with a dashboard and support contract → Clerk or WorkOS

## When to choose Better Auth

- New project on Next.js + Drizzle + Neon (the user's primary stack)
- You want email/password + OAuth + 2FA without piecing together libraries
- You want a typed session and don't want vendor lock-in

## Sources (read 2026-11-14)

- [Better Auth docs](https://www.better-auth.com/docs/introduction)
- [Better Auth + Next.js integration](https://www.better-auth.com/docs/integrations/next)
- [CLI](https://better-auth.com/docs/concepts/cli) · [Drizzle adapter](https://better-auth.com/docs/adapters/drizzle) · [Passkey](https://better-auth.com/docs/plugins/passkey)
- [1.7 upgrade guide](https://better-auth.com/docs/guides/1-7-upgrade-guide)
- `npm view better-auth dist-tags` · `npm view @better-auth/cli deprecated`
