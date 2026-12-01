#!/usr/bin/env python3
"""Loopback OAuth consent for Apps Script deployments.

    python3 oauth.py                      # script.projects / deployments / webapp.deploy / drive.file
    python3 oauth.py --scope https://www.googleapis.com/auth/drive

Prints AUTH_URL, then serves http://localhost:8787 until the user approves. Consent needs a human
click (Workspace SSO); open the URL in a browser that is already signed in, then wait for AUTH_OK.
The resulting token is written to ~/.config/google-artifact/token.json (override with
GOOGLE_ARTIFACT_CRED). Put your Google Cloud OAuth Desktop-app client secret at
~/.config/google-artifact/client_secret.json (override with GOOGLE_ARTIFACT_CLIENT_SECRET).
"""
import argparse
import json
import os
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HOME = Path.home()
CLIENT = Path(os.environ.get(
    "GOOGLE_ARTIFACT_CLIENT_SECRET",
    str(HOME / ".config/google-artifact/client_secret.json"),
)).expanduser()
OUT = Path(os.environ.get(
    "GOOGLE_ARTIFACT_CRED",
    str(HOME / ".config/google-artifact/token.json"),
)).expanduser()
BASE_SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/script.projects",
    "https://www.googleapis.com/auth/script.deployments",
    "https://www.googleapis.com/auth/script.webapp.deploy",
    "https://www.googleapis.com/auth/drive.file",
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scope", action="append", default=[], help="extra scope, repeatable")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--login-hint", default="", help="optional Google account email to prefill")
    args = ap.parse_args()

    client_raw = json.loads(CLIENT.read_text())
    client = client_raw.get("installed") or client_raw.get("web")
    redirect = f"http://localhost:{args.port}"
    scopes = BASE_SCOPES + args.scope
    params = {
        "client_id": client["client_id"],
        "redirect_uri": redirect,
        "response_type": "code",
        "scope": " ".join(scopes),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
    }
    if args.login_hint:
        params["login_hint"] = args.login_hint
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode(params)

    def exchange(code):
        data = urllib.parse.urlencode({
            "code": code, "client_id": client["client_id"],
            "client_secret": client["client_secret"],
            "redirect_uri": redirect, "grant_type": "authorization_code",
        }).encode()
        req = urllib.request.Request(
            "https://oauth2.googleapis.com/token", data=data,
            headers={"content-type": "application/x-www-form-urlencoded"})
        tok = json.load(urllib.request.urlopen(req))
        tok["client_id"] = client["client_id"]
        tok["client_secret"] = client["client_secret"]
        if "expires_in" in tok:
            tok["expiry"] = time.time() + float(tok["expires_in"])
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(tok, indent=1))
        os.chmod(OUT, 0o600)
        return tok

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if "code" not in query:
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"waiting for consent")
                return
            try:
                tok = exchange(query["code"][0])
                msg = b"Authorized. You can close this tab."
                print("AUTH_OK scopes=" + " ".join(tok.get("scope", "").split()), flush=True)
            except Exception as error:  # noqa: BLE001 - surfaced to the operator
                msg = f"Token exchange failed: {error}".encode()
                print("AUTH_FAIL " + str(error), flush=True)
            self.send_response(200)
            self.send_header("content-type", "text/plain")
            self.end_headers()
            self.wfile.write(msg)

    print("AUTH_URL " + url, flush=True)
    HTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
