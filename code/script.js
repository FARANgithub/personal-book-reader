pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

let currentPdf = null;
let currentPage = 1;
let totalPages = 0;
let rendering = false;
let scrollMode = true;
let currentBook = null;
let currentScale = 1.5;
let pageObserver = null;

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

// --- داده‌های کاربر ---
let userData = { bookmarks: {}, status: {}, reviews: {}, lastOpened: {} };
let currentUsername = "";

async function loadUserData() {
  try {
    const res = await fetch("/api/userdata");
    if (res.ok) {
      const data = await res.json();
      userData.bookmarks = data.bookmarks || {};
      userData.status = data.status || {};
      userData.reviews = data.reviews || {};
      userData.lastOpened = data.lastOpened || {};
      currentUsername = data.username || "";
      showUserBadge(currentUsername);
      // دکمه ادمین فقط برای فرانک
      if (currentUsername === "فرانک") {
        document.getElementById("adminBtn").style.display = "";
        loadAdminPanel();
      }
    }
  } catch (e) {}
}

function showUserBadge(name) {
  const badge = document.getElementById("userBadge");
  if (!badge) return;
  badge.textContent = name;
  badge.title = "خروج از پروفایل";
  badge.onclick = () => {
    window.location.href = "/select-user";
  };
}

let saveTimer = null;
function persistUserData() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fetch("/api/userdata", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookmarks: userData.bookmarks,
        status: userData.status,
        reviews: userData.reviews,
        lastOpened: userData.lastOpened,
      }),
    });
  }, 500);
}

// --- بوک‌مارک ---
function getBookmarks() {
  return userData.bookmarks;
}

// --- نظر و نمره (reviews) ---
let allReviews = {}; // bookName -> [{user, rating, text}]

async function loadAllReviews() {
  try {
    const res = await fetch("/api/reviews");
    if (res.ok) allReviews = await res.json();
  } catch (e) {}
}

