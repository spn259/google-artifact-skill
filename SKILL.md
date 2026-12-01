---
name: google-artifact
description: Create a Google-hosted artifact — a web page or small web app living at a script.google.com/macros/s/.../exec URL, built with the Apps Script API and the workspace OAuth token. Use this whenever the user says "create a google artifact", "make me a google artifact", "host this on Google", "publish this as a Google page", "give me a Google link for this dashboard/report/board", or wants a local HTML page or a Cloud Run app mirrored to Google hosting. Also use it when someone asks about Google Sites, Google Drive HTML hosting, or an Apps Script web app — this skill explains which of those actually works and deploys the one that does.
---

# Google artifacts: Apps Script web apps

A "Google artifact" is an HTML page (optionally with server-side functions) served by Google at
`https://script.google.com/macros/s/<deployment-id>/exec`. It renders full HTML, CSS and JavaScript,
supports server calls, survives without a server of your own, and is one link you can put in a chat.

Everything below is executed with the workspace OAuth token that already drives Gmail and Calendar,
so no `gcloud`, no service account, no browser automation.

## Pick the hosting form before building anything

| Want | Use |
|---|---|
| Page/app with its own JS and CSS, one shareable link | **Apps Script web app** (this skill) |
| A wiki-ish site with Google's own page editor | Google Sites — but there is **no API** to create or inject into a 2016+ Site, and Sites strips `<script>` and most CSS. Do not attempt it. |
| Static HTML on Drive (`drive.google.com/.../preview`) | Drive's HTML host strips JavaScript. Useless for interactive pages. |
| A service you already run in a container | Cloud Run, not this skill. |
| Data table people edit | Google Sheets |

If the user asks for Google Sites, redirect to an Apps Script web app and say why: Sites has no
creation API, so nothing can be automated, and it cannot host the JavaScript the page needs.

## Prerequisites

- Google Cloud OAuth installed-app (Desktop) client secret at `~/.config/google-artifact/client_secret.json` (or `GOOGLE_ARTIFACT_CLIENT_SECRET`), with the **Google Apps Script API** enabled and Apps Script API turned on at <https://script.google.com/home/usersettings>.
- Token with `script.projects`, `script.deployments`, `script.webapp.deploy`, `drive.file`,
  `userinfo.email`: `~/.config/google-artifact/token.json` (or `GOOGLE_ARTIFACT_CRED`).
  `scripts/deploy.py` refreshes it automatically from the stored `refresh_token`.
- Missing or under-scoped token? Run `python3 scripts/oauth.py` and give the user the printed
  `AUTH_URL`. The consent needs a human click (Google Workspace SSO) — open it in the browser they are
  already signed into and wait for `AUTH_OK` in that process's output. Scopes can be extended with
  `--scope https://www.googleapis.com/auth/drive` when you need to change Drive sharing.

## Build the artifact

Apps Script takes flat files, no directories, no bundler, no npm. Two files is the normal shape:

- `Code.gs` — server: `doGet(e)` must return `HtmlService.createHtmlOutputFromFile('Index')`.
  Set `.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)` if it will be embedded.
  Add functions the page can call; they appear in the browser as `google.script.run.<fn>(args)`
  and return JSON-serialisable values.
- `Index.html` — one self-contained page: inline `<style>` and `<script>`, data inlined or fetched.

Constraints that bite, and why:

- **The page runs in a sandboxed iframe with an opaque origin.** `localStorage`, `sessionStorage`
  and `document.cookie` either throw or vanish. If the ported app reads storage at module top level
  (theme, sort direction, tokens), insert a small shim before it:
  `window.store = {get:(k)=>cache[k]??null, set:(k,v)=>{cache[k]=v}}` backed by an in-memory object,
  optionally mirrored through `google.script.run` if it must survive a reload.
- **`fetch` to a third-party API usually fails**: no CORS headers, and the iframe origin is `null`.
  Proxy through `UrlFetchApp.fetch(url, {headers, method, payload})` in `Code.gs` and call
  `google.script.run` instead. This also keeps API keys server-side.
- **No `<script src>` from your own origin** — inline everything, or host the assets somewhere CORS-enabled.
- Template scriptlets (`<?= ?>`, `<?!= ?>`) are only needed for server-rendered variables; a static
  file plus `google.script.run` is easier to debug locally.

Build the page in a normal directory first and open it in a browser — the same file works locally if
you stub `google.script.run`. Only then push it. `references/example-webapp/` is a working three-file
minimum (HTML + `doGet` + one server function) to copy from when starting cold.

### Speed, scope, and visual craft

Google artifacts should be **fast to build and clean to read** — target 1–3 minutes from data to deployed URL, not a multi-round design ceremony.

