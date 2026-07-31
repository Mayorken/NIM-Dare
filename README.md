# NIM Dare

> Dare your friends. Reward the winner. Keep the chain going.

[![Live app](https://img.shields.io/badge/Live-NIM_Dare-ff5c35)](https://nim-dare.kennethumoekpe.chatgpt.site/)
[![License: MIT](https://img.shields.io/badge/License-MIT-f8dc43.svg)](LICENSE)

NIM Dare is a social challenge Mini App built for Nimiq Pay. A creator posts a
dare and pledges a NIM reward, friends join and submit proof, and the creator
chooses a winner and approves the payment directly in Nimiq Pay.

NIM Dare never holds user funds or private keys.

## Try it

- **Live Mini App:** https://nim-dare.kennethumoekpe.chatgpt.site/
- Open the link inside Nimiq Pay for wallet connection, joining, creating, and
  payouts.
- The public web version can be used to browse and share live dares.

## How it works

1. **Create** — connect Nimiq Pay, describe a dare, choose a NIM reward, and set
   the challenge live.
2. **Share** — send the unique dare link through X, WhatsApp, or the phone share
   sheet. Referral joins are counted.
3. **Prove** — participants join with their Nimiq account and submit a caption,
   photo, or short video.
4. **Review** — the creator reviews approved submissions and selects a winner.
5. **Pay** — Nimiq Pay displays the recipient and exact reward before the
   creator approves the non-custodial transfer.

## Highlights

- Native Nimiq Pay wallet connection through `@nimiq/mini-app-sdk`
- Signed-message ownership sessions for creator-only actions
- Direct, non-custodial NIM payouts with transaction references
- Creator submission review and manual winner selection
- Deep links, referral tracking, X/WhatsApp sharing, and native sharing
- Mobile-first interface with bottom navigation and touch-sized actions
- Persistent challenges in Cloudflare D1
- Moderated proof uploads in Cloudflare R2
- Text safety screening, reporting, rate limits, and a moderation queue
- Public rules and transparent payment/dispute documentation

## Tech stack

- React 19 and TypeScript
- Next-compatible routing through vinext
- Nimiq Mini App SDK
- Cloudflare Workers, D1, and R2
- Drizzle ORM

## Run locally

Requires Node.js `>=22.13.0`.

```bash
git clone https://github.com/Mayorken/NIM-Dare.git
cd NIM-Dare
npm install
npm run dev
```

Useful checks:

```bash
npm run lint
npm test
```

## Runtime configuration

The hosted app declares its D1 database and R2 media bucket in
`.openai/hosting.json`.

| Variable | Purpose |
| --- | --- |
| `MODERATION_ADMIN_TOKEN` | Protects moderation review endpoints |
| `MODERATION_SALT` | Keeps privacy-preserving reporter hashes stable |

Without the R2 binding, media uploads are unavailable but text-only proof still
works. Without the moderation token, queued media cannot be approved.

## Trust and safety

- Rewards are pledges until the creator approves a wallet payment; NIM Dare
  does not escrow funds.
- Only the authenticated creator can cancel a dare, review its entries, or
  record its payout.
- Uploaded media remains private until moderation approves it.
- Repeated reports from one person cannot trigger automatic hiding.
- Read the in-app [Community Rules](https://nim-dare.kennethumoekpe.chatgpt.site/rules)
  and [Payments & Disputes](https://nim-dare.kennethumoekpe.chatgpt.site/payments)
  pages before participating.

## Tests

The test suite covers rendered product content, Nimiq address and signature
handling, transaction-data limits, and content-safety rules.

## Creator

Created and maintained by
[Kenneth Umoekpe (@Mayorken)](https://github.com/Mayorken). See
[CONTRIBUTORS.md](CONTRIBUTORS.md) for attribution.

## License

Released under the [MIT License](LICENSE).
