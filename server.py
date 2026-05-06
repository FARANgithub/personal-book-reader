import hashlib
import http.server
import json
import os
import secrets
import urllib.parse
import urllib.request

# SHA-256 of the site password
SITE_PASSWORD_HASH = "54a30db05bade1c065d40c11478730f7d9d81c1df14eefe34f927aa54bf7c728"
VALID_SESSIONS: dict = {}  # token -> username or None

USERS = [
    {"name": "فاطمه",  "avatar": "avatar-maman.jpg"},
    {"name": "فرانک", "avatar": "avatar-faranak.jpg"},
    {"name": "فرناز", "avatar": "avatar-farnaz.jpg"},
    {"name": "مریم",  "avatar": "avatar-maryam.jpg"},
]

LOGIN_PAGE = """<!DOCTYPE html>
<html dir="rtl" lang="fa"><head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>کتابخونه</title>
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
    <h2>📚 کتابخونه</h2>
    <input type="password" id="pw" placeholder="رمز عبور" autofocus>
    <button id="btn">ورود</button>
    <p id="err"></p>
  </div>
  <script>
    async function login(){
      const pw=document.getElementById('pw').value;
      const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw})});
      if(r.ok){window.location.href='/';}
      else{
        const e=document.getElementById('err');
        e.textContent='رمز اشتباهه دوباره امتحان کن';
        document.getElementById('pw').value='';
        document.getElementById('pw').focus();
        setTimeout(()=>e.textContent='',2500);
      }
    }
    document.getElementById('btn').addEventListener('click',login);
    document.getElementById('pw').addEventListener('keydown',e=>{if(e.key==='Enter')login();});
  </script>
</body></html>""".encode("utf-8")

SELECT_USER_PAGE = """<!DOCTYPE html>
<html dir="rtl" lang="fa"><head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>انتخاب پروفایل</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#141414;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100dvh;font-family:sans-serif;color:#fff}
    h1{font-size:1.8rem;margin-bottom:2.5rem;color:#e0e0e0;font-weight:400}
    .profiles{display:flex;gap:2rem;flex-wrap:wrap;justify-content:center;padding:1rem}
    .profile{display:flex;flex-direction:column;align-items:center;gap:.9rem;cursor:pointer;padding:1.2rem 1.5rem;border-radius:10px;border:2px solid transparent;transition:all .2s}
    .profile:hover{border-color:#aaa;background:#222}
    .avatar{width:96px;height:96px;border-radius:50%;object-fit:cover;border:3px solid #333;transition:border-color .2s}
    .profile:hover .avatar{border-color:#aaa}
    .pname{font-size:1rem;color:#ccc;letter-spacing:.5px}
  </style>
</head><body>
  <h1>کی هستی؟</h1>
  <div class="profiles" id="prof"></div>
  <script>
    const R2='{R2_PUBLIC_URL}';
    fetch('/api/users').then(r=>r.json()).then(users=>{
      const p=document.getElementById('prof');
      users.forEach(u=>{
        const d=document.createElement('div');
        d.className='profile';
        d.innerHTML=`<img class="avatar" src="${R2}/${u.avatar}" alt="${u.name}"><div class="pname">${u.name}</div>`;
        d.onclick=()=>fetch('/api/select-user',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user:u.name})})
          .then(r=>{if(r.ok)window.location.href='/'});
        p.appendChild(d);
      });
    });
  </script>
</body></html>""".encode("utf-8")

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


def load_userdata():
    url = (
        f"https://api.cloudflare.com/client/v4/accounts/"
        f"{CF_ACCOUNT_ID}/r2/buckets/{R2_BUCKET}/objects/userdata.json"
    )
    req = urllib.request.Request(url)
    req.add_header("Authorization", f"Bearer {CF_API_TOKEN}")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read())
    except Exception:
        return {u["name"]: {"bookmarks": {}, "status": {}} for u in USERS}


def save_userdata(data):
    url = (
        f"https://api.cloudflare.com/client/v4/accounts/"
        f"{CF_ACCOUNT_ID}/r2/buckets/{R2_BUCKET}/objects/userdata.json"
    )
    body = json.dumps(data, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="PUT")
    req.add_header("Authorization", f"Bearer {CF_API_TOKEN}")
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=10) as resp:
        resp.read()


