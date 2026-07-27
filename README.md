# NIM Dare

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

NIM Dare is a production-ready social challenge Mini App for Nimiq Pay.
Creators publish a dare and pledge a NIM reward, participants join and submit
proof, and the creator manually approves the winner's non-custodial payout.

## Prerequisites

- Node.js `>=22.13.0`

## Project owner

[Kenneth Umoekpe (@Mayorken)](https://github.com/Mayorken) created and maintains NIM Dare. See [CONTRIBUTORS.md](./CONTRIBUTORS.md) for project attribution.

## Quick Start

```bash
npm install
npm run dev
npm run build
```

The app runs on vinext with Cloudflare D1 for application data and R2 for
moderated proof uploads.

## Included Shape

- edit site code under `app/`
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/schema.ts` starts intentionally empty
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

OpenAI workspace sites can read the current user's email from
`oai-authenticated-user-email`.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs
optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send
  anonymous visitors through Sign in with ChatGPT.
- Use `chatGPTSignInPath(returnTo)` and `chatGPTSignOutPath(returnTo)` for
  browser links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in
  or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because
  they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the
OAuth cookies, and identity header injection. Do not implement app routes for
those reserved paths. Routes that do not import and call the helper remain
anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the
Sites hosting platform's access policy controls for workspace-wide restrictions,
or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write
actions tied to the current ChatGPT user. Leave public content anonymous.

## Moderation

User-submitted text and media are screened before publication and can be
reported by anyone. See `app/rules` and `app/payments` for the user-facing
policies.

### Required configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `MODERATION_ADMIN_TOKEN` | **Yes, to review anything** | Bearer token for `/api/admin/moderation`. While unset the review queue returns 503 and *nothing can be approved or restored* — auto-hidden content simply stays hidden. |
| `MODERATION_SALT` | Recommended | Salt for hashing IPs and addresses. If unset, a random salt is generated once and stored in `app_settings`; set it explicitly to keep hashes stable across databases. |

Media uploads need the R2 binding declared in `.openai/hosting.json`
(`"r2": "MEDIA"`). Without it, uploads return 503 and text-only entries still work.

### How it behaves

- **Screening** — `lib/content-rules.ts` blocks dangerous, sexual, abusive and
  link-bearing text outright, and queues spam-like text as `flagged` (still
  visible) rather than refusing it.
- **Reporting** — `POST /api/reports`, no wallet required. One report per
  person per item, enforced by a unique index.
- **Auto-hide** — `AUTO_HIDE_THRESHOLD` (3) *distinct* reporters hides an item
  pending review. One person reporting repeatedly cannot hide anything.
- **Media** — held as `pending` and never served publicly until approved.
  Uploads are sniffed by magic bytes; SVG is refused.
- **Review** — `GET /api/admin/moderation` lists the queue;
  `POST` applies `approve`, `restore` or `remove`. Every decision is written to
  `moderation_actions`.

### Wallet ownership

Creating a dare, cancelling one, and recording a payout all require a session
proved by signing a single-use nonce (`/api/auth/nonce` then
`/api/auth/session`). Ownership is never read from the request body, and
creator addresses are no longer exposed to other viewers.

> **Not yet verified against a live wallet.** Signature checking accepts both
> the documented Nimiq signed-message framing and a bare-message signature.
> Confirm which one Nimiq Pay actually produces before launch — see
> `lib/signature.ts`.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build NIM Dare and run the product, wallet-signature, and content-safety tests
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)

## License

NIM Dare is open source under the [MIT License](./LICENSE).
