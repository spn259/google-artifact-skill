#!/usr/bin/env python3
"""Create / push / version / deploy an Apps Script web app from a flat build directory.

    python3 deploy.py --dir board --title "Hiring Board" --access ANYONE
    python3 deploy.py --dir board --list
    python3 deploy.py --dir board --delete <deploymentId>

Files in --dir: every *.gs/*.js becomes SERVER_JS, every *.html becomes HTML, appsscript.json
becomes the manifest (uploaded as "appsscript" — no suffix, that is an API requirement).
State lives in --dir/deployment.json so redeploys hit the same project.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://script.googleapis.com/v1"
CRED = Path(os.environ.get("GOOGLE_ARTIFACT_CRED", "~/.config/google-artifact/token.json")).expanduser()
NEEDED = {"script.projects", "script.deployments", "script.webapp.deploy"}
ACCESS_FALLBACK = ["DOMAIN", "ANYONE", "ANYONE_ANONYMOUS"]

DEFAULT_MANIFEST = {
    "timeZone": "Etc/UTC",
    "exceptionLogging": "STACKDRIVER",
    "runtimeVersion": "V8",
    "webapp": {"executeAs": "USER_DEPLOYING", "access": "DOMAIN"},
}


def fail(msg, detail=None):
    sys.stderr.write(msg + ("\n" + detail.strip()[:1500] + "\n" if detail else "\n"))
    raise SystemExit(1)


def token():
    if not CRED.exists():
        fail(f"no token at {CRED} — run scripts/oauth.py first")
    cred = json.loads(CRED.read_text())
    scopes = set((cred.get("scope") or "").split())
    missing = {s for s in NEEDED if f"https://www.googleapis.com/auth/{s}" not in scopes}
    if missing and not cred.get("scope"):
        sys.stderr.write("warning: token has no scope field; assuming scopes are fine\n")
    elif missing:
        fail(f"token lacks {sorted(missing)} — run scripts/oauth.py to re-consent")
    if not cred.get("access_token") or (
        cred.get("expiry") and time.time() > float(cred["expiry"]) - 60
    ):
        data = urllib.parse.urlencode({
            "client_id": cred["client_id"], "client_secret": cred["client_secret"],
            "refresh_token": cred["refresh_token"], "grant_type": "refresh_token",
        }).encode()
        req = urllib.request.Request(
            "https://oauth2.googleapis.com/token", data=data,
            headers={"content-type": "application/x-www-form-urlencoded"})
        try:
            fresh = json.load(urllib.request.urlopen(req))
        except urllib.error.HTTPError as e:
            fail("token refresh failed", e.read().decode())
        cred["access_token"] = fresh["access_token"]
        cred["expiry"] = time.time() + fresh.get("expires_in", 3600)
        CRED.write_text(json.dumps(cred, indent=1))
        os.chmod(CRED, 0o600)
    return cred["access_token"]


def call(path, method="GET", body=None):
    """Returns parsed JSON, or raises SystemExit carrying the API error text."""
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "authorization": "Bearer " + token(), "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req) as resp:
            raw = resp.read().decode()
    except urllib.error.HTTPError as e:
        return {"__error__": e.code, "detail": e.read().decode()}
    return json.loads(raw) if raw.strip() else {}


def must(result, what):
    if "__error__" in result:
        fail(f"{what} failed (HTTP {result['__error__']})", result["detail"])
    return result


def collect(build: Path, access: str):
    if not (build / "Code.gs").exists() and not any(build.glob("*.js")):
        fail(f"{build} has no Code.gs / *.js server file")
    if not any(build.glob("*.html")):
        fail(f"{build} has no .html file")
    manifest = build / "appsscript.json"
    text = manifest.read_text() if manifest.exists() else json.dumps(DEFAULT_MANIFEST, indent=1)
    manifest_obj = json.loads(text)
    manifest_obj.setdefault("webapp", {})["access"] = access
    files = [{"name": "appsscript", "type": "JSON",
              "source": json.dumps(manifest_obj, indent=1)}]
    for path in sorted(build.iterdir()):
        if path.name == "appsscript.json" or path.name.endswith((".json", ".py", ".md")):
            continue
        if path.suffix in (".gs", ".js"):
            files.append({"name": path.name, "type": "SERVER_JS", "source": path.read_text()})
        elif path.suffix == ".html":
            files.append({"name": path.name, "type": "HTML", "source": path.read_text()})
    names = [f["name"] for f in files]
    if not any(n.endswith(".html") for n in names):
        fail("no HTML file collected")
    return files


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=".", help="flat build directory")
    ap.add_argument("--title", help="project title on first create")
    ap.add_argument("--access", default="DOMAIN",
                    choices=["DOMAIN", "ANYONE", "ANYONE_ANONYMOUS", "MYSELF"])
    ap.add_argument("--description", default="", help="version / deployment description")
    ap.add_argument("--script-id", help="deploy into an existing project")
    ap.add_argument("--out", default="deployment.json", help="state file, relative to --dir")
    ap.add_argument("--list", action="store_true", help="list deployments and exit")
    ap.add_argument("--delete", metavar="DEPLOYMENT_ID", help="delete one deployment and exit")
    ap.add_argument("--new-deployment", action="store_true",
                    help="create a brand-new deployment URL instead of updating the existing one in place")
    ap.add_argument("--read-comments", action="store_true",
                    help="fetch inline comments JSON from the deployed artifact (?format=json) and exit")
    ap.add_argument("--set-gemini-key", action="store_true",
                    help="push $GEMINI_API_KEY into Script Properties via authenticated POST (never written to source)")
    ap.add_argument("--set-openai-key", action="store_true",
                    help="push $OPENAI_API_KEY / $OPENAI_TOKEN (or --env-file) into Script Properties for GPT Live Voice")
    ap.add_argument("--env-file", default="", help="optional .env file to read OPENAI_API_KEY / OPENAI_TOKEN / GEMINI_API_KEY from")
    args = ap.parse_args()

    build = Path(args.dir).expanduser().resolve()
    state_path = build / args.out
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    script_id = args.script_id or state.get("scriptId")

    if args.set_gemini_key or args.set_openai_key:
        url = state.get("url")
        if not url:
            fail("no url in state — deploy once first")
        env_vals = dict(os.environ)
        if args.env_file:
            for line in Path(args.env_file).expanduser().read_text().splitlines():
                s = line.strip()
                if s.startswith("export "):
                    s = s[7:].strip()
                if s and not s.startswith("#") and "=" in s:
                    k, v = s.split("=", 1)
                    env_vals[k.strip()] = v.strip().strip('"').strip("'")
        body = {"action": "set_config"}
        if args.set_gemini_key:
            gkey = env_vals.get("GEMINI_API_KEY", "").strip()
            if not gkey:
                fail("GEMINI_API_KEY not found")
            body["geminiApiKey"] = gkey
        if args.set_openai_key:
            okey = (env_vals.get("OPENAI_API_KEY") or env_vals.get("OPENAI_TOKEN") or "").strip()
            if not okey:
                fail("OPENAI_API_KEY / OPENAI_TOKEN not found")
            body["openaiApiKey"] = okey
        req = urllib.request.Request(
            url, data=json.dumps(body).encode(), method="POST",
            headers={"authorization": "Bearer " + token(), "content-type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req) as resp:
                print(resp.read().decode("utf-8", errors="ignore"))
        except urllib.error.HTTPError as e:
            fail(f"set_config failed (HTTP {e.code})", e.read().decode("utf-8", errors="ignore"))
        return

    if args.read_comments:
        url = state.get("url")
        if not url:
            fail("no url in state — deploy once first")
        sep = "&" if "?" in url else "?"
        req = urllib.request.Request(
            f"{url}{sep}format=json",
            headers={"authorization": "Bearer " + token()},
        )
        try:
            with urllib.request.urlopen(req) as resp:
                raw = resp.read().decode("utf-8", errors="ignore")
        except urllib.error.HTTPError as e:
            fail(f"read comments failed (HTTP {e.code})", e.read().decode("utf-8", errors="ignore"))
        try:
            print(json.dumps(json.loads(raw), indent=2))
        except Exception:
            print(raw)
        return

    if args.list or args.delete:
        if not script_id:
            fail("no scriptId in state — deploy once first")
        deps = must(call(f"/projects/{script_id}/deployments"), "list deployments")["deployments"]
        if args.delete:
            res = call(f"/projects/{script_id}/deployments/{args.delete}", "DELETE")
            if "__error__" in res:
                fail(f"delete failed (HTTP {res['__error__']})", res["detail"])
            print("deleted", args.delete)
            deps = [d for d in deps if d["deploymentId"] != args.delete]
        for d in deps:
            web = d["entryPoints"][0]["webApp"]
            print(f'{d["deploymentId"][:24]}  v{d.get("deploymentConfig", {}).get("versionNumber")}'
                  f'  {web["entryPointConfig"]["access"]:<18} {web["url"]}')
        return

    if not script_id:
        title = args.title or build.name
        project = must(call("/projects", "POST", {"title": title}), "create project")
        script_id = project["scriptId"]
        print("created project", script_id, "|", title)
    else:
        print("reusing project", script_id)

    existing_dep_id = None if args.new_deployment else state.get("deploymentId")
    chain = [args.access] + [a for a in ACCESS_FALLBACK if a != args.access]
    deployment, used = None, None
    for access in chain:
        must(call(f"/projects/{script_id}/content", "PUT", {"files": collect(build, access)}),
             f"push content (access {access})")
        version = must(call(f"/projects/{script_id}/versions", "POST",
                            {"description": args.description or f"web app access {access}"}),
                      "create version")["versionNumber"]
        # Update existing deployment in place so the live URL never changes on edits.
        if existing_dep_id:
            attempt = call(f"/projects/{script_id}/deployments/{existing_dep_id}", "PUT", {
                "deploymentConfig": {
                    "scriptId": script_id,
                    "versionNumber": version,
                    "manifestFileName": "appsscript",
                    "description": args.description or "web app",
                }
            })
            if "__error__" not in attempt:
                print("updated deployment in place", existing_dep_id)
                deployment, used = attempt, access
                break
            sys.stderr.write(f"in-place update of {existing_dep_id} failed, creating new deployment: "
                             f"{attempt['detail'][:200].strip()}\n")
        # "appsscript" without the .json suffix is what the API expects here.
        attempt = call(f"/projects/{script_id}/deployments", "POST", {
            "versionNumber": version, "manifestFileName": "appsscript",
            "description": args.description or "web app"})
        if "__error__" not in attempt:
            deployment, used = attempt, access
            break
        sys.stderr.write(f"access {access} rejected: "
                         f"{attempt['detail'][:200].strip()}\n")
    if not deployment:
        fail("no access mode accepted")

    web = deployment["entryPoints"][0]["webApp"]
    out = {"scriptId": script_id, "version": version, "access": used,
           "deploymentId": deployment["deploymentId"], "url": web["url"],
           "editor": f"https://script.google.com/d/{script_id}/edit"}
    state_path.write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))
    print("\ncheck: curl -sS -o /dev/null -w '%{http_code}\\n' '" + out["url"] + "'")


if __name__ == "__main__":
    main()
