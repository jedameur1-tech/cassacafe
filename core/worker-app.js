// =====================================================================
// CassaCafe v1.3.6 — Worker Application Shell (Uses Unified ShiftBoard)
// - Offline-resilient morning boot via safe local snapshot cache
// - Tunisia timezone date check (fixes 00:00–01:00 UTC mismatch)
// - Non-blocking silent refresh (keeps UI responsive on slow 4G)
// - Single-pass boot (eliminates duplicate login requests & date race)
// - Debounced invoice draft storage + logout confirmation
// - Full error logging with duplicate prevention (_logged)
// =====================================================================

import {
  createApp,
  ref,
  reactive,
  computed,
  onMounted,
  onUnmounted,
} from "https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.esm-browser.prod.js";
import {
  supabase,
  callRpc,
  getServerTime,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  bidiIsolatePlain,
  formatNotifMiPlain,
  formatNotifDatePlain,
  daysRemaining,
  translateError,
  logAppError,
  logLoginFailure,
} from "./supabase.js?v=1.3.6";
import { convertPurchaseQuantity } from "./finance.js?v=1.3.6";
import { ShiftBoard } from "./shift-board.js?v=1.3.6";

const WORKER_CODE_KEY = "cc_last_worker_code";
const WORKER_SLOT_KEY = "cc_last_worker_slot";
const BOOT_CACHE_PREFIX = "cc_worker_boot_v1_";
const MAX_INVOICE_QTY = 100000;
const AUTO_REFRESH_INTERVAL_MS = 120000;

function getTunisTodayIso() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Tunis",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function isLikelyNetworkError(err) {
  if (!navigator.onLine) return true;
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("network_timeout") ||
    msg.includes("timeout") ||
    msg.includes("abort")
  );
}

function loadSavedWorkerCode() {
  try { return localStorage.getItem(WORKER_CODE_KEY) || ""; } catch { return ""; }
}
function loadSavedWorkerSlot() {
  try {
    const s = localStorage.getItem(WORKER_SLOT_KEY);
    return s === "w2" ? "w2" : "w1";
  } catch {
    return "w1";
  }
}
function saveWorkerLoginHint(code, slot) {
  try {
    if (code) localStorage.setItem(WORKER_CODE_KEY, String(code).trim().toLowerCase());
    if (slot === "w1" || slot === "w2") localStorage.setItem(WORKER_SLOT_KEY, slot);
  } catch { /* ignore */ }
}

function normalizeWorkerCodeInput(val) {
  return String(val || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 12);
}