function starsHtml(rating) {
  return [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<span class="rev-star${n <= rating ? " filled" : ""}">${n <= rating ? "★" : "☆"}</span>`,
    )
    .join("");
}

function renderOtherReviews(container, bookName) {
  container.innerHTML = "";
  const reviews = (allReviews[bookName] || []).filter(
    (r) => r.user !== currentUsername,
  );
  if (reviews.length === 0) {
    container.innerHTML = '<div class="no-review">بقیه هنوز نظری ندادن</div>';
    return;
  }
  reviews.forEach((r) => {
    const item = document.createElement("div");
    item.className = "review-item";
    item.innerHTML = `<span class="review-user">${r.user}</span><span class="review-stars">${starsHtml(r.rating)}</span>${r.text ? `<p class="review-comment">${r.text}</p>` : ""}`;
    container.appendChild(item);
  });
}

function buildReviewPanel(book, li) {
  const panel = document.createElement("div");
  panel.className = "review-panel";
  panel.addEventListener("click", (e) => e.stopPropagation());

  const myReview = userData.reviews[book.name] || { rating: 0, text: "" };

  // ستاره‌های قابل انتخاب
  const starsEl = document.createElement("div");
  starsEl.className = "stars-input";
  let selectedRating = myReview.rating;
  [1, 2, 3, 4, 5].forEach((n) => {
    const s = document.createElement("span");
    s.className = "star-btn" + (n <= selectedRating ? " active" : "");
    s.textContent = "★";
    s.addEventListener("click", (e) => {
      e.stopPropagation();
      selectedRating = n;
      starsEl
        .querySelectorAll(".star-btn")
        .forEach((b, i) => b.classList.toggle("active", i < n));
    });
    starsEl.appendChild(s);
  });

  const textarea = document.createElement("textarea");
  textarea.className = "review-text";
  textarea.placeholder = "نظرت رو بنویس...";
  textarea.value = myReview.text;
  textarea.rows = 2;

  const saveBtn = document.createElement("button");
  saveBtn.className = "review-save-btn";
  saveBtn.textContent = "ذخیره";
  saveBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    userData.reviews[book.name] = {
      rating: selectedRating,
      text: textarea.value.trim(),
    };
    persistUserData();
    await loadAllReviews();
    renderOtherReviews(othersEl, book.name);
    saveBtn.textContent = "✓ ذخیره شد";
    setTimeout(() => (saveBtn.textContent = "ذخیره"), 2000);
  });

  const mySection = document.createElement("div");
  mySection.className = "review-mine";
  mySection.appendChild(starsEl);
  mySection.appendChild(textarea);
  mySection.appendChild(saveBtn);
  panel.appendChild(mySection);

  // نظرات بقیه
  const othersEl = document.createElement("div");
  othersEl.className = "reviews-others";
  renderOtherReviews(othersEl, book.name);
  panel.appendChild(othersEl);

  return panel;
}

function saveBookmark() {
  if (!currentBook) return;
  const page = scrollMode ? getVisiblePage() : currentPage;
  userData.bookmarks[currentBook] = page;
  persistUserData();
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
    const wrapper = document.querySelector(
      `#reader .page-wrapper[data-page="${target}"]`,
    );
    if (wrapper) {
      wrapper.scrollIntoView({ block: "start" });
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

const themeOverlay = {
  normal: { color: "transparent", blend: "normal" },
  sepia: { color: "rgba(120, 80, 20, 0.25)", blend: "multiply" },
  dark: { color: "rgba(0, 0, 0, 0.82)", blend: "normal", invert: true },
};

let currentFilter = "none";

// dark mode: pixel manipulation با fallback به CSS filter
// (اگر canvas از cross-origin lod بشه tainted میشه و pixel read خطا میده)
function applyCanvasThemeFilter(canvas) {
  if (!canvas || currentFilter !== "dark") return;
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return;

  // اول CSS filter رو روی خود canvas امتحان کن - Chrome/Firefox/Android کامل پشتیبانی میکنن
  canvas.style.filter = "invert(90%) hue-rotate(180deg)";
  canvas.style.webkitFilter = "invert(90%) hue-rotate(180deg)";
  // برای iOS Safari که CSS filter روی canvas گاهی کار نمیکنه، pixel manipulation هم امتحان میکنیم
  try {
    const ctx = canvas.getContext("2d");
    if (typeof ctx.filter === "string") {
      const temp = document.createElement("canvas");
      temp.width = w;
      temp.height = h;
      const tctx = temp.getContext("2d");
      tctx.filter = "invert(90%) hue-rotate(180deg)";
      tctx.drawImage(canvas, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(temp, 0, 0);
      // pixel manipulation موفق شد - CSS filter رو برمیداریم تا دوبار invert نشه
      canvas.style.filter = "";
      canvas.style.webkitFilter = "";
    } else {
      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 255 - d[i];
        d[i + 1] = 255 - d[i + 1];
        d[i + 2] = 255 - d[i + 2];
      }
      ctx.putImageData(imageData, 0, 0);
      canvas.style.filter = "";
      canvas.style.webkitFilter = "";
    }
  } catch (e) {
    // canvas tainted (cross-origin) - CSS filter روی canvas باقی میمونه
  }
}

function applyTheme(theme) {
  const prevFilter = currentFilter;
  currentFilter = theme;
  const overlay = document.getElementById("themeOverlay");

  if (theme === "sepia") {
    overlay.style.background = "rgba(120,80,20,0.22)";
    overlay.style.mixBlendMode = "multiply";
  } else {
    overlay.style.background = "transparent";
    overlay.style.mixBlendMode = "normal";
  }

  if (!currentPdf) return;

  // برای dark باید صفحات دوباره رندر بشن تا pixel filter اعمال بشه
  // وقتی از dark برمیگردیم هم باید re-render بشه تا invert برداشته بشه
  const needsRerender = theme === "dark" || prevFilter === "dark";
  if (needsRerender) {
    if (scrollMode) {
      document.querySelectorAll("#reader .page-wrapper").forEach((w) => {
        if (w.dataset.rendered === "done" || w.dataset.rendered === "loading") {
          w.dataset.rendered = "false";
          w.innerHTML = "";
        }
      });
      setupPageObserver();
    } else {
      renderPage(currentPage);
    }
  }
}

document.querySelectorAll(".theme-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".theme-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    applyTheme(btn.dataset.theme);
  });
});

