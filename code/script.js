pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

// --- قفل ---
async function tryUnlock() {
  const val = document.getElementById("passwordInput").value;
  try {
    const resp = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: val }),
    });
    if (resp.ok) {
      const data = await resp.json();
      sessionStorage.setItem("authToken", data.token);
      document.getElementById("lockScreen").style.display = "none";
    } else {
      const err = document.getElementById("lockError");
      err.textContent = "رمز اشتباهه دوباره امتحان کن";
      document.getElementById("passwordInput").value = "";
      document.getElementById("passwordInput").focus();
      setTimeout(() => (err.textContent = ""), 2500);
    }
  } catch (e) {
    const err = document.getElementById("lockError");
    err.textContent = "خطا در اتصال به سرور";
    setTimeout(() => (err.textContent = ""), 2500);
  }
}

if (sessionStorage.getItem("authToken")) {
  document.getElementById("lockScreen").style.display = "none";
}

document.getElementById("unlockBtn").addEventListener("click", tryUnlock);
document.getElementById("passwordInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") tryUnlock();
});

let currentPdf = null;
let currentPage = 1;
let totalPages = 0;
let rendering = false;
let scrollMode = true;
let currentBook = null;
let currentScale = 1.5;

// --- سایدبار toggle ---
function openSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("overlay").classList.add("open");
}
function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("overlay").classList.remove("open");
}
document.getElementById("menuBtn").addEventListener("click", openSidebar);
document
  .getElementById("closeSidebarBtn")
  .addEventListener("click", closeSidebar);
document.getElementById("overlay").addEventListener("click", closeSidebar);

// --- بوک‌مارک ---
function getBookmarks() {
  return JSON.parse(localStorage.getItem("bookmarks") || "{}");
}

function saveBookmark() {
  if (!currentBook) return;
  const page = scrollMode ? getVisiblePage() : currentPage;
  const bookmarks = getBookmarks();
  bookmarks[currentBook] = page;
  localStorage.setItem("bookmarks", JSON.stringify(bookmarks));
  updateBookmarkBtn(page);
  showBookmarkToast(page);
}

function updateBookmarkBtn(page) {
  const btn = document.getElementById("bookmarkBtn");
  if (page) {
    btn.textContent = `🔖 ص${page}`;
    btn.classList.add("has-bookmark");
  } else {
    btn.textContent = "🔖";
    btn.classList.remove("has-bookmark");
  }
}

function showBookmarkToast(page) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = `بوک‌مارک صفحه ${page} ذخیره شد`;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2500);
}

document.getElementById("bookmarkBtn").addEventListener("click", saveBookmark);

// --- رفتن به صفحه ---
function jumpToPage(pageNum) {
  if (!currentPdf) return;
  const target = Math.max(1, Math.min(pageNum, totalPages));
  if (scrollMode) {
    const canvas = document.querySelector(
      `#reader canvas[data-page="${target}"]`,
    );
    if (canvas) {
      canvas.scrollIntoView({ block: "start" });
      currentPage = target;
      document.getElementById("pageInfo").textContent =
        `صفحه ${target} از ${totalPages}`;
    }
  } else {
    currentPage = target;
    renderPage(currentPage);
  }
  document.getElementById("jumpInput").value = "";
}

let jumpTimer = null;
document.getElementById("jumpInput").addEventListener("input", (e) => {
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => {
    const val = parseInt(e.target.value);
    if (!isNaN(val) && val >= 1) jumpToPage(val);
  }, 600);
});

document.getElementById("jumpInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    clearTimeout(jumpTimer);
    const val = parseInt(e.target.value);
    if (!isNaN(val) && val >= 1) jumpToPage(val);
  }
});

const themeFilters = {
  normal: "none",
  sepia: "sepia(80%) brightness(1.05)",
  dark: "invert(90%) hue-rotate(180deg)",
  green: "sepia(30%) saturate(3) hue-rotate(90deg) brightness(1.1)",
};

let currentFilter = "none";

document.querySelectorAll(".theme-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".theme-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = themeFilters[btn.dataset.theme];
    // روی همه canvas های موجود اعمال کن
    document.querySelectorAll("#reader canvas").forEach((c) => {
      c.style.filter = currentFilter;
    });
  });
});

// --- زوم ---
function applyZoom(delta) {
  if (!currentPdf) return;
  currentScale = Math.min(
    4,
    Math.max(0.5, Math.round((currentScale + delta) * 10) / 10),
  );
  document.getElementById("zoomInfo").textContent =
    Math.round(currentScale * 100) + "%";
  if (scrollMode) {
    const page = getVisiblePage();
    renderAllPages(page);
  } else {
    renderPage(currentPage);
  }
}

document
  .getElementById("zoomInBtn")
  .addEventListener("click", () => applyZoom(0.25));
document
  .getElementById("zoomOutBtn")
  .addEventListener("click", () => applyZoom(-0.25));