function normalizePinInput(val) {
  return String(val || "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "")
    .slice(0, 8);
}

createApp({
  components: { ShiftBoard },
  setup() {
    const booting = ref(true);
    const busy = ref(false);
    const refreshing = ref(false);
    const isOnline = ref(navigator.onLine);
    const member = ref(null);
    const cafe = ref(null);
    const serverDateStr = ref(getTunisTodayIso());
    const serverEpochMs = ref(Date.now());
    let currentAuthUserId = "";

    const loginForm = reactive({
      code: loadSavedWorkerCode(),
      slot: loadSavedWorkerSlot(),
      pin: "",
    });
    const showPin = ref(false);
    const setupName = ref("");

    const activeTab = ref("daily"); // 'daily' | 'invoices' | 'account'
    const shiftBoardRef = ref(null);

    const products = ref([]);
    const stockItems = ref([]);
    const reopenedShifts = ref([]);
    const notifications = ref([]);
    const todayInvoices = ref([]);

    const invStep = ref(1);
    const invSelectedStockId = ref("");
    const invQtyInputText = ref("");
    const invDraftItems = ref([]);
    const invSupplierName = ref("");
    const invPaymentSource = ref("worker_cash");
    const invNote = ref("");
    const invClientTxId = ref("");

    const balanceState = reactive({ loading: false, error: "", data: {} });
    const thankYouInfo = ref(null);

    const uiDialog = reactive({
      open: false,
      title: "",
      message: "",
      confirmText: "تأكيد",
      confirmClass: "btn-primary",
      resolve: null,
    });

    const toast = reactive({ text: "", type: "ok" });
    let toastTimer = null;
    let wakeLockRef = null;
    let lastRefreshAt = 0;
    let invSaveTimer = null;
    let invSavePending = false;
    const navStack = [];

    const notify = (text, type = "ok") => {
      toast.text = text;
      toast.type = type;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.text = ""; }, 4200);
    };

    const recordWorkerError = (screen, err) => {
      const alreadyLogged = Boolean(err && typeof err === "object" && err._logged);
      if (!alreadyLogged) {
        const msg = String(typeof err === "string" ? err : err?.message || err || "Unknown error");
        logAppError({
          cafeId: cafe.value?.id || null,
          role: "worker",
          screen,
          message: msg,
        });
        if (err && typeof err === "object") {
          try { err._logged = true; } catch { /* ignore */ }
        }
      }
      return translateError(err, {
        silentLog: true,
        screen,
        cafeId: cafe.value?.id || null,
      });
    };

    const generateTxId = (prefix) => {
      const rnd = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      return `${prefix}_${rnd}`;
    };

    // ===== كاش محلي آمن للفتح الصباحي دون إنترنت =====
    const bootCacheKey = (uid) => (uid ? `${BOOT_CACHE_PREFIX}${uid}` : "");

    const saveBootCache = (uid = currentAuthUserId) => {
      const k = bootCacheKey(uid);
      if (!k || !member.value?.id || !cafe.value?.id) return;
      try {
        localStorage.setItem(k, JSON.stringify({
          member: member.value,
          cafe: cafe.value,
          products: products.value,
          stockItems: stockItems.value,
          savedAt: Date.now(),
        }));
      } catch { /* ignore quota */ }
    };

    const loadBootCache = (uid) => {
      const k = bootCacheKey(uid);
      if (!k) return null;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (d?.member?.id && d?.cafe?.id) return d;
      } catch { /* ignore */ }
      return null;
    };

    const clearBootCache = (uid = currentAuthUserId) => {
      const k = bootCacheKey(uid);
      if (!k) return;
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    };

    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator && !wakeLockRef && !document.hidden) {
          wakeLockRef = await navigator.wakeLock.request("screen");
          wakeLockRef.addEventListener("release", () => { wakeLockRef = null; });
        }
      } catch { /* ignore */ }
    };

    // ===== إدارة زر الرجوع في الهاتف =====
    const pushHistoryGuard = (rearmed = false) => {
      if (!member.value) return;
      history.pushState(rearmed ? { ccApp: true, guard: true, rearmed: true } : { ccApp: true, guard: true }, "");
    };

    const ensureBackGuard = () => {
      if (!member.value) return;
      const st = history.state;
      if (!st || !st.ccApp || st.sentinel || st.rearmed) {
        history.pushState({ ccApp: true, guard: true }, "");
      }
    };

    const closeUiDialog = (confirmed) => {
      const done = uiDialog.resolve;
      uiDialog.open = false;
      uiDialog.resolve = null;
      if (done) done(Boolean(confirmed));
    };

    const openConfirmDialog = ({ title, message = "", confirmText = "تأكيد", confirmClass = "btn-primary" }) =>
      new Promise((resolve) => {
        if (uiDialog.resolve) closeUiDialog(false);
        uiDialog.open = true;
        uiDialog.title = title;
        uiDialog.message = message;
        uiDialog.confirmText = confirmText;
        uiDialog.confirmClass = confirmClass;
        uiDialog.resolve = resolve;
        pushHistoryGuard();
      });

    const closeTopModal = () => {
      if (uiDialog.open) { closeUiDialog(false); return true; }
      if (thankYouInfo.value) { thankYouInfo.value = null; return true; }
      if (shiftBoardRef.value?.closeTopModal?.()) return true;
      return false;
    };

    const formatCafeTitle = (name) => {
      const clean = String(name || "").trim();
      if (!clean) return "مقهى";
      if (clean.startsWith("مقهى") || clean.startsWith("قهوة")) return clean;
      return `مقهى ${clean}`;
    };

    const cafeDisplayTitle = computed(() => formatCafeTitle(cafe.value?.name));
    const isEditingReopen = computed(() => Boolean(shiftBoardRef.value?.isEditingReopen?.()));

    const headerInfo = computed(() => {
      if (activeTab.value === "invoices") {
        return { title: "فواتير المخزن", sub: `${cafeDisplayTitle.value} • ${serverDateStr.value}` };
      }
      if (activeTab.value === "account") {
        return { title: "حسابي والتسوية", sub: `${member.value?.display_name || ""} • ${cafeDisplayTitle.value}` };
      }
      return {
        title: cafeDisplayTitle.value,
        sub: `${member.value?.display_name || ""} • ${serverDateStr.value}`,
      };
    });

    const formatNotifTime = (isoStr) => {
      if (!isoStr) return "";
      try {
        return new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Tunis",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date(isoStr));
      } catch {
        return String(isoStr).slice(0, 16).replace("T", " ");
      }
    };

    const notifMeta = (kind) => ({
      shift_deleted: { icon: "🗑️", cls: "danger" },
      shift_reopened: { icon: "🔓", cls: "warn" },
      shift_approved: { icon: "✅", cls: "ok" },
      invoice_rejected: { icon: "⚠️", cls: "danger" },
      invoice_reversed: { icon: "🗑️", cls: "danger" },
      worker_settled: { icon: "💰", cls: "ok" },
      wage_updated: { icon: "💵", cls: "info" },
    }[kind] || { icon: "🔔", cls: "info" });

    const shiftTypeLabel = (t) => {
      if (cafe.value?.work_pattern === "worker_owner") {
        return ({ full: "يوم كامل", morning: "نصف يوم", evening: "نصف يوم", half: "نصف يوم" }[t] || t);
      }
      return ({ full: "يوم كامل", morning: "صباحي", evening: "مسائي" }[t] || t);
    };

    const invoiceStatusLabel = (st) => ({ pending: "معلّقة", approved: "معتمدة", rejected: "مرفوضة", reversed: "محذوفة" }[st] || st);

    const hasFeature = (key) => Boolean(cafe.value?.features?.[key]);
    const canUseWorkerInvoices = computed(() =>
      hasFeature("stock") && Boolean(cafe.value?.settings?.worker_invoices_enabled)
    );
    const subDaysLeft = computed(() => daysRemaining(cafe.value?.subscription_until, serverEpochMs.value));
    const canWrite = computed(() => Boolean(cafe.value?.active && subDaysLeft.value > 0));

    const activeStockItems = computed(() => stockItems.value.filter((st) => st.active));
    const baseWorkerWageMi = computed(() => Number(member.value?.default_wage_mi || 0));
    const isFullDoubleWagePattern = computed(() => {
      const pat = cafe.value?.work_pattern;
      return pat === "worker_owner" || pat === "two_workers";
    });

    // ===== حفظ مسوّدة الفواتير محلياً مع debounce =====
    const cancelInvDraftTimer = () => {
      if (invSaveTimer) {
        clearTimeout(invSaveTimer);
        invSaveTimer = null;
      }
      invSavePending = false;
    };

    const invDraftStorageKey = () => {
      if (!cafe.value?.id || !member.value?.id) return "";
      return `cc_worker_inv_draft_${cafe.value.id}_${member.value.id}_v${member.value.session_version || 1}`;
    };

    const removeInvDraftLocal = () => {
      cancelInvDraftTimer();
      const k = invDraftStorageKey();
      if (!k) return;
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    };

    const saveInvDraftLocalNow = () => {
      cancelInvDraftTimer();
      const k = invDraftStorageKey();
      if (!k) return;
      if (!invDraftItems.value.length) {
        removeInvDraftLocal();
        return;
      }
      try {
        localStorage.setItem(k, JSON.stringify({
          invStep: invStep.value,
          invDraftItems: invDraftItems.value,
          invSupplierName: invSupplierName.value,
          invPaymentSource: invPaymentSource.value,
          invNote: invNote.value,
          invClientTxId: invClientTxId.value,
        }));
      } catch { /* ignore */ }
    };

    const saveInvDraftLocal = () => {
      invSavePending = true;
      if (invSaveTimer) clearTimeout(invSaveTimer);
      invSaveTimer = setTimeout(() => saveInvDraftLocalNow(), 350);
    };

    const flushInvDraftLocal = () => {
      if (invSavePending) saveInvDraftLocalNow();
    };

    const loadInvDraftLocal = () => {
      const k = invDraftStorageKey();
      if (!k) return;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (Array.isArray(d?.invDraftItems) && d.invDraftItems.length) {
          invStep.value = d.invStep === 2 ? 2 : 1;
          invDraftItems.value = d.invDraftItems;
          invSupplierName.value = d.invSupplierName || "";
          invPaymentSource.value = d.invPaymentSource === "supplier_credit" ? "supplier_credit" : "worker_cash";
          invNote.value = d.invNote || "";
          invClientTxId.value = d.invClientTxId || generateTxId("inv");
        }
      } catch { /* ignore */ }
    };

    const pruneInvDraftAgainstStock = () => {
      if (!invDraftItems.value.length) return;
      const activeIds = new Set(activeStockItems.value.map((st) => st.id));
      const next = invDraftItems.value.filter((it) => activeIds.has(it.stock_item_id));
      if (next.length !== invDraftItems.value.length) {
        invDraftItems.value = next;
        if (!next.length) invStep.value = 1;
        invClientTxId.value = generateTxId("inv");
        saveInvDraftLocalNow();
      }
    };

    const clearInvoiceDraftFields = () => {
      cancelInvDraftTimer();
      invDraftItems.value = [];
      invStep.value = 1;
      invSupplierName.value = "";
      invPaymentSource.value = "worker_cash";
      invNote.value = "";
      invQtyInputText.value = "";
      invClientTxId.value = generateTxId("inv");
      removeInvDraftLocal();
    };

    const resetInvoiceTxId = () => {
      invClientTxId.value = generateTxId("inv");
      saveInvDraftLocal();
    };

    // ===== إشعارات الإدارة داخل التطبيق =====
    const loadNotifications = async () => {
      if (!member.value || !cafe.value || !navigator.onLine) return;
      try {
        const startIso = member.value.session_started_at || member.value.created_at;
        const { data, error } = await supabase
          .from("worker_notifications")
          .select("*")
          .eq("cafe_id", cafe.value.id)
          .eq("worker_member_id", member.value.id)
          .is("read_at", null)
          .gte("created_at", startIso)
          .order("created_at", { ascending: false })
          .limit(20);
        if (error) throw error;
        notifications.value = data || [];
      } catch (e) {
        recordWorkerError("worker:loadNotifications", e);
      }
    };

    const dismissNotification = async (n) => {
      if (!n?.id) return;
      busy.value = true;
      try {
        await callRpc("mark_worker_notification_read", { p_notification_id: n.id });
        notifications.value = notifications.value.filter((x) => x.id !== n.id);
      } catch (e) {
        notify(recordWorkerError("worker:dismissNotification", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const dismissAllNotifications = async () => {
      busy.value = true;
      try {
        await callRpc("mark_all_worker_notifications_read");
        notifications.value = [];
      } catch (e) {
        notify(recordWorkerError("worker:dismissAllNotifications", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const sendOptionalNtfy = async (title, bodyLines, tags = ["coffee"]) => {
      const topic = String(cafe.value?.settings?.ntfy_topic || "").trim();
      if (!topic || !navigator.onLine) return;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      try {
        await fetch("https://ntfy.sh", {
          method: "POST",
          body: JSON.stringify({
            topic,
            title,
            message: bodyLines.join("\n"),
            priority: 4,
            tags,
          }),
          signal: ctrl.signal,
        });
      } catch { /* ignore */ } finally {
        clearTimeout(timer);
      }
    };

    const openReopenedShift = async (rs) => {
      activeTab.value = "daily";
      navStack.length = 0;
      await shiftBoardRef.value?.loadReopenedShift?.(rs);
    };

    const onShiftSubmitted = async (info) => {
      thankYouInfo.value = { date: info.date, netMi: info.netMi };
      pushHistoryGuard(true);

      sendOptionalNtfy(
        `☕ ${cafeDisplayTitle.value} — يومية ${formatNotifDatePlain(info.date)}`,
        [
          `العامل: ${member.value?.display_name || ""}`,
          `المبيعات: ${formatNotifMiPlain(info.salesMi)}`,
          `المصاريف: ${formatNotifMiPlain(info.expensesMi)}`,
          `الصافي: ${formatNotifMiPlain(info.netMi)}`,
        ],
        ["coffee", "bell"]
      );

      await refreshAll(false);
    };

    const onSessionReset = async () => {
      clearBootCache();
      try { await supabase.auth.signOut(); } finally { clearAllState(); }
    };

    // ===== التنقل وسجل الرجوع =====
    const loadBalance = async () => {
      if (!member.value) return;
      if (!navigator.onLine) {
        balanceState.error = "لا يوجد اتصال بالإنترنت لعرض الذمّة الحالية.";
        return;
      }
      const targetId = member.value.id;
      balanceState.loading = true;
      balanceState.error = "";
      try {
        const res = await callRpc("get_worker_balance", { p_worker_member_id: targetId });
        if (member.value?.id !== targetId) return;
        balanceState.data = res || {};
      } catch (e) {
        if (member.value?.id !== targetId) return;
        balanceState.error = recordWorkerError("worker:loadBalance", e);
      } finally {
        if (member.value?.id === targetId || !member.value) {
          balanceState.loading = false;
        }
      }
    };

    const navigateTab = (tab, step = null) => {
      const nextTab = (tab === "invoices" && !canUseWorkerInvoices.value) ? "daily" : tab;
      const nextStep = nextTab === "invoices" ? (step ?? invStep.value) : 1;
      const sameView = activeTab.value === nextTab && (nextTab !== "invoices" || invStep.value === nextStep);
      if (sameView) return;

      if (nextTab === "daily") {
        navStack.length = 0;
      } else {
        const top = navStack[navStack.length - 1];
        if (top && top.tab === nextTab && top.invStep === nextStep) {
          navStack.pop();
        } else {
          navStack.push({ tab: activeTab.value, invStep: invStep.value });
          if (navStack.length > 20) navStack.shift();
        }
      }

      activeTab.value = nextTab;
      if (nextTab === "invoices") invStep.value = nextStep;
      if (nextTab === "account") loadBalance();
      pushHistoryGuard();
    };

    const openAccountTab = () => navigateTab("account");

    const onPopState = (e) => {
      if (!member.value) return;
      const st = e.state;
      if (!st || !st.guard) pushHistoryGuard(true);

      if (closeTopModal()) return;

      if (activeTab.value === "daily") {
        navStack.length = 0;
        return;
      }

      while (navStack.length) {
        const prev = navStack.pop();
        const targetTab = (prev.tab === "invoices" && !canUseWorkerInvoices.value) ? "daily" : prev.tab;
        const targetStep = targetTab === "invoices"
          ? (prev.invStep === 2 && invDraftItems.value.length ? 2 : 1)
          : 1;
        if (targetTab === activeTab.value && (targetTab !== "invoices" || targetStep === invStep.value)) {
          continue;
        }
        activeTab.value = targetTab;
        if (targetTab === "invoices") invStep.value = targetStep;
        if (targetTab === "account") loadBalance();
        return;
      }

      activeTab.value = "daily";
    };

    // ===== الجلسة والدخول =====
    const clearAllState = () => {
      cancelInvDraftTimer();
      if (uiDialog.resolve) closeUiDialog(false);
      currentAuthUserId = "";
      member.value = null;
      cafe.value = null;
      activeTab.value = "daily";
      setupName.value = "";
      showPin.value = false;
      products.value = [];
      stockItems.value = [];
      reopenedShifts.value = [];
      notifications.value = [];
      todayInvoices.value = [];
      invDraftItems.value = [];
      invStep.value = 1;
      invSelectedStockId.value = "";
      invQtyInputText.value = "";
      invSupplierName.value = "";
      invPaymentSource.value = "worker_cash";
      invNote.value = "";
      invClientTxId.value = "";
      balanceState.loading = false;
      balanceState.error = "";
      balanceState.data = {};
      thankYouInfo.value = null;
      lastRefreshAt = 0;
      navStack.length = 0;
      loginForm.code = loadSavedWorkerCode();
      loginForm.slot = loadSavedWorkerSlot();
      loginForm.pin = "";
    };

    const loadTodayInvoices = async () => {
      if (!cafe.value || !member.value || !canUseWorkerInvoices.value || !navigator.onLine) {
        if (!canUseWorkerInvoices.value) todayInvoices.value = [];
        return;
      }
      try {
        const startIso = member.value.session_started_at || member.value.created_at;
        const { data, error } = await supabase
          .from("stock_invoices")
          .select("*")
          .eq("cafe_id", cafe.value.id)
          .eq("worker_member_id", member.value.id)
          .eq("work_date", serverDateStr.value)
          .gte("created_at", startIso)
          .order("invoice_number", { ascending: false });
        if (error) throw error;
        todayInvoices.value = data || [];
      } catch (e) {
        recordWorkerError("worker:loadTodayInvoices", e);
      }
    };

    // جلب البيانات التشغيلية فقط (دون تكرار cafe_members و cafes)
    const loadOperationalData = async () => {
      if (!member.value || !cafe.value) return;
      if (activeTab.value === "invoices" && !canUseWorkerInvoices.value) {
        activeTab.value = "daily";
        navStack.length = 0;
      }

      const cid = cafe.value.id;
      const stockEnabled = Boolean(cafe.value?.features?.stock);
      const startIso = member.value.session_started_at || member.value.created_at;

      const [pRes, stRes, roRes] = await Promise.all([
        supabase.from("products").select("*").eq("cafe_id", cid).order("sort_order", { ascending: true }).order("name", { ascending: true }),
        stockEnabled
          ? supabase.from("stock_items").select("*").eq("cafe_id", cid).order("sort_order", { ascending: true }).order("name", { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        supabase.from("daily_shifts").select("*").eq("cafe_id", cid).eq("worker_member_id", member.value.id).eq("status", "reopened").gte("created_at", startIso).order("work_date", { ascending: false }),
      ]);

      if (pRes.error) throw pRes.error;
      if (stRes.error) throw stRes.error;
      if (roRes.error) throw roRes.error;

      products.value = pRes.data || [];
      stockItems.value = stRes.data || [];
      reopenedShifts.value = roRes.data || [];

      if (!activeStockItems.value.some((st) => st.id === invSelectedStockId.value)) {
        invSelectedStockId.value = activeStockItems.value[0]?.id || "";
      }
      pruneInvDraftAgainstStock();
      saveBootCache();

      await Promise.all([
        loadNotifications(),
        loadTodayInvoices(),
        shiftBoardRef.value?.refreshTakenSlots?.() || Promise.resolve(),
        activeTab.value === "account" ? loadBalance() : Promise.resolve(),
      ]);

      lastRefreshAt = Date.now();
    };

    const refreshAll = async (showFeedback = false) => {
      if (!member.value || !cafe.value || refreshing.value) return;
      const shouldNotify = showFeedback === true;
      if (!navigator.onLine) {
        if (shouldNotify) notify("الهاتف غير متصل بالإنترنت — تعمل الآن بالنسخة المحلية.", "err");
        return;
      }
      refreshing.value = true;
      try {
        const [t, mRes, cRes] = await Promise.all([
          getServerTime().catch(() => null),
          supabase.from("cafe_members").select("*").eq("id", member.value.id).single(),
          supabase.from("cafes").select("*").eq("id", cafe.value.id).single(),
        ]);

        if (t?.today) {
          serverDateStr.value = t.today;
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        }
        if (mRes.error) throw mRes.error;
        if (!mRes.data?.active) {
          clearBootCache();
          await supabase.auth.signOut();
          clearAllState();
          notify("تم إيقاف حسابك أو تصفير المقعد، أعد تسجيل الدخول.", "err");
          return;
        }
        if (member.value.session_version && mRes.data.session_version !== member.value.session_version) {
          clearBootCache();
          await supabase.auth.signOut();
          clearAllState();
          notify(translateError("SESSION_RESET"), "err");
          return;
        }
        member.value = mRes.data;
        if (cRes.error) throw cRes.error;
        cafe.value = cRes.data;

        await loadOperationalData();
        if (shouldNotify) notify("تم تحديث البيانات بنجاح.");
      } catch (e) {
        if (shouldNotify || !isLikelyNetworkError(e)) {
          notify(recordWorkerError("worker:refreshAll", e), "err");
        }
      } finally {
        refreshing.value = false;
      }
    };

    const hydrateFromBootCache = (uid, cached) => {
      currentAuthUserId = uid;
      serverDateStr.value = getTunisTodayIso();
      serverEpochMs.value = Date.now();
      products.value = Array.isArray(cached.products) ? cached.products : [];
      stockItems.value = Array.isArray(cached.stockItems) ? cached.stockItems : [];
      member.value = cached.member;
      cafe.value = cached.cafe;
      invSelectedStockId.value = activeStockItems.value[0]?.id || "";
      invClientTxId.value = generateTxId("inv");
      loadInvDraftLocal();
      pushHistoryGuard(true);
    };

    const checkSession = async (silent = false) => {
      if (!silent) booting.value = true;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) {
          clearAllState();
          return;
        }
        const uid = session.user.id;
        currentAuthUserId = uid;

        // فتح صباحي بدون إنترنت باستخدام النسخة المحفوظة محلياً
        if (!navigator.onLine) {
          const cached = loadBootCache(uid);
          if (cached) {
            hydrateFromBootCache(uid, cached);
            notify("وضع العمل المحلي (بدون إنترنت) — سجّل ورديتك وأرسلها عند عودة الشبكة.");
            return;
          }
          clearAllState();
          notify("لا يوجد اتصال بالإنترنت لتشغيل الحساب لأول مرة.", "err");
          return;
        }

        const [t, mRes] = await Promise.all([
          getServerTime().catch(() => null),
          supabase
            .from("cafe_members")
            .select("*")
            .eq("user_id", uid)
            .eq("role", "worker")
            .eq("active", true)
            .maybeSingle(),
        ]);

        if (mRes.error) throw mRes.error;

        if (!mRes.data) {
          const triedEmail = session.user.email || "";
          const triedCode = String(loginForm.code || "").trim().toLowerCase();
          clearBootCache(uid);
          await supabase.auth.signOut();
          clearAllState();
          logLoginFailure({
            role: "worker",
            identifier: triedEmail || "حساب غير نشط",
            cafeCode: triedCode,
            email: triedEmail,
            reason: "حساب غير نشط أو ليس حساب عامل",
          });
          notify("هذا الحساب ليس حساب عامل نشط أو تم إيقافه، راجع المالك.", "err");
          return;
        }

        const { data: cRow, error: cErr } = await supabase
          .from("cafes")
          .select("*")
          .eq("id", mRes.data.cafe_id)
          .single();
        if (cErr) throw cErr;

        // ضبط تاريخ الخادم قبل تركيب مكوّن ShiftBoard لمنع سباق المسوّدة
        if (t?.today) {
          serverDateStr.value = t.today;
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        } else {
          serverDateStr.value = getTunisTodayIso();
          serverEpochMs.value = Date.now();
        }

        member.value = mRes.data;
        cafe.value = cRow;
        saveWorkerLoginHint(cRow?.code, mRes.data?.slot);
        pushHistoryGuard(true);

        invClientTxId.value = generateTxId("inv");
        loadInvDraftLocal();

        await loadOperationalData();
      } catch (e) {
        if (currentAuthUserId && isLikelyNetworkError(e)) {
          const cached = loadBootCache(currentAuthUserId);
          if (cached) {
            hydrateFromBootCache(currentAuthUserId, cached);
            notify("الشبكة ضعيفة — تم الفتح بالنسخة المحلية المحفوظة.");
            return;
          }
        }
        notify(recordWorkerError("worker:checkSession", e), "err");
      } finally {
        if (!silent) booting.value = false;
      }
    };

    const loginWorker = async () => {
      if (!navigator.onLine) {
        return notify("لا يوجد اتصال بالإنترنت لتسجيل الدخول.", "err");
      }
      const code = normalizeWorkerCodeInput(loginForm.code);
      const slot = loginForm.slot === "w2" ? "w2" : "w1";
      const pin = normalizePinInput(loginForm.pin);
      loginForm.code = code;
      loginForm.pin = pin;

      if (!/^[a-z0-9_-]{3,12}$/.test(code)) {
        logLoginFailure({
          role: "worker",
          identifier: `${slot} / ${code || "رمز فارغ"}`,
          cafeCode: code,
          reason: "صيغة رمز المقهى غير صالحة (حروف عربية أو فراغات أو طول خاطئ)",
        });
        return notify(translateError("INVALID_CODE"), "err");
      }

      if (!/^\d{6,8}$/.test(pin)) {
        logLoginFailure({
          role: "worker",
          identifier: `${slot}.${code}`,
          cafeCode: code,
          reason: `صيغة أو طول رمز PIN غير صالح (${pin.length} خانات)`,
        });
        return notify("رمز PIN يجب أن يتكوّن من 6 إلى 8 أرقام فقط دون فراغات.", "err");
      }

      busy.value = true;
      try {
        const email = `${slot}.${code}@worker.cassacafe.app`;
        const password = `ccpin_${pin}`;
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        saveWorkerLoginHint(code, slot);
        loginForm.pin = "";
        showPin.value = false;
        await checkSession(true);
      } catch (e) {
        logLoginFailure({
          role: "worker",
          identifier: `${slot}.${code}`,
          cafeCode: code,
          reason: e?.message || "Invalid login credentials",
        });
        notify(translateError(e, { silentLog: true }), "err");
      } finally {
        busy.value = false;
      }
    };

    const completeSetup = async () => {
      if (setupName.value.length < 2) return notify(translateError("INVALID_NAME"), "err");
      busy.value = true;
      try {
        await callRpc("complete_worker_setup", { p_display_name: setupName.value });
        setupName.value = "";
        notify("تم حفظ اسمك بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(recordWorkerError("worker:completeSetup", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const requestLogout = async () => {
      const ok = await openConfirmDialog({
        title: "تسجيل الخروج",
        message: "هل تريد الخروج من حساب العامل الآن؟ ستحتاج لرمز PIN للدخول مجدداً.",
        confirmText: "نعم، خروج",
        confirmClass: "btn-danger",
      });
      if (!ok) return;
      busy.value = true;
      try {
        clearBootCache();
        await supabase.auth.signOut();
      } finally {
        clearAllState();
        busy.value = false;
      }
    };

    // ===== فواتير المخزن (مرحلتان) =====
    const currentInvStockItem = computed(() =>
      activeStockItems.value.find((st) => st.id === invSelectedStockId.value) || activeStockItems.value[0] || null
    );
    const draftItemByStockId = (id) => invDraftItems.value.find((it) => it.stock_item_id === id);

    const invQtyPreview = computed(() => {
      const st = currentInvStockItem.value;
      const entered = inputToMi(invQtyInputText.value);
      if (!st || entered <= 0) return { units: 0, isDirectGrams: false };
      return convertPurchaseQuantity(st, entered, false);
    });

    const invTotalCostMi = computed(() =>
      invDraftItems.value.reduce((a, it) => a + inputToMi(it.costText), 0)
    );

    const bumpInvQty = (delta) => {
      const next = Math.max(0, Math.min(MAX_INVOICE_QTY, inputToMi(invQtyInputText.value) + delta));
      invQtyInputText.value = next > 0 ? formatMi(next) : "";
    };

    const pushInvoiceQtyIfTyped = () => {
      const st = currentInvStockItem.value;
      const entered = inputToMi(invQtyInputText.value);
      if (!st || entered <= 0) return false;
      if (entered > MAX_INVOICE_QTY) {
        notify(`الكمية القصوى المسموحة هي ${formatMi(MAX_INVOICE_QTY)}.`, "err");
        return false;
      }
      const conv = convertPurchaseQuantity(st, entered, false);
      if (conv.units <= 0) return false;
      const estCost = Number(st.unit_cost_mi || 0) > 0 ? formatMi(conv.units * Number(st.unit_cost_mi)) : "";
      const obj = {
        stock_item_id: st.id,
        name: st.name,
        baseUnit: st.unit,
        enteredQty: entered,
        by_unit: conv.isDirectGrams,
        pack_qty: conv.isDirectGrams ? conv.units : entered,
        unitLabel: conv.isDirectGrams ? st.unit : (st.pack_label || st.unit),
        convertedUnits: conv.units,
        costText: estCost,
      };
      const idx = invDraftItems.value.findIndex((x) => x.stock_item_id === st.id);
      if (idx !== -1) invDraftItems.value[idx] = obj;
      else invDraftItems.value.push(obj);
      invQtyInputText.value = "";
      resetInvoiceTxId();
      return true;
    };

    const selectInvoiceStockItem = (id) => {
      pushInvoiceQtyIfTyped();
      invSelectedStockId.value = id;
    };

    const addInvoiceDraftItem = () => {
      if (!pushInvoiceQtyIfTyped()) return notify("أدخل الكمية أولاً.", "err");
      notify("✓ تمت إضافة المادة للفاتورة.");
    };

    const removeInvoiceDraftItem = (idx) => {
      invDraftItems.value.splice(idx, 1);
      resetInvoiceTxId();
      if (!invDraftItems.value.length) invStep.value = 1;
    };

    const goToInvoiceStep2 = () => {
      pushInvoiceQtyIfTyped();
      if (!invDraftItems.value.length) return notify("أضف مادة واحدة على الأقل أولاً.", "err");
      navigateTab("invoices", 2);
      saveInvDraftLocalNow();
    };

    const requestClearInvoiceDraft = async () => {
      const ok = await openConfirmDialog({
        title: "مسح مسوّدة الفاتورة",
        message: "هل تريد مسح جميع المواد المضافة في مسوّدة الفاتورة الحالية؟",
        confirmText: "مسح المسوّدة",
        confirmClass: "btn-danger",
      });
      if (!ok) return;
      clearInvoiceDraftFields();
    };

    const submitWorkerInvoice = async () => {
      if (!canUseWorkerInvoices.value) return notify("ميزة الفواتير غير مفعّلة للعمال.", "err");
      if (!navigator.onLine) return notify("الهاتف غير متصل بالإنترنت — مسوّدة الفاتورة محفوظة.", "err");
      if (!invDraftItems.value.length) return notify(translateError("EMPTY_INVOICE"), "err");
      for (const it of invDraftItems.value) {
        if (inputToMi(it.costText) <= 0) {
          return notify(`أدخل مبلغ مادة «${it.name}» بالمليم.`, "err");
        }
      }

      if (!invClientTxId.value) invClientTxId.value = generateTxId("inv");
      saveInvDraftLocalNow();

      const itemsPayload = invDraftItems.value.map((it) => ({
        stock_item_id: it.stock_item_id,
        pack_qty: Math.round(Number(it.pack_qty)),
        by_unit: Boolean(it.by_unit),
        line_cost_mi: inputToMi(it.costText),
      }));
      const supplier = invSupplierName.value.trim() || "مزوّد";
      const totalAmt = invTotalCostMi.value;

      busy.value = true;
      try {
        await callRpc("submit_stock_invoice", {
          p_client_tx_id: invClientTxId.value,
          p_work_date: serverDateStr.value,
          p_supplier_name: supplier,
          p_payment_source: invPaymentSource.value,
          p_items: itemsPayload,
          p_note: invNote.value,
          p_session_version: member.value.session_version ?? null,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: null,
          p_auto_approve: false,
        });

        clearInvoiceDraftFields();
        notify("✓ تم إرسال فاتورة المخزن للإدارة بنجاح.");

        sendOptionalNtfy(
          `🧾 ${cafeDisplayTitle.value} — فاتورة مخزن (${formatNotifDatePlain(serverDateStr.value)})`,
          [
            `العامل: ${member.value.display_name}`,
            `المزوّد: ${supplier}`,
            `المبلغ: ${formatNotifMiPlain(totalAmt)}`,
            `المواد: ${bidiIsolatePlain(itemsPayload.length)}`,
          ],
          ["receipt", "bell"]
        );

        await refreshAll(false);
      } catch (e) {
        if (String(e?.message || "").includes("SESSION_RESET")) {
          await onSessionReset();
        }
        notify(recordWorkerError("worker:submitInvoice", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const maybeAutoRefresh = () => {
      if (!member.value || !cafe.value || !navigator.onLine || refreshing.value) return;
      const elapsed = Date.now() - lastRefreshAt;
      const tunisToday = getTunisTodayIso();
      if (elapsed >= AUTO_REFRESH_INTERVAL_MS || serverDateStr.value !== tunisToday) {
        refreshAll(false);
      } else {
        loadNotifications();
      }
    };

    const onOnline = () => {
      isOnline.value = true;
      maybeAutoRefresh();
    };
    const onOffline = () => { isOnline.value = false; };
    const onVisChange = () => {
      if (!document.hidden) {
        requestWakeLock();
        maybeAutoRefresh();
      }
    };

    onMounted(() => {
      history.replaceState({ ccApp: true, sentinel: true }, "");
      window.addEventListener("popstate", onPopState);
      window.addEventListener("pagehide", flushInvDraftLocal);
      document.addEventListener("click", ensureBackGuard, { passive: true });
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      document.addEventListener("visibilitychange", onVisChange);
      document.addEventListener("click", requestWakeLock, { passive: true });
      checkSession(false);
    });

    onUnmounted(() => {
      flushInvDraftLocal();
      clearTimeout(toastTimer);
      try { wakeLockRef?.release?.(); } catch { /* ignore */ }
      wakeLockRef = null;
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pagehide", flushInvDraftLocal);
      document.removeEventListener("click", ensureBackGuard);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisChange);
      document.removeEventListener("click", requestWakeLock);
    });

    return {
      booting, busy, refreshing, isOnline, member, cafe, cafeDisplayTitle, headerInfo, serverDateStr,
      loginForm, showPin, setupName, normalizeWorkerCodeInput, normalizePinInput,
      activeTab, shiftBoardRef, isEditingReopen,
      products, stockItems, activeStockItems,
      reopenedShifts, notifications, notifMeta, formatNotifTime, dismissNotification, dismissAllNotifications,
      todayInvoices, baseWorkerWageMi, isFullDoubleWagePattern,
      invStep, invSelectedStockId, currentInvStockItem, invQtyInputText, invQtyPreview,
      invDraftItems, invSupplierName, invPaymentSource, invNote, invTotalCostMi,
      balanceState, thankYouInfo, uiDialog, closeUiDialog, toast, notify, pushHistoryGuard,
      canWrite, canUseWorkerInvoices,
      formatMi, inputToMi, formatSpacedIntInput, shiftTypeLabel, invoiceStatusLabel, draftItemByStockId,
      loginWorker, completeSetup, requestLogout, refreshAll, navigateTab, openAccountTab,
      openReopenedShift, onShiftSubmitted, onSessionReset,
      selectInvoiceStockItem, bumpInvQty, addInvoiceDraftItem, removeInvoiceDraftItem,
      goToInvoiceStep2, requestClearInvoiceDraft, submitWorkerInvoice,
      loadBalance, resetInvoiceTxId, saveInvDraftLocal,
    };
  },
}).mount("#app");