// --- زوم ---
function applyZoom(delta) {
  if (!currentPdf) return;

  // موقعیت دقیق صفحه visible قبل از zoom
  const main = document.getElementById("main");
  const anchorPage = getVisiblePage();
  const anchorWrapper = document.querySelector(
    `#reader .page-wrapper[data-page="${anchorPage}"]`,
  );
  const anchorOffset = anchorWrapper
    ? anchorWrapper.getBoundingClientRect().top -
      main.getBoundingClientRect().top
    : 0;
  const prevScale = currentScale;

  currentScale = Math.min(
    4,
    Math.max(0.5, Math.round((currentScale + delta) * 10) / 10),
  );
  document.getElementById("zoomInfo").textContent =
    Math.round(currentScale * 100) + "%";

  if (scrollMode) {
    if (pageObserver) {
      pageObserver.disconnect();
      pageObserver = null;
    }
    document.querySelectorAll("#reader .page-wrapper").forEach((w) => {
      if (w.dataset.rendered === "done") {
        // scale موجود canvas رو بدون re-render تنظیم کن
        const canvas = w.querySelector("canvas");
        if (canvas) {
          const ratio = currentScale / prevScale;
          const newW = parseFloat(canvas.style.width) * ratio;
          const newH = parseFloat(canvas.style.height) * ratio;
          canvas.style.width = newW + "px";
          canvas.style.height = newH + "px";
        }
      } else {
        // ارتفاع placeholder رو proportional تنظیم کن
        const mh = parseFloat(w.style.minHeight) || 0;
        if (mh) w.style.minHeight = (mh * currentScale) / prevScale + "px";
      }
    });

    // scroll رو تنظیم کن تا همون صفحه تو همون نقطه بمونه
    if (anchorWrapper) {
      const newTop =
        anchorWrapper.getBoundingClientRect().top -
        main.getBoundingClientRect().top;
      main.scrollTop += newTop - anchorOffset;
    }

    // re-render صفحات visible با کیفیت جدید
    if (pageObserver) {
      pageObserver.disconnect();
      pageObserver = null;
    }
    document.querySelectorAll("#reader .page-wrapper").forEach((w) => {
      w.dataset.rendered = "false";
      w.innerHTML = "";
    });
    setupPageObserver();

    // بعد از re-render، scroll رو دوباره تنظیم کن
    requestAnimationFrame(() => {
      if (anchorWrapper) {
        const newTop =
          anchorWrapper.getBoundingClientRect().top -
          main.getBoundingClientRect().top;
        main.scrollTop += newTop - anchorOffset;
      }
    });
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

// بارگذاری داده کاربر و سپس کتاب‌ها
loadUserData().then(() => {
  loadAllReviews(); // موازی، غیر blocking
  fetch("/api/books")
    .then((res) => res.json())
    .then((books) => {
      const list = document.getElementById("bookList");
      if (books.length === 0) {
        list.innerHTML = "<li>هیچ کتابی پیدا نشد</li>";
        return;
      }
      // مرتب کن: آخرین باز شده اول
      books.sort((a, b) => {
        const ta = userData.lastOpened[a.name] || 0;
        const tb = userData.lastOpened[b.name] || 0;
        return tb - ta;
      });
      books.forEach((book) => {
        const li = buildBookItem(book);
        list.appendChild(li);
      });

      // آمار صفحه خوش‌آمد
      populateWelcome(books);

      document.getElementById("searchInput").addEventListener("input", (e) => {
        const query = e.target.value.trim().toLowerCase();
        list.querySelectorAll("li").forEach((li) => {
          const match = li.dataset.name?.toLowerCase().includes(query);
          li.style.display = match ? "" : "none";
        });
      });
    })
    .catch(() => {
      document.getElementById("bookList").innerHTML =
        "<li>خطا در بارگذاری لیست</li>";
    });
});

function populateWelcome(books) {
  // آمار
  document.getElementById("wnum-total").textContent = books.length;
  const readCount = Object.values(userData.status).filter(
    (s) => s === "read",
  ).length;
  const wantCount = Object.values(userData.status).filter(
    (s) => s === "want",
  ).length;
  document.getElementById("wnum-read").textContent = readCount;
  document.getElementById("wnum-want").textContent = wantCount;

  // آخرین کتاب‌های باز شده (حداکثر ۳)
  const recentContainer = document.getElementById("welcome-recent");
  const opened = books.filter((b) => userData.lastOpened[b.name]).slice(0, 3);

  if (opened.length === 0) return;

  const title = document.createElement("div");
  title.id = "welcome-recent-title";
  title.textContent = "اخیراً باز شده";
  recentContainer.appendChild(title);

  opened.forEach((book) => {
    const displayName = (book.name || book).replace(/\.pdf$/i, "");
    const card = document.createElement("div");
    card.className = "welcome-book-card";

    const bookmark = userData.bookmarks[book.name];
    const badge = document.createElement("span");
    badge.className = "welcome-book-badge";
    badge.textContent = bookmark ? `صفحه ${bookmark}` : "";

    const name = document.createElement("span");
    name.className = "welcome-book-name";
    name.textContent = displayName;

    card.appendChild(badge);
    card.appendChild(name);
    card.addEventListener("click", () => {
      // پیدا کردن li در لیست و باز کردن کتاب
      const li = document.querySelector(
        `#bookList li[data-file="${CSS.escape(book.name || book)}"]`,
      );
      if (li) {
        // باز کردن سایدبار روی موبایل اگه لازمه
        loadBook(book.url || book.name || book, book.name || book, li);
        li.classList.add("active");
      }
    });
    recentContainer.appendChild(card);
  });
}

function buildBookItem(book) {
  const li = document.createElement("li");
  const displayName = (book.name || book).replace(/\.pdf$/i, "");
  li.dataset.file = book.name || book;
  li.dataset.url = book.url || "";
  li.dataset.name = displayName;

  // ردیف اول: عنوان + دکمه باز/بسته کردن
  const row = document.createElement("div");
  row.className = "book-row";

  const title = document.createElement("span");
  title.className = "book-title";
  title.textContent = displayName;
  row.appendChild(title);

  const toggleBtn = document.createElement("button");
  toggleBtn.className = "book-toggle-btn";
  toggleBtn.textContent = "⋯";
  toggleBtn.title = "گزینه‌ها";
  row.appendChild(toggleBtn);
  li.appendChild(row);

  // ردیف دوم: دکمه‌های عملیات (پنهان)
  const actions = document.createElement("div");
  actions.className = "book-actions book-actions-hidden";

  // ✓ خوندم
  const readBtn = document.createElement("button");
  readBtn.className = "status-btn";
  readBtn.dataset.status = "read";
  readBtn.innerHTML =
    "<span class='btn-icon'>✓</span><span class='btn-label'>خوندم</span>";
  if (userData.status[book.name] === "read") readBtn.classList.add("active");
  readBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const cur = userData.status[book.name];
    if (cur === "read") delete userData.status[book.name];
    else userData.status[book.name] = "read";
    persistUserData();
    refreshBookItem(li, book);
  });
  actions.appendChild(readBtn);

  // 📌 میخوام
  const wantBtn = document.createElement("button");
  wantBtn.className = "status-btn";
  wantBtn.dataset.status = "want";
  wantBtn.innerHTML =
    "<span class='btn-icon'>📌</span><span class='btn-label'>میخوام</span>";
  if (userData.status[book.name] === "want") wantBtn.classList.add("active");
  wantBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const cur = userData.status[book.name];
    if (cur === "want") delete userData.status[book.name];
    else userData.status[book.name] = "want";
    persistUserData();
    refreshBookItem(li, book);
  });
  actions.appendChild(wantBtn);

  // ⭐ نظر
  const reviewBtn = document.createElement("button");
  reviewBtn.className = "status-btn";
  reviewBtn.innerHTML =
    "<span class='btn-icon'>⭐</span><span class='btn-label'>نظر</span>";
  reviewBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const existing = li.querySelector(".review-panel");
    if (existing) {
      existing.remove();
      return;
    }
    const panel = buildReviewPanel(book, li);
    li.appendChild(panel);
  });
  actions.appendChild(reviewBtn);

  // ⚠ گزارش مشکل
  const reportBtn = document.createElement("button");
  reportBtn.className = "status-btn report-btn";
  reportBtn.innerHTML =
    "<span class='btn-icon'>⚠</span><span class='btn-label'>گزارش</span>";
  reportBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openReportModal(displayName);
  });
  actions.appendChild(reportBtn);

  li.appendChild(actions);

  // toggle نمایش دکمه‌ها
  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const hidden = actions.classList.toggle("book-actions-hidden");
    toggleBtn.textContent = hidden ? "⋯" : "✕";
    // بستن بقیه آیتم‌های باز
    if (!hidden) {
      document.querySelectorAll("#bookList li").forEach((other) => {
        if (other !== li) {
          other
            .querySelector(".book-actions")
            ?.classList.add("book-actions-hidden");
          const otherToggle = other.querySelector(".book-toggle-btn");
          if (otherToggle) otherToggle.textContent = "⋯";
        }
      });
    }
  });

  li.addEventListener("click", () =>
    loadBook(book.url || book.name || book, book.name || book, li),
  );
  refreshBookItem(li, book);
  return li;
}