- **Do not run the full `impeccable` workflow** (`impeccable context`, `concept-seed`, `PRODUCT.md`, `DESIGN.md`, `first-viewport`, or finish-reviewer subagents) unless the user explicitly asks for a full design-system workshop.
- **No unrequested complexity:** Only add sliders, scrubbers, simulators, tabs, or `google.script.run` server widgets when the user asks for them. Default to a crisp, scannable, static (or lightly interactive) report that answers the question immediately.
- **Clean design defaults (apply directly):**
  - Single-column centered layout (`max-width: 900px`, generous padding and vertical breathing room) — avoid busy sidebars unless the report is very long.
  - High-contrast light canvas (`#FFFFFF` ground, `#F8FAFC` subtle surfaces, `#E2E8F0` thin dividers, `#0F172A` primary ink, `#475569` secondary ink) with **1–2 restrained semantic accent colors** max.
  - One clean sans-serif font (e.g. `Inter` or system sans) + tabular monospace for numeric columns (`font-variant-numeric: tabular-nums`).
  - Airy, uncluttered SVG charts with clear direct labels and zero overlapping text; concise tables with 5–7 columns max.
- **Apps Script constraints:**
  - Keep CSS and JS inline in `Index.html` (no bundler or local asset files); external Google Fonts load fine over HTTPS.
  - Do not rely on `localStorage`, `sessionStorage`, or cookies (opaque iframe origin).
  - Design for the iframe viewport (responsive spacing, clean scroll boundaries).

## Default Inline Comments & PDF Export (Required on All Artifacts)

**Every Google Artifact must include Google Docs-style inline comments with auto-populated Google Workspace emails AND a `Download PDF` button** unless the user explicitly asks to omit them.

Drop-in template files live in `references/comments-template/`:
1. Copy `references/comments-template/Code.gs` and `references/comments-template/Comments.html` into your `<build-dir>`.
2. Set `ARTIFACT_TITLE` (and optionally `FAVICON_URL`, which defaults to a crisp PNG doc icon via `.setFaviconUrl(...)` — note that `<link rel="icon">` inside `Index.html` is ignored by the Apps Script iframe, so `.setFaviconUrl()` on `HtmlOutput` with a public `.png`/`.ico` HTTPS URL is required) at the top of `Code.gs`. Keep `doGet(e)` returning `HtmlService.createTemplateFromFile('Index').evaluate()` with the `?format=json` branch intact.
3. In `Index.html`, wrap your page content in `<main class="page" id="doc-page">...</main>` and add one line right before `</body>`:
   ```html
   <?!= include('Comments') ?>
   ```
   `Comments.html` automatically injects the full collaborative top bar and drawers (all **zero-consent** — no `UrlFetchApp`/`GmailApp`/`DocumentApp`/`ScriptApp` calls so the web app loads instantly without an Apps Script authorization screen):
   - **Google Account pill** + **Live Viewing** avatar stack & dropdown (`CacheService` 15s heartbeats)
   - **Audience Lens switcher** (`Executive | Engineer | Deep Dive`) — auto-appears whenever `[data-lens]` blocks exist in `Index.html`
   - **Sign-off / Approvals** (`✓ Approve` / `Request edits` + optional note, stamped with Google Workspace email)
   - **Revision Diff toggle** (`Diff (N)`) — automatically snapshots each deploy and highlights changed blocks with inline previous wording
   - **🎙️ Ask / Voice Q&A drawer** — push-to-talk Web Speech API + spoken TTS + extractive Q&A (or live Neon voice iframe when `NEON_EMBED_URL` is set in Script Properties)
   - **Export ▾** (`Download PDF` with print-clean `@media print` CSS, `Export to Google Doc` `.doc` download, `Copy Markdown`)
   - **Inline Comments** with yellow highlights, `?thread=<id>` deep-link copy, and `@agent` redline suggestion cards.
4. Deploy with `--access DOMAIN` (now the default in `scripts/deploy.py`) so `Session.getActiveUser().getEmail()` automatically stamps every comment, reply, and resolve action with the viewer's Workspace email and avatar — zero OAuth consent prompts.

To read comments users left on a deployed artifact:
```sh
python3 scripts/deploy.py --dir <build-dir> --read-comments
```
This authenticates with the local OAuth Bearer token against `<url>?format=json` and prints the persisted comment threads JSON.

## Deploy (In-Place Updates)

```sh
python3 scripts/deploy.py --dir <build-dir> --title "Human Readable Title"
```

- **Default access is `DOMAIN`** (`executeAs: USER_DEPLOYING`, `access: DOMAIN`) so Workspace emails auto-populate on comments. Pass `--access ANYONE` only if you specifically need non-DOMAIN access (note: `ANYONE` hides `Session.getActiveUser().getEmail()`).
- **Edits overwrite the existing live URL in place.** When `deployment.json` already exists in `--dir`, `deploy.py` reuses the same `scriptId`, pushes the updated files, creates a new version, and calls `PUT /projects/{scriptId}/deployments/{deploymentId}` so the **exact same live URL** serves the new version immediately (preserving all comments in `PropertiesService`). Never create a new project or new deployment URL for edits unless the user explicitly asks (`--new-deployment`).
- Old deployments (if any) can be listed/deleted via `--list` and `--delete <deploymentId>`; the listing is cached for a few seconds, so trust the delete call, not the next `--list`.

