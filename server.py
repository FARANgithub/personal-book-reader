import hashlib
import http.server
import json
import os
import secrets
import urllib.parse
import urllib.request

# SHA-256 of the site password
SITE_PASSWORD_HASH = "54a30db05bade1c065d40c11478730f7d9d81c1df14eefe34f927aa54bf7c728"
VALID_TOKENS: set = set()

LOGIN_PAGE = b"""<!DOCTYPE html>
<html dir="rtl" lang="fa"><head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>\u06a9\u062a\u0627\u0628\u062e\u0648\u0646\u0647</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#1a1a2e;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif}
    .box{background:#16213e;padding:2.5rem 2rem;border-radius:12px;width:320px;text-align:center}
    h2{color:#e0e0e0;margin-bottom:1.5rem;font-size:1.5rem}
    input{width:100%;padding:.75rem 1rem;border-radius:8px;border:1px solid #444;background:#0f3460;color:#fff;font-size:1rem;text-align:center}
    button{margin-top:1rem;width:100%;padding:.75rem;border-radius:8px;border:none;background:#e94560;color:#fff;font-size:1rem;cursor:pointer}
    button:hover{background:#c73652}
    #err{color:#ff6b6b;margin-top:.75rem;min-height:1.2em;font-size:.9rem}
  </style>
</head><body>
  <div class="box">
    <h2>&#128218; \u06a9\u062a\u0627\u0628\u062e\u0648\u0646\u0647</h2>
    <input type="password" id="pw" placeholder="\u0631\u0645\u0632 \u0639\u0628\u0648\u0631" autofocus>
    <button id="btn">\u0648\u0631\u0648\u062f</button>
    <p id="err"></p>
  </div>
  <script>
    async function login(){
      const pw=document.getElementById('pw').value;
      const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw})});
      if(r.ok){window.location.href='/';}
      else{
        const e=document.getElementById('err');
        e.textContent='\u0631\u0645\u0632 \u0627\u0634\u062a\u0628\u0627\u0647\u0647 \u062f\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062a\u062d\u0627\u0646 \u06a9\u0646';
        document.getElementById('pw').value='';
        document.getElementById('pw').focus();
        setTimeout(()=>e.textContent='',2500);
      }
    }
    document.getElementById('btn').addEventListener('click',login);
    document.getElementById('pw').addEventListener('keydown',e=>{if(e.key==='Enter')login();});
  </script>
</body></html>"""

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

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/login":
            self.handle_login()
        else:
            self.send_error(404)

    def handle_login(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        try:
            data = json.loads(body)
            password = data.get("password", "")
        except Exception:
            self.send_error(400)
            return
        h = hashlib.sha256(password.encode("utf-8")).hexdigest()
        if h == SITE_PASSWORD_HASH:
            token = secrets.token_hex(32)
            VALID_TOKENS.add(token)
            resp = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Set-Cookie", f"session={token}; HttpOnly; SameSite=Strict; Path=/")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        else:
            resp = b'{"error":"wrong password"}'
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)

    def get_session(self):
        cookie = self.headers.get("Cookie", "")
        for part in cookie.split(";"):
            part = part.strip()
            if part.startswith("session="):
                return part[8:]
        return ""

    def is_authenticated(self):
        token = self.get_session()
        return bool(token) and token in VALID_TOKENS

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        # صفحه login - عمومی
        if path == "/login":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(LOGIN_PAGE)))
            self.end_headers()
            self.wfile.write(LOGIN_PAGE)
            return

        # فایل‌های استاتیک - عمومی (برای صفحه login هم لازم نیستن ولی ضرری ندارن)
        if path == "/style.css":
            self.serve_file(os.path.join("code", "style.css"), "text/css; charset=utf-8")
            return
        if path == "/script.js":
            self.serve_file(os.path.join("code", "script.js"), "application/javascript; charset=utf-8")
            return

        # همه مسیرهای دیگه نیاز به احراز هویت دارن
        if not self.is_authenticated():
            self.send_response(302)
            self.send_header("Location", "/login")
            self.end_headers()
            return

        if path == "/" or path == "/fontend.html":
            self.serve_file(os.path.join("code", "fontend.html"), "text/html; charset=utf-8")
        elif path == "/api/books":
            self.send_books_list()
        elif path == "/api/debug":
            self.send_debug()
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
        # auth already verified in do_GET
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