function refreshBookItem(li, book) {
  const s = userData.status[book.name];
  li.dataset.status = s || "";
  li.querySelectorAll(".status-btn[data-status]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.status === s);
  });
}

// ---- گزارش مشکل ----
let reportBookName = "";
function openReportModal(bookName) {
  reportBookName = bookName;
  document.getElementById("reportBookName").textContent = bookName;
  document.getElementById("reportText").value = "";
  document.getElementById("reportModal").style.display = "flex";
}
document.getElementById("reportCancel").addEventListener("click", (e) => {
  e.stopPropagation();
  document.getElementById("reportModal").style.display = "none";
});
document.getElementById("reportSubmit").addEventListener("click", async () => {
  const text = document.getElementById("reportText").value.trim();
  if (!text) {
    document.getElementById("reportText").focus();
    return;
  }
  try {
    const res = await fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ book: reportBookName, text, from: currentUsername }),
    });
    document.getElementById("reportModal").style.display = "none";
    if (res.ok) {
      showToastMsg("گزارش ارسال شد ✓");
    } else {
      showToastMsg("خطا در ارسال گزارش ❌");
    }
  } catch (e) {
    document.getElementById("reportModal").style.display = "none";
    showToastMsg("خطا در ارسال گزارش ❌");
  }
});