The manifest (`appsscript.json`) it manages:

```json
{ "timeZone": "Etc/UTC", "exceptionLogging": "STACKDRIVER", "runtimeVersion": "V8",
  "webapp": { "executeAs": "USER_DEPLOYING", "access": "DOMAIN" } }
```

## API gotchas that cost iterations

These are exact error strings; recognising them saves a round trip.

| Symptom | Cause / fix |
|---|---|
| `400 Project title may not be empty.` | `POST /v1/projects` needs a body `{"title": "..."}`; an empty body is not accepted. |
| `400 Project contents must include a manifest file named appsscript.` | In `PUT /v1/projects/{id}/content` the manifest file entry must be `{"name": "appsscript", "type": "JSON", ...}` — **without** the `.json` suffix, while the real filename is `appsscript.json`. |
| `400 Manifest file not found: appsscript.json` | In `POST /v1/projects/{id}/deployments` pass `"manifestFileName": "appsscript"` — again without the suffix. |
| Deployment created, page says *Access denied / You need access* | `access: ANYONE_ANONYMOUS` is accepted by the API but the org's Drive policy refuses anonymous Drive access at serving time. Validate the rendered page, not the API response. |
| Deployment created, page redirects to Google Workspace sign-in | `access: DOMAIN` with `executeAs: USER_DEPLOYING`. Expected for domain deployments; not a failure. |
| `Read-only deployments may not be deleted` | The `@HEAD` deployment cannot be removed. Leave it; only delete versioned test deployments. |
| 403/404 opening the deployment as a signed-in Google user outside the org | API-created script projects are **not shared in Drive**, so non-org accounts hit `Drive: no se pudo abrir el archivo en este momento`. See "Who can open the link". |
| `POST /projects/{id}/versions` then deployments | Version and deployment are separate calls; a deployment takes a `versionNumber`. Pushing new content does **not** change an existing deployment — create a new version and update the existing deployment in place via `PUT /projects/{id}/deployments/{deploymentId}` (which `scripts/deploy.py` now does automatically). |
| Drive API `files/{scriptId}` → 404 | Script projects are invisible to the Drive API under `drive.file`. You cannot fix sharing that way without a broader Drive scope. |

Also: keep `deployment.json`. Deployment URLs contain an unguessable ID; there is no API to list
"my web app URLs" later, and a lost URL means redeploying.

## Who can open the link

`access: ANYONE` means "any Google account that can read the script file" — and, for API-created
projects, that is effectively **only your own Workspace org**, because nobody shared the file.

- Verify with an org account before promising the link to anyone.
- An outside recipient (contractor, candidate, personal Gmail) will see a Drive error page, even
  though the deployment reports `ANYONE`.
- The only programmatic fix is to set the file's Drive permission to anyone-with-link, which needs
  `https://www.googleapis.com/auth/drive` (re-consent via `scripts/oauth.py --scope ...`), and it
  still fails if Workspace administration forbids external sharing. Say so plainly rather than
  sending a link that will not open.

## Verify before reporting done

1. `curl -sS -o /dev/null -w '%{http_code}' <url>` → `200`. That only proves the endpoint exists;
   for `ANYONE` deployments an unauthenticated fetch returns Google's sign-in page, not the page.
2. Open the URL in the user's signed-in browser. Chrome blocks `execute javascript` through
   AppleScript by default, so read what you can: the URL rewriting to
   `script.google.com/a/macros/<domain>/s/<id>/exec` proves the redirect went to the domain SSO and
   then straight through, and a Drive error page shows the tab title `Drive` — that is the sharing
   failure above, not a code bug.
   ```sh
   open -a "Google Chrome" "<url>"; sleep 12
   osascript -e 'tell application "Google Chrome" to get {title, URL} of active tab of front window'
   ```
   The title is unreliable both ways: an Apps Script wrapper page can report an **empty** title while
   the real page is rendered fine inside the sandboxed iframe. When it is empty or unexpected, take a
   screenshot and look at it:
   ```sh
   screencapture -x /tmp/shot.png   # then read /tmp/shot.png with an image-capable read
   ```
3. Exercise one real interaction (a save, a fetch, an export), not just a rendered heading — the page
   shell renders while every server call can still fail. `google.script.run` calls prove the server
   half: have the page write the result somewhere visible.

## Local-first testing

Before deploying, serve the build dir locally and drive the page with a `google.script.run` stub —
that catches layout and logic bugs without burning deployments. Delete the throwaway server when
done; deployments are cheap but each one is a permanent URL.