class BookServerHandler(http.server.BaseHTTPRequestHandler):

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/login":
            self.handle_login()
        elif parsed.path == "/api/select-user":
            self.handle_select_user()
        elif parsed.path == "/api/userdata":
            self.handle_save_userdata()
        elif parsed.path == "/api/report":
            self.handle_report()
        elif parsed.path == "/api/request":
            self.handle_request()
        else:
            self.send_error(404)

    def handle_report(self):
        username = self.get_current_user()
        if not username:
            self.send_response(401); self.end_headers(); return
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        try:
            incoming = json.loads(body)
        except Exception:
            self.send_error(400); return
        book = str(incoming.get("book", ""))[:200]
        text = str(incoming.get("text", ""))[:1000]
        if not text:
            self.send_error(400); return
        try:
            all_data = load_userdata()
            if "_reports" not in all_data:
                all_data["_reports"] = []
            all_data["_reports"].append({"from": username, "book": book, "text": text})
            save_userdata(all_data)
            resp = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        except Exception as e:
            print(f"REPORT ERROR: {e}")
            self.send_error(500)

    def handle_request(self):
        username = self.get_current_user()
        if not username:
            self.send_response(401); self.end_headers(); return
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        try:
            incoming = json.loads(body)
        except Exception:
            self.send_error(400); return
        title = str(incoming.get("title", ""))[:200]
        author = str(incoming.get("author", ""))[:200]
        if not title or not author:
            self.send_error(400); return
        try:
            all_data = load_userdata()
            if "_requests" not in all_data:
                all_data["_requests"] = []
            all_data["_requests"].append({"from": username, "title": title, "author": author})
            save_userdata(all_data)
            resp = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        except Exception as e:
            print(f"REQUEST ERROR: {e}")
            self.send_error(500)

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
            VALID_SESSIONS[token] = None  # no user selected yet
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

    def handle_select_user(self):
        token = self.get_session()
        if not token or token not in VALID_SESSIONS:
            self.send_response(401); self.end_headers(); return
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        try:
            data = json.loads(body)
            user = data.get("user", "")
        except Exception:
            self.send_error(400); return
        valid_names = [u["name"] for u in USERS]
        if user not in valid_names:
            self.send_error(400); return
        VALID_SESSIONS[token] = user
        resp = b'{"ok":true}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(resp)))
        self.end_headers()
        self.wfile.write(resp)

    def handle_save_userdata(self):
        username = self.get_current_user()
        if not username:
            self.send_response(401); self.end_headers(); return
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        try:
            incoming = json.loads(body)
        except Exception:
            self.send_error(400); return
        try:
            all_data = load_userdata()
            if username not in all_data:
                all_data[username] = {"bookmarks": {}, "status": {}}
            if "bookmarks" in incoming:
                all_data[username]["bookmarks"] = incoming["bookmarks"]
            if "status" in incoming:
                all_data[username]["status"] = incoming["status"]
            if "reviews" in incoming:
                all_data[username]["reviews"] = incoming["reviews"]
            if "lastOpened" in incoming:
                all_data[username]["lastOpened"] = incoming["lastOpened"]
            save_userdata(all_data)
            resp = b'{"ok":true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        except Exception as e:
            print(f"USERDATA SAVE ERROR: {e}")
            self.send_error(500)

    def get_session(self):
        cookie = self.headers.get("Cookie", "")
        for part in cookie.split(";"):
            part = part.strip()
            if part.startswith("session="):
                return part[8:]
        return ""

    def get_current_user(self):
        token = self.get_session()
        if not token or token not in VALID_SESSIONS:
            return None
        return VALID_SESSIONS[token]  # may be None if not selected yet

    def has_valid_session(self):
        token = self.get_session()
        return bool(token) and token in VALID_SESSIONS

    def is_authenticated(self):
        return bool(self.get_current_user())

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

        # فایل‌های استاتیک - عمومی
        if path == "/style.css":
            self.serve_file(os.path.join("code", "style.css"), "text/css; charset=utf-8")
            return
        if path == "/script.js":
            self.serve_file(os.path.join("code", "script.js"), "application/javascript; charset=utf-8")
            return

        # صفحه انتخاب پروفایل - نیاز به session (نه لزوماً user)
        if path == "/select-user":
            if not self.has_valid_session():
                self.send_response(302)
                self.send_header("Location", "/login")
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            page = SELECT_USER_PAGE.replace(b"{R2_PUBLIC_URL}", R2_PUBLIC_URL.encode())
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            self.wfile.write(page)
            return

        # API لیست کاربران - نیاز به session
        if path == "/api/users":
            if not self.has_valid_session():
                self.send_response(401); self.end_headers(); return
            resp = json.dumps(USERS, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
            return

        # همه مسیرهای دیگه نیاز به auth کامل (user انتخاب شده) دارن
        if not self.is_authenticated():
            if self.has_valid_session():
                # session هست ولی user انتخاب نشده
                self.send_response(302)
                self.send_header("Location", "/select-user")
            else:
                self.send_response(302)
                self.send_header("Location", "/login")
            self.end_headers()
            return

        if path == "/" or path == "/fontend.html":
            self.serve_file(os.path.join("code", "fontend.html"), "text/html; charset=utf-8")
        elif path == "/api/books":
            self.send_books_list()
        elif path == "/api/userdata":
            self.send_userdata()
        elif path == "/api/reviews":
            self.send_all_reviews()
        elif path == "/api/admin-data":
            self.send_admin_data()
        elif path == "/api/debug":
            self.send_debug()
        else:
            self.send_error(404)

    def send_all_reviews(self):
        username = self.get_current_user()
        if not username:
            self.send_response(401); self.end_headers(); return
        try:
            all_data = load_userdata()
            reviews = {}  # bookName -> [{user, rating, text}]
            for user, udata in all_data.items():
                if not isinstance(udata, dict):
                    continue
                for book, review in udata.get("reviews", {}).items():
                    if book not in reviews:
                        reviews[book] = []
                    reviews[book].append({
                        "user": user,
                        "rating": review.get("rating", 0),
                        "text": review.get("text", ""),
                    })
            resp = json.dumps(reviews, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        except Exception as e:
            print(f"REVIEWS ERROR: {e}")
            self.send_error(500)

    def send_admin_data(self):
        username = self.get_current_user()
        if username != "فرانک":
            self.send_response(403); self.end_headers(); return
        try:
            all_data = load_userdata()
            resp = json.dumps({
                "reports": all_data.get("_reports", []),
                "requests": all_data.get("_requests", []),
            }, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        except Exception as e:
            print(f"ADMIN DATA ERROR: {e}")
            self.send_error(500)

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

    def send_userdata(self):
        username = self.get_current_user()
        if not username:
            self.send_response(401); self.end_headers(); return
        try:
            all_data = load_userdata()
            user_data = all_data.get(username, {"bookmarks": {}, "status": {}})
            # include current username so JS knows who's logged in
            user_data["username"] = username
            resp = json.dumps(user_data, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(resp)))
            self.end_headers()
            self.wfile.write(resp)
        except Exception as e:
            print(f"USERDATA LOAD ERROR: {e}")
            self.send_error(500)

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