// بارگذاری لیست کتاب‌ها از سرور
fetch("/api/books", {
  headers: {
    Authorization: `Bearer ${sessionStorage.getItem("authToken") || ""}`,
  },
})
  .then((res) => res.json())
  .then((books) => {
    const list = document.getElementById("bookList");
    if (books.length === 0) {
      list.innerHTML = "<li>هیچ کتابی پیدا نشد</li>";
      return;
    }
    books.forEach((book) => {
      const li = document.createElement("li");
      const displayName = (book.name || book).replace(/\.pdf$/i, "");
      li.textContent = displayName;
      li.dataset.file = book.name || book;
      li.dataset.url = book.url || "";
      li.addEventListener("click", () =>
        loadBook(book.url || book.name || book, book.name || book, li),
      );
      list.appendChild(li);
    });

    document.getElementById("searchInput").addEventListener("input", (e) => {
      const query = e.target.value.trim().toLowerCase();
      list.querySelectorAll("li").forEach((li) => {
        const match = li.textContent.toLowerCase().includes(query);
        li.style.display = match ? "" : "none";
      });
    });
  })
  .catch(() => {
    document.getElementById("bookList").innerHTML =
      "<li>خطا در بارگذاری لیست</li>";
  });

function loadBook(bookUrl, filename, liEl) {
  document
    .querySelectorAll("#bookList li")
    .forEach((l) => l.classList.remove("active"));
  liEl.classList.add("active");

  document.getElementById("welcome").style.display = "none";
  document.getElementById("readerContainer").style.display = "flex";

  const url = bookUrl.startsWith("http")
    ? bookUrl
    : "/books/" + encodeURIComponent(bookUrl);
  pdfjsLib.getDocument(url).promise.then((pdf) => {
    currentPdf = pdf;
    currentBook = filename;
    totalPages = pdf.numPages;

    const saved = getBookmarks()[filename];
    currentPage = saved || 1;
    updateBookmarkBtn(saved || null);

    if (scrollMode) {
      renderAllPages(currentPage);
    } else {
      renderPage(currentPage);
    }
  });
}

function renderPage(pageNum) {
  if (rendering) return;
  rendering = true;

  currentPdf.getPage(pageNum).then((page) => {
    const scale = currentScale;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    page
      .render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise.then(() => {
        rendering = false;
      });

    document.getElementById("reader").innerHTML = "";
    document.getElementById("reader").appendChild(canvas);
    canvas.style.filter = currentFilter;

    document.getElementById("pageInfo").textContent =
      `صفحه ${pageNum} از ${totalPages}`;
    document.getElementById("prevBtn").disabled = pageNum <= 1;
    document.getElementById("nextBtn").disabled = pageNum >= totalPages;
  });
}

function renderAllPages(scrollToPage) {
  const reader = document.getElementById("reader");
  reader.innerHTML = "";
  document.getElementById("pageInfo").textContent =
    `صفحه ${scrollToPage} از ${totalPages}`;
  document.getElementById("prevBtn").disabled = true;
  document.getElementById("nextBtn").disabled = true;

  for (let i = 1; i <= totalPages; i++) {
    currentPdf.getPage(i).then((page) => {
      const scale = currentScale;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.height = viewport.height;
      canvas.width = viewport.width;
      canvas.dataset.page = i;
      page
        .render({ canvasContext: canvas.getContext("2d"), viewport })
        .promise.then(() => {
          if (i === scrollToPage) {
            canvas.scrollIntoView({ block: "start" });
          }
        });
      canvas.style.filter = currentFilter;
      // درج canvas ها به ترتیب شماره صفحه
      const existing = reader.querySelectorAll("canvas");
      let inserted = false;
      for (const c of existing) {
        if (parseInt(c.dataset.page) > i) {
          reader.insertBefore(canvas, c);
          inserted = true;
          break;
        }
      }
      if (!inserted) reader.appendChild(canvas);
    });
  }
}

function getVisiblePage() {
  const main = document.getElementById("main");
  const mainTop = main.getBoundingClientRect().top;
  const canvases = document.getElementById("reader").querySelectorAll("canvas");
  let closest = 1;
  let minDist = Infinity;
  canvases.forEach((c) => {
    const dist = Math.abs(c.getBoundingClientRect().top - mainTop);
    if (dist < minDist) {
      minDist = dist;
      closest = parseInt(c.dataset.page);
    }
  });
  return closest;
}

let lastScrollY = 0;

document.getElementById("main").addEventListener("scroll", () => {
  const main = document.getElementById("main");
  const currentScrollY = main.scrollTop;
  const toolbar = document.getElementById("toolbar");
  const menuBtn = document.getElementById("menuBtn");

  if (currentScrollY > lastScrollY + 8) {
    toolbar.classList.add("toolbar-hidden");
    menuBtn.classList.add("toolbar-hidden");
  } else if (currentScrollY < lastScrollY - 8) {
    toolbar.classList.remove("toolbar-hidden");
    menuBtn.classList.remove("toolbar-hidden");
  }
  lastScrollY = currentScrollY;

  if (scrollMode && currentPdf) {
    currentPage = getVisiblePage();
    document.getElementById("pageInfo").textContent =
      `صفحه ${currentPage} از ${totalPages}`;
  }
});

document.getElementById("modeBtn").addEventListener("click", () => {
  scrollMode = !scrollMode;
  const btn = document.getElementById("modeBtn");
  if (scrollMode) {
    btn.textContent = "� اسکرول";
    btn.classList.add("active");
    if (currentPdf) renderAllPages(currentPage);
  } else {
    btn.textContent = "📄 صفحه‌ای";
    btn.classList.remove("active");
    if (currentPdf) {
      currentPage = getVisiblePage();
      renderPage(currentPage);
    }
  }
});

document.getElementById("prevBtn").addEventListener("click", () => {
  if (currentPage > 1) {
    currentPage--;
    renderPage(currentPage);
  }
});

document.getElementById("nextBtn").addEventListener("click", () => {
  if (currentPage < totalPages) {
    currentPage++;
    renderPage(currentPage);
  }
});
