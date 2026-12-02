// =====================================================================
// Cross-Browser PWA Helper v1.3.6 (SW + Role-Aware Smart Install UI)
// Supports: Chrome, Edge, Samsung, Brave, Opera, Safari (iOS), Firefox
// =====================================================================
(function () {
  "use strict";

  const pathLower = (window.location.pathname || "").toLowerCase();
  const pageRole = pathLower.includes("owner")
    ? "owner"
    : pathLower.includes("worker")
      ? "worker"
      : "app";

  const APP_NAME =
    pageRole === "owner"
      ? "تطبيق المالك"
      : pageRole === "worker"
        ? "تطبيق العامل"
        : "إدارة المقهى";

  const DISMISS_KEY = `cc_pwa_install_dismissed_at_${pageRole}`;
  const INSTALLED_KEY = `cc_pwa_installed_${pageRole}`;
  const DISMISS_DAYS = 3;

  // 1. تسجيل Service Worker مع منع كاش HTTP على ملف sw.js
  if ("serviceWorker" in navigator) {
    const registerSw = () => {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .catch(() => {});
    };
    if (document.readyState === "complete") registerSw();
    else window.addEventListener("load", registerSw, { once: true });
  }

  // 2. فحص حالة التشغيل والبيئة
  const ua = navigator.userAgent || "";

  function isStandalone() {
    return (
      (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true ||
      document.referrer.indexOf("android-app://") === 0
    );
  }

  function isDismissedRecently() {
    try {
      const raw = localStorage.getItem(DISMISS_KEY);
      if (!raw) return false;
      const elapsed = Date.now() - Number(raw);
      return Number.isFinite(elapsed) && elapsed < DISMISS_DAYS * 86400000;
    } catch {
      return false;
    }
  }

  function isMarkedInstalled() {
    try {
      return localStorage.getItem(INSTALLED_KEY) === "1";
    } catch {
      return false;
    }
  }

  function markDismissed() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch { /* ignore */ }
  }

  function markInstalled() {
    try {
      localStorage.setItem(INSTALLED_KEY, "1");
    } catch { /* ignore */ }
  }

  function clearInstalledMark() {
    try {
      localStorage.removeItem(INSTALLED_KEY);
    } catch { /* ignore */ }
  }

  if (isStandalone()) return;

  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isEdgeAndroid = isAndroid && /EdgA\//i.test(ua);
  const isFirefoxAndroid = isAndroid && /Firefox\//i.test(ua);
  const isInAppBrowser = /FBAN|FBAV|Instagram|Messenger|Line\/|Snapchat|TikTok/i.test(ua);

  let deferredPrompt = null;
  let bannerEl = null;
  let modalEl = null;

  // 3. حقن تنسيقات شريط التثبيت (مستقلة عن ملف styles.css)
  function injectStyles() {
    if (document.getElementById("cc-pwa-styles")) return;
    const style = document.createElement("style");
    style.id = "cc-pwa-styles";
    style.textContent = `
      .cc-pwa-bar {
        position: fixed;
        left: 12px;
        right: 12px;
        bottom: calc(14px + env(safe-area-inset-bottom));
        max-width: 440px;
        margin: 0 auto;
        z-index: 95;
        background: #ffffff;
        border: 1.5px solid #99f6e4;
        border-radius: 14px;
        padding: 10px 12px;
        box-shadow: 0 10px 26px rgba(15, 118, 110, 0.18);
        display: flex;
        align-items: center;
        gap: 10px;
        direction: rtl;
        font-family: "Cairo", system-ui, -apple-system, sans-serif;
      }
      .cc-pwa-bar.has-nav {
        bottom: calc(74px + env(safe-area-inset-bottom));
      }
      .cc-pwa-ico {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        flex-shrink: 0;
      }
      .cc-pwa-txt {
        flex: 1;
        min-width: 0;
      }
      .cc-pwa-title {
        font-size: 0.86rem;
        font-weight: 800;
        color: #111827;
        line-height: 1.3;
      }
      .cc-pwa-sub {
        font-size: 0.74rem;
        color: #4b5563;
        line-height: 1.35;
        margin-top: 2px;
      }
      .cc-pwa-act {
        border: none;
        background: #0f766e;
        color: #ffffff;
        font-family: inherit;
        font-size: 0.78rem;
        font-weight: 700;
        padding: 8px 11px;
        border-radius: 10px;
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .cc-pwa-close {
        border: none;
        background: transparent;
        color: #6b7280;
        font-size: 1.1rem;
        line-height: 1;
        padding: 4px;
        cursor: pointer;
        flex-shrink: 0;
      }
      .cc-pwa-backdrop {
        position: fixed;
        inset: 0;
        z-index: 100;
        background: rgba(17, 24, 39, 0.55);
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 12px;
        direction: rtl;
        font-family: "Cairo", system-ui, -apple-system, sans-serif;
      }
      .cc-pwa-modal {
        width: 100%;
        max-width: 440px;
        background: #ffffff;
        border-radius: 18px;
        padding: 16px;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.22);
      }
      .cc-pwa-modal h3 {
        margin: 0 0 8px;
        font-size: 1rem;
        color: #0a544e;
      }
      .cc-pwa-steps {
        margin: 0 0 14px;
        padding-right: 18px;
        font-size: 0.85rem;
        line-height: 1.75;
        color: #1f2937;
      }
      .cc-pwa-modal-btn {
        width: 100%;
        border: none;
        background: #0f766e;
        color: #ffffff;
        font-family: inherit;
        font-size: 0.9rem;
        font-weight: 700;
        padding: 11px;
        border-radius: 11px;
        cursor: pointer;
      }
    `;
    document.head.appendChild(style);
  }

  function updateBannerPosition() {
    if (!bannerEl) return;
    bannerEl.classList.toggle("has-nav", Boolean(document.querySelector(".cc-bottom-nav")));
  }

  function removeBanner() {
    if (bannerEl) {
      bannerEl.remove();
      bannerEl = null;
    }
  }

  function removeModal() {
    if (modalEl) {
      modalEl.remove();
      modalEl = null;
    }
  }

  function openGuideModal(title, steps) {
    removeModal();
    injectStyles();

    const backdrop = document.createElement("div");
    backdrop.className = "cc-pwa-backdrop";
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) removeModal();
    });

    const box = document.createElement("div");
    box.className = "cc-pwa-modal";

    const h3 = document.createElement("h3");
    h3.textContent = title;
    box.appendChild(h3);

    const ol = document.createElement("ol");
    ol.className = "cc-pwa-steps";
    for (const stepText of steps) {
      const li = document.createElement("li");
      li.textContent = stepText;
      ol.appendChild(li);
    }
    box.appendChild(ol);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cc-pwa-modal-btn";
    btn.textContent = "فهمت";
    btn.addEventListener("click", removeModal);
    box.appendChild(btn);

    backdrop.appendChild(box);
    document.body.appendChild(backdrop);
    modalEl = backdrop;
  }

  function showBanner({ title, sub, buttonText, onAction }) {
    if (isStandalone() || isDismissedRecently()) return;
    removeBanner();
    injectStyles();

    const bar = document.createElement("div");
    bar.className = "cc-pwa-bar";

    const img = document.createElement("img");
    img.src = "./icon-192.png";
    img.alt = APP_NAME;
    img.className = "cc-pwa-ico";
    bar.appendChild(img);

    const txt = document.createElement("div");
    txt.className = "cc-pwa-txt";
    const tEl = document.createElement("div");
    tEl.className = "cc-pwa-title";
    tEl.textContent = title;
    const sEl = document.createElement("div");
    sEl.className = "cc-pwa-sub";
    sEl.textContent = sub;
    txt.appendChild(tEl);
    txt.appendChild(sEl);
    bar.appendChild(txt);

    const actBtn = document.createElement("button");
    actBtn.type = "button";
    actBtn.className = "cc-pwa-act";
    actBtn.textContent = buttonText;
    actBtn.addEventListener("click", onAction);
    bar.appendChild(actBtn);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cc-pwa-close";
    closeBtn.setAttribute("aria-label", "إغلاق");
    closeBtn.textContent = "✕";
    closeBtn.addEventListener("click", () => {
      markDismissed();
      removeBanner();
    });
    bar.appendChild(closeBtn);

    document.body.appendChild(bar);
    bannerEl = bar;
    updateBannerPosition();
    setTimeout(updateBannerPosition, 1200);
    setTimeout(updateBannerPosition, 3000);
  }

  // 4. التقاط حدث التثبيت الرسمي (Chrome / Edge / Samsung / Opera / Brave)
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    clearInstalledMark();
    deferredPrompt = e;

    showBanner({
      title: `تثبيت ${APP_NAME}`,
      sub: "يعمل بملء الشاشة وبأيقونة مستقلة على هاتفك.",
      buttonText: "تثبيت",
      onAction: async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        try {
          const choice = await deferredPrompt.userChoice;
          if (choice && choice.outcome === "accepted") {
            markInstalled();
          }
        } catch { /* ignore */ }
        deferredPrompt = null;
        removeBanner();
      },
    });
  });

  window.addEventListener("appinstalled", () => {
    markInstalled();
    deferredPrompt = null;
    removeBanner();
    removeModal();
  });

  // 5. توجيه ذكي للمتصفّحات التي لا تُطلق حدث التثبيت التلقائي
  window.addEventListener("load", () => {
    setTimeout(() => {
      if (deferredPrompt || isStandalone() || isMarkedInstalled() || isDismissedRecently()) return;

      if (isInAppBrowser) {
        showBanner({
          title: `لتثبيت ${APP_NAME} على هاتفك`,
          sub: "افتح الرابط في Chrome أو Safari أولاً.",
          buttonText: "الطريقة",
          onAction: () => {
            openGuideModal("افتح التطبيق في المتصفّح الخارجي", [
              "اضغط على النقاط الثلاث (⋮) أو (•••) في أعلى الشاشة.",
              "اختر «فتح في المتصفّح» (Chrome أو Safari).",
              "بعد الفتح في المتصفّح سيظهر لك زر «تثبيت» مباشرةً.",
            ]);
          },
        });
        return;
      }

      if (isIOS) {
        showBanner({
          title: `تثبيت ${APP_NAME} على الآيفون`,
          sub: "أضفه إلى الشاشة الرئيسية في خطوتين.",
          buttonText: "الطريقة",
          onAction: () => {
            openGuideModal(`تثبيت ${APP_NAME} على iPhone`, [
              "تأكّد من فتح الرابط في متصفّح Safari.",
              "اضغط على زر المشاركة (⬆️) في أسفل الشاشة.",
              "اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen) ثم اضغط «إضافة».",
            ]);
          },
        });
        return;
      }

      if (isEdgeAndroid) {
        showBanner({
          title: `تثبيت ${APP_NAME} من Edge`,
          sub: "أضف التطبيق إلى شاشة هاتفك بملء الشاشة.",
          buttonText: "الطريقة",
          onAction: () => {
            openGuideModal("تثبيت التطبيق في Microsoft Edge", [
              "اضغط على قائمة الخطوط الثلاثة (☰) في أسفل الشاشة.",
              "اسحب لوحة الأيقونات واختر «إضافة إلى الهاتف» (Add to phone).",
              `اضغط «تثبيت» (Install) لتظهر أيقونة ${APP_NAME} على شاشتك.`,
            ]);
          },
        });
        return;
      }

      if (isFirefoxAndroid) {
        showBanner({
          title: `تثبيت ${APP_NAME} من Firefox`,
          sub: "أضفه كتطبيق مستقل على هاتفك.",
          buttonText: "الطريقة",
          onAction: () => {
            openGuideModal("تثبيت التطبيق في Firefox", [
              "اضغط على قائمة النقاط الثلاث (⋮) في شريط المتصفّح.",
              "اختر «تثبيت» (Install) ثم أكّد الإضافة.",
            ]);
          },
        });
      }
    }, 2500);
  });
})();
