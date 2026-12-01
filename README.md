# google-artifact-skill

An Agent Skill for creating, updating, and collaborating on **Google-hosted interactive web artifacts** via the Google Apps Script API — complete with **Google Docs-style inline commenting**, auto-populated Google Workspace identities, and **in-place URL updates**.

## Features

- **One-link Google hosting:** Publishes self-contained HTML/CSS/JS pages (reports, dashboards, blog drafts, prototypes) directly to `https://script.google.com/a/macros/<domain>/s/<id>/exec` using only a standard OAuth token — no `gcloud`, no service accounts, no servers.
- **Google Docs-style inline comments out of the box:** Drop-in `references/comments-template/` adds:
  - Highlight any text → floating `+ Comment on selection` popover + yellow inline highlights
  - Hover any block → `+` margin trigger, or toggle **Comment Mode** to click anything on the page
  - Right-hand **Comments rail** with threaded replies, **Open / Resolved** tabs, and jump-to-highlight
  - Automatic Google Workspace email + avatar attribution via `Session.getActiveUser().getEmail()` (`--access DOMAIN`)
  - Persistent storage via `PropertiesService` + `LockService` (survives reloads and redeploys)
- **Live viewer presence:** Google Docs-style **Viewing** avatar stack and dropdown in the top bar (powered by `CacheService` 15s heartbeats) showing who is currently viewing the artifact.
- **Audience Lens switcher:** Optional `Executive | Engineer | Deep Dive` segmented toggle (`data-lens` attributes) that adapts the document depth live on the same URL.
- **Sign-off & Approvals:** GitHub PR-style `✓ Approve` / `Request edits` bar stamped with each reviewer's Google Workspace email and timestamp.
- **Revision Diff toggle:** Automatically snapshots each deploy so returning reviewers can toggle **Diff** to highlight everything changed since the previous version.
- **Voice Q&A & `@agent` redlines:** Built-in **🎙️ Ask** drawer (Web Speech API push-to-talk + spoken answers + optional `NEON_EMBED_URL` voice embed) and `@agent` redline preview cards inside comment threads.
- **Export ▾ (`Download PDF`, `Export to Google Doc`, `Copy Markdown`):** Print-clean `@media print` PDF export, Word/Google Docs `.doc` export, and 1-click Markdown copy.
- **In-place updates:** Re-running `deploy.py` updates the existing deployment in place (`PUT /projects/{scriptId}/deployments/{deploymentId}`) so your live link never changes when you iterate.
- **Read comments from the CLI:** Run `python3 scripts/deploy.py --dir <dir> --read-comments` so your AI agent can pull user feedback straight from the live artifact and apply edits automatically.

## Install

Clone directly into your agent's skills directory:

```bash
# Claude Code / Antigravity / Codex / generic agents
git clone https://github.com/spn259/google-artifact-skill ~/.agents/skills/google-artifact
```

Or install with `skills`:

```bash
npx skills add spn259/google-artifact-skill
```

## Setup (2 minutes)

1. In [Google Cloud Console](https://console.cloud.google.com/), enable the **Google Apps Script API** and create an **OAuth 2.0 Client ID** (Application type: **Desktop app**).
2. Download the JSON file to `~/.config/google-artifact/client_secret.json` (or point `GOOGLE_ARTIFACT_CLIENT_SECRET` to it).
3. Enable the Apps Script API in your Google account settings: <https://script.google.com/home/usersettings>.
4. Run the one-time OAuth consent flow:
   ```bash
   python3 ~/.agents/skills/google-artifact/scripts/oauth.py
   ```
   Open the printed `AUTH_URL` in your browser and approve access. The refreshable token is saved to `~/.config/google-artifact/token.json` (`0600`).

## Usage

```bash
# Create or update an artifact in place (default: DOMAIN access for auto-populated emails)
python3 scripts/deploy.py --dir ./my-artifact --title "Q4 Architecture Review"

# Pull inline comments left by reviewers as JSON
python3 scripts/deploy.py --dir ./my-artifact --read-comments

# List or delete deployments
python3 scripts/deploy.py --dir ./my-artifact --list
python3 scripts/deploy.py --dir ./my-artifact --delete <deploymentId>
```

See [SKILL.md](SKILL.md) for the full agent instructions and drop-in comments template usage.

## License

MIT
