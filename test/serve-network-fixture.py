"""Serve a loopback-only fixture for checking Safari request blocking."""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlsplit


SCRIPTS = {
    "/fixture-green.js": "green",
    "/fixture-blue.js": "blue",
    "/fixture-control.js": "control",
}

PAGE = """<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Safari network-rule test</title>
<h1>Safari network-rule test</h1>
<p>Reload after changing the extension's settings.</p>
<ul>
  <li>Green script <strong id="green">Did not load</strong></li>
  <li>Blue script <strong id="blue">Did not load</strong></li>
  <li>Control script <strong id="control">Did not load</strong></li>
</ul>
<script src="/fixture-green.js"></script>
<script src="/fixture-blue.js"></script>
<script src="/fixture-control.js"></script>
</html>
"""


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            mime_type = "text/html; charset=utf-8"
            body = PAGE
        elif path in SCRIPTS:
            mime_type = "text/javascript; charset=utf-8"
            marker = json.dumps(SCRIPTS[path])
            body = f'document.getElementById({marker}).textContent = "Loaded";\n'
        elif path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        else:
            self.send_error(404)
            return

        payload = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", mime_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)


def main():
    with HTTPServer(("127.0.0.1", 8765), FixtureHandler) as server:
        print("Open http://localhost:8765/ in Safari.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
