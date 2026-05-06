import http.server
import json
import os
import urllib.parse
import urllib.request


CF_ACCOUNT_ID = os.environ.get("CF_ACCOUNT_ID", "").strip()
CF_API_TOKEN = os.environ.get("CF_API_TOKEN", "").strip()
R2_BUCKET = os.environ.get("R2_BUCKET", "books").strip()
R2_PUBLIC_URL = os.environ.get("R2_PUBLIC_URL", "").strip().rstrip("/")


def list_r2_books():
    url = (
        f"https://api.cloudflare.com/client/v4/accounts/"
        f"{CF_ACCOUNT_ID}/r2/buckets/{R2_BUCKET}/objects"
    )
    req = urllib.request.Request(url)
    req.add_header("Authorization", f"Bearer {CF_API_TOKEN}")
    with urllib.request.urlopen(req, timeout=10) as resp:
        data = json.loads(resp.read())
    objects = data.get("result") or []
    if isinstance(objects, dict):
        objects = objects.get("objects") or []
    books = []
    for obj in objects:
        key = obj.get("key", "")
        if key.lower().endswith(".pdf"):
            books.append({
                "name": key,
                "url": f"{R2_PUBLIC_URL}/{urllib.parse.quote(key)}",
            })
    return sorted(books, key=lambda x: x["name"])


class BookServerHandler(http.server.BaseHTTPRequestHandler):

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/books":
            self.send_books_list()
        elif path == "/api/debug":
            self.send_debug()
        elif path == "/" or path == "/fontend.html":
            self.serve_file(os.path.join("code", "fontend.html"), "text/html; charset=utf-8")
        elif path == "/script.js":
            self.serve_file(os.path.join("code", "script.js"), "application/javascript; charset=utf-8")
        elif path == "/style.css":
            self.serve_file(os.path.join("code", "style.css"), "text/css; charset=utf-8")
        else:
            self.send_error(404)

    def send_debug(self):
        info = {
            "CF_ACCOUNT_ID": CF_ACCOUNT_ID[:6] + "..." if CF_ACCOUNT_ID else "NOT SET",
            "CF_API_TOKEN": CF_API_TOKEN[:6] + "..." if CF_API_TOKEN else "NOT SET",
            "R2_BUCKET": R2_BUCKET or "NOT SET",
            "R2_PUBLIC_URL": R2_PUBLIC_URL or "NOT SET",
        }
        try:
            books = list_r2_books()
            info["books_count"] = len(books)
            info["status"] = "ok"
        except Exception as e:
            info["status"] = "error"
            info["error"] = str(e)
        response = json.dumps(info).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def send_books_list(self):
        try:
            books = list_r2_books()
        except Exception as e:
            print(f"R2 ERROR: {e}")
            books = []
        response = json.dumps(books, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def serve_file(self, file_path, content_type):
        try:
            with open(file_path, "rb") as f:
                content = f.read()
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
        except FileNotFoundError:
            self.send_error(404)

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    port = int(os.environ.get("PORT", 8000))
    server = http.server.HTTPServer(("0.0.0.0", port), BookServerHandler)
    print(f"✅ سرور روی پورت {port} اجرا شد")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nسرور خاموش شد.")