// ---- درخواست کتاب ----
document.getElementById("requestBookBtn").addEventListener("click", () => {
  document.getElementById("reqTitle").value = "";
  document.getElementById("reqAuthor").value = "";
  document.getElementById("requestModal").style.display = "flex";
});
document.getElementById("requestCancel").addEventListener("click", () => {
  document.getElementById("requestModal").style.display = "none";
});
document.getElementById("requestSubmit").addEventListener("click", async () => {
  const title = document.getElementById("reqTitle").value.trim();
  const author = document.getElementById("reqAuthor").value.trim();
  if (!title) {
    document.getElementById("reqTitle").focus();
    return;
  }
  if (!author) {
    document.getElementById("reqAuthor").focus();
    return;
  }
  try {
    const res = await fetch("/api/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, author, from: currentUsername }),
    });
    document.getElementById("requestModal").style.display = "none";
    if (res.ok) {
      showToastMsg("درخواست ارسال شد ✓");
    } else {
      showToastMsg("خطا در ارسال درخواست ❌");
    }
  } catch (e) {
    document.getElementById("requestModal").style.display = "none";
    showToastMsg("خطا در ارسال درخواست ❌");
  }
});

// بستن مودال با کلیک روی backdrop
document.getElementById("reportModal").addEventListener("click", (e) => {
  if (e.target.id === "reportModal") e.target.style.display = "none";
});
document.getElementById("requestModal").addEventListener("click", (e) => {
  if (e.target.id === "requestModal") e.target.style.display = "none";
});
document.getElementById("adminModal").addEventListener("click", (e) => {
  if (e.target.id === "adminModal") e.target.style.display = "none";
});

function showToastMsg(msg) {
  let toast = document.getElementById("toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2500);
}

// ---- پنل ادمین (فقط فرانک) ----
async function loadAdminPanel() {
  const res = await fetch("/api/admin-data");
  if (!res.ok) return;
  const data = await res.json();

  const reportsEl = document.getElementById("adminReports");
  const requestsEl = document.getElementById("adminRequests");
  reportsEl.innerHTML = "";
  requestsEl.innerHTML = "";

  const reports = data.reports || [];
  const requests = data.requests || [];

  // badge
  const total = reports.length + requests.length;
  const badge = document.getElementById("adminBadge");
  badge.textContent = total > 0 ? total : "";

  if (reports.length === 0) {
    reportsEl.innerHTML = '<p class="admin-empty">گزارشی وجود نداره</p>';
  } else {
    reports.forEach((r) => {
      const el = document.createElement("div");
      el.className = "admin-item";
      el.innerHTML = `<span class="admin-from">${r.from}</span><span class="admin-book">📖 ${r.book}</span><p class="admin-text">${r.text}</p>`;
      reportsEl.appendChild(el);
    });
  }
  if (requests.length === 0) {
    requestsEl.innerHTML = '<p class="admin-empty">درخواستی وجود نداره</p>';
  } else {
    requests.forEach((r) => {
      const el = document.createElement("div");
      el.className = "admin-item";
      el.innerHTML = `<span class="admin-from">${r.from}</span><span class="admin-book">📚 ${r.title} — ${r.author}</span>`;
      requestsEl.appendChild(el);
    });
  }
}

document.getElementById("adminBtn").addEventListener("click", async () => {
  await loadAdminPanel();
  document.getElementById("adminModal").style.display = "flex";
});
document.getElementById("adminClose").addEventListener("click", () => {
  document.getElementById("adminModal").style.display = "none";
});

// tab switching in admin
document.querySelectorAll(".admin-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document
      .querySelectorAll(".admin-tab")
      .forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById("adminReports").style.display =
      tab.dataset.tab === "reports" ? "" : "none";
    document.getElementById("adminRequests").style.display =
      tab.dataset.tab === "requests" ? "" : "none";
  });
});

