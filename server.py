import http.server
import json
import os
import urllib.parse


class BookServerHandler(http.server.BaseHTTPRequestHandler):

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/books":
            self.send_books_list()
        elif path.startswith("/books/"):
            book_name = urllib.parse.unquote(path[len("/books/"):])
            book_path = os.path.join("books", book_name)
            if os.path.isfile(book_path) and book_name.endswith(".pdf"):
                self.serve_file(book_path, "application/pdf")
            else:
                self.send_error(404)
        elif path == "/" or path == "/fontend.html":
            self.serve_file(os.path.join("code", "fontend.html"), "text/html; charset=utf-8")
        elif path == "/script.js":
            self.serve_file(os.path.join("code", "script.js"), "application/javascript; charset=utf-8")
        elif path == "/style.css":
            self.serve_file(os.path.join("code", "style.css"), "text/css; charset=utf-8")
        else:
            self.send_error(404)

    def send_books_list(self):
        books_dir = "books"
        books = []
        if os.path.isdir(books_dir):
            for f in sorted(os.listdir(books_dir)):
                if f.lower().endswith(".pdf"):
                    books.append(f)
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
        pass  # لاگ‌های سرور رو مخفی میکنه


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    port = 8000
    server = http.server.HTTPServer(("localhost", port), BookServerHandler)
    print(f"✅ سرور روی http://localhost:{port} اجرا شد")
    print("📖 مرورگرت رو باز کن و برو به: http://localhost:8000")
    print("🛑 برای خاموش کردن Ctrl+C رو بزن")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nسرور خاموش شد.")
