# m1nd-feedback

The M1ND feedback endpoint: a Vercel serverless function that turns in-app and
website feedback into GitHub issues in
[`M1ND-Brain1Lab/m1nd`](https://github.com/M1ND-Brain1Lab/m1nd). Users need no
GitHub account, and no app carries a secret: the GitHub token lives only in
the function's environment.

- Vercel, Node 22, `api/feedback.js` served as `/api/feedback`.
- No build step, no dependencies.
- Deploys from `main`, as the Vercel project `m1nd-feedback`
  (`https://m1nd-feedback.vercel.app/api/feedback`).
- **Endpoint: `https://brain1lab.com/m1nd/support/feedback`.** The website
  ([`Brain1-Team/brain1lab.com`](https://github.com/Brain1-Team/brain1lab.com),
  `next.config.ts`) forwards that path to this project, as it forwards
  `/m1nd/admin` to the panel. The app and the support page at
  `brain1lab.com/m1nd/support` call it there, never the `vercel.app` address.

**The address never changes once a build ships.** Installed builds call it
forever, so keep the website's forwarding, this Vercel project and its
domain. If either has to move, the app's endpoint constant
(`app/src/config/feedback.ts` in `m1nd`), the support page and the
forwarding change in the same release.

**Privacy:** feedback becomes a GitHub issue. The app tells the user not to
include personal or health information, and the request carries no device id
or license data.

## Contract

Request: `POST`, `Content-Type: application/json`.

```json
{ "type": "bug", "title": "Audio stops on lock screen", "body": "What happened…", "version": "0.1.0 (1) on Android" }
```

| Key | Rule |
|---|---|
| `type` | `"feature"` is labelled `enhancement`; anything else is labelled `bug` |
| `title` | Required. Trimmed and cut to 200 characters |
| `body` | Required. Trimmed and cut to 10,000 characters |
| `version` | Written into the issue footer as `_M1ND v<version>_`, cut to 100 characters; `?` when absent |

- Any other key is ignored, and so is a key whose value is not a string.
- An `@name` in the title or body gets a zero-width space after the `@`, so a
  report cannot notify anyone. An `@` inside a word (an email address) is
  left alone.
- **CORS:** only origins in `ALLOWED_ORIGINS` (the website and the panel) get
  CORS headers and a `204` to their `OPTIONS` preflight. Apps send no origin.
- **Rate limit:** more than `RATE_LIMIT_PER_ADDRESS` reports (default 5)
  from one address in 10 minutes gets a `429`; `0` turns it off. This counts
  per warm instance. Behind brain1lab.com's forwarding every request arrives
  from the website's address, so there it is off and the real limit is a
  Firewall rule on the **website's** Vercel project (below).

| Status | Body | When |
|---|---|---|
| 200 | `{ "ok": true, "url": "<issue html_url>" }` | Issue filed |
| 400 | `{ "error": "Title and body are required" }` | Title or body blank, missing or not a string |
| 405 | `{ "error": "Method not allowed" }` | Not a POST |
| 429 | `{ "error": "Too many reports. Please try again later." }` | Rate limit hit |
| 502 | `{ "error": "Failed to create issue" }` | GitHub refused or could not be reached |

Apps treat any non-2xx as "could not send".

## Configuration (Vercel, Production)

| Variable | Value |
|---|---|
| `GITHUB_TOKEN` | Fine-grained token, owner `M1ND-Brain1Lab`, access to `m1nd` only, **Issues: Read and write** |
| `FEEDBACK_REPO` | `M1ND-Brain1Lab/m1nd` |
| `ALLOWED_ORIGINS` | `https://brain1lab.com` (the website and the panel; the forwarded path is same-origin, so this matters only for direct calls) |
| `RATE_LIMIT_PER_ADDRESS` | `0`: the website's Firewall limits each address |

- The target repo needs the `bug` and `enhancement` labels.
- Environment variable changes take effect on the next deployment.

## Deploying (done by a person, not by CI)

1. Create the GitHub token: GitHub › Settings › Developer settings ›
   Fine-grained tokens › Generate new token. Resource owner `M1ND-Brain1Lab`
   (an organization owner may have to approve it), repository access "Only
   select repositories" › `m1nd`, permission **Issues: Read and write**, an
   expiry of up to a year with a reminder to renew. Issues are filed in the
   token owner's name.
2. In Vercel (the team that holds `m1nd-panel`), Add New › Project › import
   `M1ND-Brain1Lab/m1nd-feedback`. Framework preset "Other", no build
   command. Settings › Git › Production branch: `main`. The project must be
   named `m1nd-feedback`, so its address is `m1nd-feedback.vercel.app`; if
   Vercel gives another, change the website's forwarding to match.
3. Settings › Environment Variables (Production): `GITHUB_TOKEN` (mark it
   Sensitive), `FEEDBACK_REPO`, `ALLOWED_ORIGINS`, `RATE_LIMIT_PER_ADDRESS`,
   as in the table above. Redeploy: variables take effect on the next
   deployment.
4. In the **website's** Vercel project, Firewall › Configure › New rule:
   if Request Path equals `/m1nd/support/feedback`, then Rate Limit, fixed
   window 600 seconds, 10 requests, keyed by IP, action Deny (429). Publish.
5. Optional backstop in **this** project, as the `vercel.app` address can be
   called directly: Firewall rule on `/api/feedback`, rate limit keyed by
   IP, e.g. 60 requests per 600 seconds, action Deny (429).
6. Check (below), then close the test issue.

## Checking it

There are no dependencies. To check a change locally, call the handler with
a fake `req` and `res` and replace `globalThis.fetch` with a stub that stands
in for GitHub; never point a local check at the real repository. After a
deployment, file one report and close the issue it opens:

```bash
curl -i -X POST https://brain1lab.com/m1nd/support/feedback -H "Content-Type: application/json" -d '{"type":"bug","title":"Setup check","body":"Close me","version":"setup check"}'
```

`200` with the issue's `url` means the whole path works: the website's
forwarding, this function, the token and the labels.