function loadBook(bookUrl, filename, liEl) {
  // آخرین باز شده رو ذخیره کن
  userData.lastOpened[filename] = Date.now();
  persistUserData();

  document
    .querySelectorAll("#bookList li")
    .forEach((l) => l.classList.remove("active"));
  liEl.classList.add("active");

  document.getElementById("welcome").style.display = "none";
  document.getElementById("readerContainer").style.display = "flex";

  const url = bookUrl.startsWith("http")
    ? bookUrl
    : "/books/" + encodeURIComponent(bookUrl);
  pdfjsLib
    .getDocument({
      url,
      cMapUrl: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/",
      cMapPacked: true,
    })
    .promise.then((pdf) => {
      currentPdf = pdf;
      currentBook = filename;
      totalPages = pdf.numPages;

      const saved = userData.bookmarks[filename];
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
    const dpr = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: currentScale * dpr });

    const canvas = document.createElement("canvas");
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    canvas.style.width = Math.floor(viewport.width / dpr) + "px";
    canvas.style.height = Math.floor(viewport.height / dpr) + "px";
    page
      .render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise.then(() => {
        applyCanvasThemeFilter(canvas);
        rendering = false;
      });

    document.getElementById("reader").innerHTML = "";
    document.getElementById("reader").appendChild(canvas);

    document.getElementById("pageInfo").textContent =
      `صفحه ${pageNum} از ${totalPages}`;
    document.getElementById("prevBtn").disabled = pageNum <= 1;
    document.getElementById("nextBtn").disabled = pageNum >= totalPages;
  });
}

function renderAllPages(scrollToPage) {
  const reader = document.getElementById("reader");
  reader.innerHTML = "";
  if (pageObserver) {
    pageObserver.disconnect();
    pageObserver = null;
  }

  document.getElementById("pageInfo").textContent =
    `صفحه ${scrollToPage} از ${totalPages}`;
  document.getElementById("prevBtn").disabled = true;
  document.getElementById("nextBtn").disabled = true;

  // ابتدا یه صفحه رو بگیر تا ارتفاع تخمینی داشته باشیم
  currentPdf.getPage(1).then((p) => {
    const vp = p.getViewport({ scale: currentScale });

    for (let i = 1; i <= totalPages; i++) {
      const wrap = document.createElement("div");
      wrap.className = "page-wrapper";
      wrap.dataset.page = i;
      wrap.dataset.rendered = "false";
      wrap.style.minHeight = vp.height + "px";
      reader.appendChild(wrap);
    }

    setupPageObserver();

    // اسکرول به صفحه هدف
    const targetWrap = reader.querySelector(
      `.page-wrapper[data-page="${scrollToPage}"]`,
    );
    if (targetWrap)
      setTimeout(() => targetWrap.scrollIntoView({ block: "start" }), 50);
  });
}

function setupPageObserver() {
  if (pageObserver) {
    pageObserver.disconnect();
  }
  pageObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.target.dataset.rendered === "false") {
          entry.target.dataset.rendered = "loading";
          renderPageInWrapper(
            parseInt(entry.target.dataset.page),
            entry.target,
          );
        }
      });
    },
    { root: document.getElementById("main"), rootMargin: "400px" },
  );
  document
    .querySelectorAll("#reader .page-wrapper")
    .forEach((w) => pageObserver.observe(w));
}

