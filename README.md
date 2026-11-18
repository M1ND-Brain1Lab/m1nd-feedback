# m1nd-feedback

The M1ND feedback endpoint: a Vercel serverless function that turns in-app and
website feedback into GitHub issues in
[`M1ND-Brain1Lab/m1nd`](https://github.com/M1ND-Brain1Lab/m1nd). Users need no
GitHub account, and no app carries a secret: the GitHub token lives only in
the function's environment.

- Vercel, Node 22, `api/feedback.js` served as `/api/feedback`.
- No build step, no dependencies.
- Deploys from `main`. Endpoint: `{{FEEDBACK_ENDPOINT_URL, once deployed}}`.

**The address never changes once a build ships.** Installed builds call it
forever, so keep the Vercel project and its domain. If the domain ever has to
move, the app's endpoint constant changes in the same release.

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
- **Rate limit:** more than 5 reports from one address in 10 minutes gets a
  `429`. This counts per warm instance; the real limit is a Vercel Firewall
  rule (below).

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
| `ALLOWED_ORIGINS` | Comma-separated website and panel origins, e.g. `{{WEBSITE}}` |

- The target repo needs the `bug` and `enhancement` labels.
- Environment variable changes take effect on the next deployment.

## Deploying (done by a person, not by CI)

1. In Vercel, create a project from `M1ND-Brain1Lab/m1nd-feedback`, production
   branch `main`, framework preset "Other", no build command.
2. Create the fine-grained GitHub token above and set `GITHUB_TOKEN`,
   `FEEDBACK_REPO` and `ALLOWED_ORIGINS` in Vercel (Production).
3. Add a Vercel Firewall rule on `/api/feedback`: e.g. 10 requests per
   10 minutes per IP, action Deny (429).
4. Redeploy, then note the endpoint URL here and in the app.