function resetScrollRender(scrollToPage) {
  if (pageObserver) {
    pageObserver.disconnect();
    pageObserver = null;
  }
  document.querySelectorAll("#reader .page-wrapper").forEach((w) => {
    w.dataset.rendered = "false";
    w.innerHTML = "";
  });
  setupPageObserver();
  const target = document.querySelector(
    `#reader .page-wrapper[data-page="${scrollToPage}"]`,
  );
  if (target) target.scrollIntoView({ block: "start" });
}

function renderPageInWrapper(pageNum, wrapper) {
  currentPdf.getPage(pageNum).then((page) => {
    if (wrapper.dataset.rendered === "done") return;
    const dpr = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: currentScale * dpr });
    const canvas = document.createElement("canvas");
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    canvas.style.width = Math.floor(viewport.width / dpr) + "px";
    canvas.style.height = Math.floor(viewport.height / dpr) + "px";
    canvas.style.maxWidth = "100%";
    canvas.dataset.page = pageNum;
    wrapper.style.minHeight = "";
    wrapper.innerHTML = "";
    wrapper.appendChild(canvas);
    wrapper.dataset.rendered = "done";
    page
      .render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise.then(() => {
        applyCanvasThemeFilter(canvas);
      });
  });
}

function getVisiblePage() {
  const main = document.getElementById("main");
  const mainTop = main.getBoundingClientRect().top;
  const wrappers = document
    .getElementById("reader")
    .querySelectorAll(".page-wrapper");
  let closest = 1;
  let minDist = Infinity;
  wrappers.forEach((w) => {
    const dist = Math.abs(w.getBoundingClientRect().top - mainTop);
    if (dist < minDist) {
      minDist = dist;
      closest = parseInt(w.dataset.page);
    }
  });
  return closest || 1;
}

let lastScrollY = 0;
let toolbarHideTimer = null;

function showToolbar() {
  const toolbar = document.getElementById("toolbar");
  const menuBtn = document.getElementById("menuBtn");
  const badge = document.getElementById("userBadge");
  toolbar.classList.remove("toolbar-hidden");
  menuBtn.classList.remove("toolbar-hidden");
  if (badge) badge.classList.add("badge-hidden");
  clearTimeout(toolbarHideTimer);
  toolbarHideTimer = setTimeout(() => {
    toolbar.classList.add("toolbar-hidden");
    menuBtn.classList.add("toolbar-hidden");
    if (badge) badge.classList.remove("badge-hidden");
  }, 3000);
}

document.getElementById("main").addEventListener("click", (e) => {
  if (!e.target.closest("#toolbar")) showToolbar();
});

document.getElementById("main").addEventListener("scroll", () => {
  const main = document.getElementById("main");
  const currentScrollY = main.scrollTop;
  const toolbar = document.getElementById("toolbar");
  const menuBtn = document.getElementById("menuBtn");

  if (currentScrollY > lastScrollY + 8) {
    toolbar.classList.add("toolbar-hidden");
    menuBtn.classList.add("toolbar-hidden");
    clearTimeout(toolbarHideTimer);
  } else if (currentScrollY < lastScrollY - 8) {
    showToolbar();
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

// --- پینچ زوم روی موبایل ---
let pinchStartDist = null;
let pinchStartScale = 1;

document.getElementById("reader").addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length === 2) {
      pinchStartDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      pinchStartScale = currentScale;
    }
  },
  { passive: true },
);

document.getElementById("reader").addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length === 2 && pinchStartDist) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      const newScale = Math.min(
        4,
        Math.max(
          0.5,
          Math.round(((pinchStartScale * dist) / pinchStartDist) * 4) / 4,
        ),
      );
      if (newScale !== currentScale) {
        currentScale = newScale;
        document.getElementById("zoomInfo").textContent =
          Math.round(currentScale * 100) + "%";
      }
    }
  },
  { passive: true },
);

document.getElementById("reader").addEventListener(
  "touchend",
  (e) => {
    if (e.touches.length < 2 && pinchStartDist) {
      const delta = currentScale - pinchStartScale;
      pinchStartDist = null;
      if (scrollMode) {
        // از applyZoom استفاده کن تا scroll ثابت بمونه
        currentScale = pinchStartScale; // برگرد به scale قبلی
        applyZoom(delta); // و با delta اعمال کن
      } else {
        renderPage(currentPage);
      }
    }
  },
  { passive: true },
);
