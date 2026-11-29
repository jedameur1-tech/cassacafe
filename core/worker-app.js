// =====================================================================
// CassaCafe v1.3.2 — Worker Application Module
// =====================================================================

import {
  createApp,
  ref,
  reactive,
  computed,
  nextTick,
  onMounted,
  onUnmounted,
} from "https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.esm-browser.prod.js";
import {
  supabase,
  callRpc,
  getServerTime,
  getServerNowMs,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  bidiIsolatePlain,
  formatNotifMiPlain,
  formatNotifDatePlain,
  daysRemaining,
  translateError,
  logAppError,
} from "./supabase.js?v=1.3.2";
import {
  CONSUMABLE_QUICK_TAGS,
  convertPurchaseQuantity,
  classifyShiftCountProducts,
  normalizeCafeWorkSettings,
  getCoffeeConfig,
  computeCoffeeWeightSummary,
} from "./finance.js?v=1.3.2";

createApp({
  setup() {
    const QUICK_EXP_BUMPS = [1000, 2000, 5000, 10000, 20000];
    const TUNISIA_DAYS_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    const TUNISIA_MONTHS_AR = [
      "جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان",
      "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
    ];

    const formatWorkDateAr = (iso) => {
      const parts = String(iso || "").trim().split("-").map(Number);
      if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso || "—";
      const [y, m, d] = parts;
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (Number.isNaN(dt.getTime())) return iso;
      return `${TUNISIA_DAYS_AR[dt.getUTCDay()]} ${d} ${TUNISIA_MONTHS_AR[m - 1] || m} ${y}`;
    };

    const booting = ref(true);
    const busy = ref(false);
    const refreshing = ref(false);
    const isOnline = ref(navigator.onLine);
    const member = ref(null);
    const cafe = ref(null);
    const serverDateStr = ref(new Date().toISOString().slice(0, 10));
    const serverEpochMs = ref(Date.now());

    const loginForm = reactive({ code: "", slot: "w1", pin: "" });
    const setupName = ref("");

    const activeTab = ref("daily"); // 'daily' | 'invoices' | 'account'
    const salesEntryMode = ref("shift_count"); // 'shift_count' | 'direct'
    const workDate = ref(serverDateStr.value);
    const shiftType = ref("full");
    const takenSlots = ref([]);
    const reopenShiftId = ref(null);
    const reopenWageMi = ref(null);
    const shiftClientTxId = ref("");
    const shiftNote = ref("");

    const products = ref([]);
    const stockItems = ref([]);
    const reopenedShifts = ref([]);
    const notifications = ref([]);
    const todayInvoices = ref([]);
    const todayInvoiceItems = ref([]);

    const qtyByProduct = reactive({});
    const oldPriceByProduct = reactive({});
    const expenses = ref([]);
    const unclassifiedExpText = ref("");

    const handoverState = reactive({
      lockedOpening: false,
      startedAt: "",
      opening: {},
      closing: {},
      refills: {}, // { [productId]: [{ qty, time }] }
      coffeeOpening: "",
      coffeeClosing: "",
      coffeeRefills: [], // [{ qty, time }]
    });

    const invStep = ref(1);
    const invSelectedStockId = ref("");
    const invQtyInputText = ref("");
    const invDraftItems = ref([]);
    const invSupplierName = ref("");
    const invPaymentSource = ref("worker_cash");
    const invNote = ref("");
    const invClientTxId = ref("");

    const saleInputRef = ref(null);
    const saleModal = reactive({ product: null, qtyText: "" });

    const refillInputRef = ref(null);
    const refillModal = reactive({
      open: false,
      targetType: "item", // 'coffee' | 'item'
      productId: "",
      title: "",
      unit: "",
      quickBumps: [1, 6, 12, 24],
      qtyText: "",
    });

    const dailyExpModal = reactive({ open: false, selectedTag: CONSUMABLE_QUICK_TAGS[0], amountText: "" });
    const closeModalOpen = ref(false);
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

    // ===== إدارة زر الرجوع في الهاتف =====
    const navStack = [];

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
      if (closeModalOpen.value) {
        if (!busy.value) closeModalOpen.value = false;
        return true;
      }
      if (refillModal.open) { refillModal.open = false; return true; }
      if (dailyExpModal.open) { closeDailyExpenseModal(); return true; }
      if (saleModal.product) { saleModal.product = null; return true; }
      return false;
    };

    const toast = reactive({ text: "", type: "ok" });
    let toastTimer = null;
    let wakeLockRef = null;
    let audioCtx = null;

    const notify = (text, type = "ok") => {
      toast.text = text;
      toast.type = type;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.text = ""; }, 4200);
    };

    const playTone = (success = true) => {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        if (!audioCtx || audioCtx.state === "closed") audioCtx = new Ctx();
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(success ? 880 : 520, audioCtx.currentTime);
        gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.16);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(); osc.stop(audioCtx.currentTime + 0.17);
        if (navigator.vibrate) navigator.vibrate(success ? [45, 30, 60] : [50]);
      } catch { /* ignore */ }
    };

    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator && !wakeLockRef && !document.hidden) {
          wakeLockRef = await navigator.wakeLock.request("screen");
          wakeLockRef.addEventListener("release", () => { wakeLockRef = null; });
        }
      } catch { /* ignore */ }
    };

    const generateTxId = (prefix) => {
      const rnd = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      return `${prefix}_${rnd}`;
    };

    const formatCafeTitle = (name) => {
      const clean = String(name || "").trim();
      if (!clean) return "مقهى";
      if (clean.startsWith("مقهى") || clean.startsWith("قهوة")) return clean;
      return `مقهى ${clean}`;
    };

    const cafeDisplayTitle = computed(() => formatCafeTitle(cafe.value?.name));

    const headerInfo = computed(() => {
      if (activeTab.value === "invoices") {
        return { title: "فواتير المخزن", sub: `${cafeDisplayTitle.value} • ${workDate.value}` };
      }
      if (activeTab.value === "account") {
        return { title: "حسابي والتسوية", sub: `${member.value?.display_name || ""} • ${cafeDisplayTitle.value}` };
      }
      return {
        title: cafeDisplayTitle.value,
        sub: `${member.value?.display_name || ""} • ${workDate.value}`,
      };
    });

    const currentTimeHHMM = () => {
      try {
        return new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Tunis",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date(getServerNowMs()));
      } catch {
        return new Date().toTimeString().slice(0, 5);
      }
    };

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
      invoice_reversed: { icon: "↩️", cls: "danger" },
      worker_settled: { icon: "💰", cls: "ok" },
      wage_updated: { icon: "💵", cls: "info" },
    }[kind] || { icon: "🔔", cls: "info" });

    const hasFeature = (key) => Boolean(cafe.value?.features?.[key]);
    const canUseWorkerInvoices = computed(() =>
      hasFeature("stock") && Boolean(cafe.value?.settings?.worker_invoices_enabled)
    );
    const subDaysLeft = computed(() => daysRemaining(cafe.value?.subscription_until, serverEpochMs.value));
    const canWrite = computed(() => Boolean(cafe.value?.active && subDaysLeft.value > 0));

    // ===== إعدادات طريقة العمل والتكيّف التلقائي =====
    const workSettings = computed(() => normalizeCafeWorkSettings(cafe.value));
    const isShiftAllocation = computed(() => workSettings.value.handoverScope === "shift_allocation");
    const coffeeConfig = computed(() => getCoffeeConfig(cafe.value, products.value, stockItems.value));

    const activeProducts = computed(() => products.value.filter((p) => p.active));
    const activeStockItems = computed(() => stockItems.value.filter((st) => st.active));

    const shiftCountSplit = computed(() =>
      classifyShiftCountProducts(products.value, stockItems.value, cafe.value)
    );

    const hasHandoverCapability = computed(() =>
      hasFeature("stock") && (coffeeConfig.value.active || shiftCountSplit.value.countable.length > 0)
    );

    const canToggleEntryMode = computed(() =>
      workSettings.value.salesEntryMode === "both" && hasHandoverCapability.value
    );

    const effectiveSalesEntryMode = computed(() => {
      if (!hasHandoverCapability.value) return "direct";
      if (workSettings.value.salesEntryMode === "direct") return "direct";
      if (workSettings.value.salesEntryMode === "shift_count") return "shift_count";
      return salesEntryMode.value === "shift_count" ? "shift_count" : "direct";
    });

    const baseWorkerWageMi = computed(() => Number(member.value?.default_wage_mi || 0));
    const isFullDoubleWagePattern = computed(() => {
      const pat = cafe.value?.work_pattern;
      return pat === "worker_owner" || pat === "two_workers";
    });
    const workerWageMi = computed(() => {
      if (reopenShiftId.value && reopenWageMi.value !== null) {
        return Number(reopenWageMi.value);
      }
      if (isFullDoubleWagePattern.value && shiftType.value === "full") {
        return baseWorkerWageMi.value * 2;
      }
      return baseWorkerWageMi.value;
    });

    const allowedShiftTypes = computed(() => {
      const pat = cafe.value?.work_pattern;
      if (pat === "worker_owner" || pat === "two_workers") {
        return [
          { val: "morning", label: "صباحي" },
          { val: "evening", label: "مسائي" },
          { val: "full", label: "يوم كامل" },
        ];
      }
      return [{ val: "full", label: "يوم كامل" }];
    });

    const isSlotBlocked = (val) => {
      if (!takenSlots.value.length) return false;
      if (takenSlots.value.includes("full")) return true;
      if (val === "full") return takenSlots.value.length > 0;
      return takenSlots.value.includes(val);
    };

    const countableProductIdSet = computed(() =>
      new Set(shiftCountSplit.value.countable.map((x) => x.product.id))
    );

    const isAutoCalculatedProduct = (prodId) => {
      if (effectiveSalesEntryMode.value !== "shift_count") return false;
      if (countableProductIdSet.value.has(prodId)) return true;
      if (coffeeConfig.value.active && coffeeConfig.value.baseProduct?.id === prodId) return true;
      return false;
    };

    const addedInShiftByStockId = computed(() => {
      const map = {};
      const validInvIds = new Set(
        todayInvoices.value
          .filter((inv) => inv.status !== "rejected" && inv.status !== "reversed")
          .map((inv) => inv.id)
      );
      for (const it of todayInvoiceItems.value) {
        if (!validInvIds.has(it.invoice_id) || !it.stock_item_id) continue;
        map[it.stock_item_id] = (map[it.stock_item_id] || 0) + Number(it.converted_qty || 0);
      }
      return map;
    });

    const productPriceMi = (p) => {
      if (!p) return 0;
      if (reopenShiftId.value && oldPriceByProduct[p.id] !== undefined) {
        return Number(oldPriceByProduct[p.id]);
      }
      return Number(p.price_mi || 0);
    };

    // ===== حساب البنّ بالوزن =====
    const coffeeSummary = computed(() => {
      const cfg = coffeeConfig.value;
      const rawOpen = String(handoverState.coffeeOpening ?? "").trim();
      const rawClose = String(handoverState.coffeeClosing ?? "").trim();
      const manualRefillGrams = (handoverState.coffeeRefills || []).reduce(
        (sum, r) => sum + Math.max(0, Number(r.qty || 0)),
        0
      );
      let invRefillGrams = 0;
      if (!isShiftAllocation.value && cfg.stockItem) {
        const invUnits = Number(addedInShiftByStockId.value[cfg.stockItem.id] || 0);
        if (invUnits > 0) {
          const u = String(cfg.stockItem.unit || "").toLowerCase().trim();
          invRefillGrams = (u === "غ" || u === "غرام" || u === "g")
            ? invUnits
            : Math.round((invUnits / Math.max(1, cfg.yieldPerKg)) * 1000);
        }
      }
      let otherSalesQty = 0;
      if (cfg.mode === "weight_split") {
        for (const op of cfg.splitOtherProducts) {
          otherSalesQty += Math.max(0, Math.round(Number(qtyByProduct[op.id] || 0)));
        }
      }
      return computeCoffeeWeightSummary({
        hasOpening: rawOpen !== "",
        hasClosing: rawClose !== "",
        openingGrams: rawOpen !== "" ? inputToMi(rawOpen) : 0,
        refillsGrams: manualRefillGrams + invRefillGrams,
        closingGrams: rawClose !== "" ? inputToMi(rawClose) : 0,
        yieldPerKg: cfg.yieldPerKg,
        mode: cfg.mode,
        otherSalesQty,
      });
    });

    // ===== حساب بقية البضائع المعدودة (استلام + تزويد − متبقّي) =====
    const handoverRows = computed(() =>
      shiftCountSplit.value.countable.map(({ product, stockItem }) => {
        const rawOpen = String(handoverState.opening[product.id] ?? "").trim();
        const rawClose = String(handoverState.closing[product.id] ?? "").trim();
        const hasBoth = rawOpen !== "" && rawClose !== "";
        const openVal = rawOpen !== "" ? inputToMi(rawOpen) : 0;
        const closeVal = rawClose !== "" ? inputToMi(rawClose) : 0;
        const manualRefills = (handoverState.refills[product.id] || []).reduce(
          (sum, r) => sum + Math.max(0, Number(r.qty || 0)),
          0
        );
        const invAdded = isShiftAllocation.value ? 0 : Number(addedInShiftByStockId.value[stockItem.id] || 0);
        const added = manualRefills + invAdded;
        const consumed = hasBoth ? (openVal + added - closeVal) : 0;
        const isInvalid = hasBoth && consumed < 0;
        const totalMi = (!isInvalid && consumed > 0) ? consumed * productPriceMi(product) : 0;
        return {
          product,
          stockItem,
          hasBoth,
          openVal,
          closeVal,
          manualRefills,
          added,
          consumed,
          isInvalid,
          totalMi,
        };
      })
    );

    const effectiveQtyByProduct = computed(() => {
      const out = {};
      for (const p of activeProducts.value) {
        const q = Number(qtyByProduct[p.id] || 0);
        if (q > 0) out[p.id] = q;
      }
      if (effectiveSalesEntryMode.value === "shift_count") {
        for (const row of handoverRows.value) {
          delete out[row.product.id];
          if (row.hasBoth && row.consumed > 0) {
            out[row.product.id] = row.consumed;
          }
        }
        if (coffeeConfig.value.active && coffeeConfig.value.baseProduct) {
          const baseId = coffeeConfig.value.baseProduct.id;
          delete out[baseId];
          const cs = coffeeSummary.value;
          if (cs.hasBoth && !cs.isWeightInvalid && !cs.isSplitOverflow && cs.baseQty > 0) {
            out[baseId] = cs.baseQty;
          }
        }
      }
      return out;
    });

    const recordedSalesList = computed(() => {
      const map = effectiveQtyByProduct.value;
      const list = [];
      for (const p of products.value) {
        const qty = Number(map[p.id] || 0);
        if (qty > 0) {
          list.push({ product: p, qty, amountMi: qty * productPriceMi(p) });
        }
      }
      return list;
    });

    const salesTotalMi = computed(() =>
      recordedSalesList.value.reduce((a, ln) => a + ln.amountMi, 0)
    );
    const expensesTotalMi = computed(() =>
      expenses.value.reduce((a, ex) => a + Number(ex.amount_mi || 0), 0)
    );
    const shiftNetMi = computed(() =>
      salesTotalMi.value - expensesTotalMi.value - workerWageMi.value
    );

    const shiftTypeLabel = (t) => ({ full: "يوم كامل", morning: "صباحي", evening: "مسائي" }[t] || t);
    const invoiceStatusLabel = (st) => ({ pending: "معلّقة", approved: "معتمدة", rejected: "مرفوضة", reversed: "معكوسة" }[st] || st);

    const productCategoryClass = (cat) => {
      const c = String(cat || "").toLowerCase();
      if (c.includes("ساخن") || c.includes("قهوة") || c === "hot") return "cat-hot";
      if (c.includes("بارد") || c.includes("ماء") || c === "cold") return "cat-cold";
      if (c.includes("مأكول") || c.includes("حلوي") || c === "food") return "cat-food";
      if (c.includes("ترفي") || c.includes("ألعاب") || c.includes("شيش") || c === "fun") return "cat-fun";
      return "cat-cold";
    };

    const productStockFooter = (p) => {
      if (!hasFeature("stock") || !p.stock_item_id || Number(p.stock_deduct_qty || 0) <= 0) {
        return { text: "تحضير مباشر", cls: "" };
      }
      const st = stockItems.value.find((x) => x.id === p.stock_item_id);
      if (!st) return { text: "تحضير مباشر", cls: "" };
      let totalDeducted = 0;
      const effMap = effectiveQtyByProduct.value;
      for (const prod of products.value) {
        if (prod.stock_item_id === st.id && Number(prod.stock_deduct_qty || 0) > 0) {
          totalDeducted += Number(effMap[prod.id] || 0) * Number(prod.stock_deduct_qty || 1);
        }
      }
      const avail = Math.max(0, Number(st.current_qty || 0) - totalDeducted);
      const deduct = Number(p.stock_deduct_qty || 1);
      if (avail < deduct) return { text: `نفد (${formatMi(avail)} ${st.unit})`, cls: "danger" };
      if (st.low_threshold > 0 && avail <= st.low_threshold) {
        return { text: `منخفض: ${formatMi(avail)} ${st.unit}`, cls: "warn" };
      }
      if (deduct > 1) {
        const cupsLeft = Math.floor(avail / deduct);
        return { text: `${formatMi(avail)} ${st.unit} (≈${cupsLeft})`, cls: "" };
      }
      return { text: `المخزون: ${formatMi(avail)} ${st.unit}`, cls: "" };
    };

    // ===== حفظ المسوّدة محلياً (مرتبطة باليوم الحالي فقط) =====
    const draftStorageKey = () => {
      if (!cafe.value?.id || !member.value?.id) return "";
      return `cc_worker_draft_${cafe.value.id}_${member.value.id}_v${member.value.session_version || 1}`;
    };

    const saveDraftLocal = () => {
      const k = draftStorageKey();
      if (!k) return;
      try {
        localStorage.setItem(k, JSON.stringify({
          workDate: workDate.value,
          shiftType: shiftType.value,
          salesEntryMode: salesEntryMode.value,
          shiftClientTxId: shiftClientTxId.value,
          shiftNote: shiftNote.value,
          qtyByProduct: { ...qtyByProduct },
          expenses: expenses.value,
          handoverState: {
            lockedOpening: handoverState.lockedOpening,
            startedAt: handoverState.startedAt,
            opening: { ...handoverState.opening },
            closing: { ...handoverState.closing },
            refills: JSON.parse(JSON.stringify(handoverState.refills || {})),
            coffeeOpening: handoverState.coffeeOpening,
            coffeeClosing: handoverState.coffeeClosing,
            coffeeRefills: [...(handoverState.coffeeRefills || [])],
          },
          invStep: invStep.value,
          invDraftItems: invDraftItems.value,
          invSupplierName: invSupplierName.value,
          invPaymentSource: invPaymentSource.value,
          invNote: invNote.value,
          invClientTxId: invClientTxId.value,
        }));
      } catch { /* ignore */ }
    };

    const loadDraftLocal = () => {
      const k = draftStorageKey();
      if (!k) return;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (!d || typeof d !== "object") return;
        if (d.workDate === serverDateStr.value) {
          if (d.shiftType && allowedShiftTypes.value.some((x) => x.val === d.shiftType)) {
            shiftType.value = d.shiftType;
          }
          if (d.salesEntryMode === "shift_count" || d.salesEntryMode === "direct") {
            salesEntryMode.value = d.salesEntryMode;
          }
          if (d.shiftClientTxId) shiftClientTxId.value = d.shiftClientTxId;
          if (typeof d.shiftNote === "string") shiftNote.value = d.shiftNote;
          if (d.qtyByProduct && typeof d.qtyByProduct === "object") {
            Object.keys(qtyByProduct).forEach((key) => delete qtyByProduct[key]);
            Object.assign(qtyByProduct, d.qtyByProduct);
          }
          if (Array.isArray(d.expenses)) expenses.value = d.expenses;
          if (d.handoverState && typeof d.handoverState === "object") {
            handoverState.lockedOpening = Boolean(d.handoverState.lockedOpening);
            handoverState.startedAt = d.handoverState.startedAt || "";
            handoverState.opening = { ...(d.handoverState.opening || {}) };
            handoverState.closing = { ...(d.handoverState.closing || {}) };
            handoverState.refills = d.handoverState.refills && typeof d.handoverState.refills === "object"
              ? d.handoverState.refills
              : {};
            handoverState.coffeeOpening = String(d.handoverState.coffeeOpening || "");
            handoverState.coffeeClosing = String(d.handoverState.coffeeClosing || "");
            handoverState.coffeeRefills = Array.isArray(d.handoverState.coffeeRefills)
              ? d.handoverState.coffeeRefills
              : [];
          }
        }
        if (Array.isArray(d.invDraftItems) && d.invDraftItems.length) {
          invStep.value = d.invStep === 2 ? 2 : 1;
          invDraftItems.value = d.invDraftItems;
          invSupplierName.value = d.invSupplierName || "";
          invPaymentSource.value = d.invPaymentSource || "worker_cash";
          invNote.value = d.invNote || "";
          invClientTxId.value = d.invClientTxId || generateTxId("inv");
        }
      } catch { /* ignore */ }
    };

    const clearShiftDraft = () => {
      Object.keys(qtyByProduct).forEach((k) => delete qtyByProduct[k]);
      Object.keys(oldPriceByProduct).forEach((k) => delete oldPriceByProduct[k]);
      expenses.value = [];
      unclassifiedExpText.value = "";
      shiftNote.value = "";
      reopenShiftId.value = null;
      reopenWageMi.value = null;
      workDate.value = serverDateStr.value;
      shiftClientTxId.value = generateTxId("sh");
      handoverState.lockedOpening = false;
      handoverState.startedAt = "";
      handoverState.opening = {};
      handoverState.closing = {};
      handoverState.refills = {};
      handoverState.coffeeOpening = "";
      handoverState.coffeeClosing = "";
      handoverState.coffeeRefills = [];
      saveDraftLocal();
    };

    const resetShiftTxId = () => {
      shiftClientTxId.value = generateTxId("sh");
      saveDraftLocal();
    };

    const resetInvoiceTxId = () => {
      invClientTxId.value = generateTxId("inv");
      saveDraftLocal();
    };

    const selectShiftType = (val) => {
      if (reopenShiftId.value) return;
      shiftType.value = val;
      resetShiftTxId();
    };

    // ===== إشعارات الإدارة داخل التطبيق =====
    const loadNotifications = async () => {
      if (!member.value || !cafe.value) return;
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
        if (!error) notifications.value = data || [];
      } catch { /* ignore */ }
    };

    const dismissNotification = async (n) => {
      if (!n?.id) return;
      busy.value = true;
      try {
        await callRpc("mark_worker_notification_read", { p_notification_id: n.id });
        notifications.value = notifications.value.filter((x) => x.id !== n.id);
      } catch (e) {
        notify(translateError(e), "err");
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
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ===== إشعار ntfy.sh اختياري للمالك =====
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

    // ===== التنقل وسجل الرجوع =====
    const loadBalance = async () => {
      if (!member.value) return;
      balanceState.loading = true;
      balanceState.error = "";
      try {
        const res = await callRpc("get_worker_balance", { p_worker_member_id: member.value.id });
        balanceState.data = res || {};
      } catch (e) {
        balanceState.error = translateError(e);
      } finally {
        balanceState.loading = false;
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

    const openAccountTab = () => {
      navigateTab("account");
    };

    const onPopState = (e) => {
      if (!member.value) return;
      const st = e.state;
      if (!st || !st.guard) {
        pushHistoryGuard(true);
      }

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
      member.value = null;
      cafe.value = null;
      products.value = [];
      stockItems.value = [];
      reopenedShifts.value = [];
      notifications.value = [];
      todayInvoices.value = [];
      todayInvoiceItems.value = [];
      reopenShiftId.value = null;
      reopenWageMi.value = null;
      navStack.length = 0;
      loginForm.pin = "";
    };

    const loadTakenSlots = async () => {
      if (!workDate.value || !cafe.value) return;
      try {
        const res = await callRpc("get_day_taken_slots", { p_work_date: workDate.value });
        takenSlots.value = Array.isArray(res) ? res : [];
        if (!reopenShiftId.value && allowedShiftTypes.value.length > 1) {
          if (isSlotBlocked(shiftType.value)) {
            const free = allowedShiftTypes.value.find((o) => !isSlotBlocked(o.val));
            if (free) shiftType.value = free.val;
          }
        }
      } catch {
        takenSlots.value = [];
      }
    };

    const loadTodayInvoices = async () => {
      if (!cafe.value || !hasFeature("stock")) {
        todayInvoices.value = [];
        todayInvoiceItems.value = [];
        return;
      }
      try {
        const { data: invs, error: invErr } = await supabase
          .from("stock_invoices")
          .select("*")
          .eq("cafe_id", cafe.value.id)
          .eq("work_date", workDate.value)
          .order("invoice_number", { ascending: false });
        if (invErr) throw invErr;
        todayInvoices.value = invs || [];
        const ids = todayInvoices.value.map((x) => x.id);
        if (ids.length) {
          const { data: items } = await supabase
            .from("stock_invoice_items")
            .select("*")
            .in("invoice_id", ids);
          todayInvoiceItems.value = items || [];
        } else {
          todayInvoiceItems.value = [];
        }
      } catch { /* ignore */ }
    };

    const refreshAll = async (showFeedback = false) => {
      if (!member.value || !cafe.value) return;
      const shouldNotify = showFeedback === true;
      busy.value = true;
      refreshing.value = true;
      try {
        const [t, mRes, cRes] = await Promise.all([
          getServerTime().catch(() => null),
          supabase.from("cafe_members").select("*").eq("id", member.value.id).single(),
          supabase.from("cafes").select("*").eq("id", cafe.value.id).single(),
        ]);

        if (t?.today) {
          serverDateStr.value = t.today;
          if (!reopenShiftId.value) workDate.value = t.today;
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        }
        if (mRes.error) throw mRes.error;
        if (!mRes.data?.active) {
          await supabase.auth.signOut();
          clearAllState();
          notify("تم إيقاف حسابك أو تصفير المقعد، أعد تسجيل الدخول.", "err");
          return;
        }
        if (member.value.session_version && mRes.data.session_version !== member.value.session_version) {
          await supabase.auth.signOut();
          clearAllState();
          notify(translateError("SESSION_RESET"), "err");
          return;
        }
        member.value = mRes.data;
        if (cRes.error) throw cRes.error;
        cafe.value = cRes.data;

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
        products.value = pRes.data || [];
        stockItems.value = stRes.data || [];
        reopenedShifts.value = roRes.data || [];

        if (!invSelectedStockId.value && activeStockItems.value.length) {
          invSelectedStockId.value = activeStockItems.value[0].id;
        }

        await Promise.all([
          loadNotifications(),
          loadTakenSlots(),
          loadTodayInvoices(),
          activeTab.value === "account" ? loadBalance() : Promise.resolve(),
        ]);

        if (shouldNotify) notify("تم تحديث البيانات بنجاح.");
      } catch (e) {
        notify(translateError(e), "err");
        logAppError({ cafeId: cafe.value?.id, role: "worker", screen: "refreshAll", message: e?.message || e });
      } finally {
        busy.value = false;
        refreshing.value = false;
      }
    };

    const checkSession = async (silent = false) => {
      if (!silent) booting.value = true;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) {
          clearAllState();
          return;
        }
        const { data: mRow, error: mErr } = await supabase
          .from("cafe_members")
          .select("*")
          .eq("user_id", session.user.id)
          .eq("role", "worker")
          .eq("active", true)
          .maybeSingle();
        if (mErr) throw mErr;

        if (!mRow) {
          await supabase.auth.signOut();
          clearAllState();
          notify("هذا الحساب ليس حساب عامل نشط.", "err");
          return;
        }

        const { data: cRow, error: cErr } = await supabase
          .from("cafes")
          .select("*")
          .eq("id", mRow.cafe_id)
          .single();
        if (cErr) throw cErr;

        member.value = mRow;
        cafe.value = cRow;
        pushHistoryGuard(true);

        const t = await getServerTime().catch(() => null);
        if (t?.today) {
          serverDateStr.value = t.today;
          workDate.value = t.today;
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        }

        shiftType.value = allowedShiftTypes.value[0].val;
        const ws = normalizeCafeWorkSettings(cRow);
        salesEntryMode.value = ws.salesEntryMode === "direct" ? "direct" : "shift_count";
        shiftClientTxId.value = generateTxId("sh");
        invClientTxId.value = generateTxId("inv");

        loadDraftLocal();
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        if (!silent) booting.value = false;
      }
    };

    const loginWorker = async () => {
      const code = loginForm.code.toLowerCase().trim();
      const pin = loginForm.pin.trim();
      if (!/^[a-z0-9_-]{3,12}$/.test(code)) return notify(translateError("INVALID_CODE"), "err");
      if (!/^\d{6,8}$/.test(pin)) return notify(translateError("INVALID_PIN"), "err");

      busy.value = true;
      try {
        const email = `${loginForm.slot}.${code}@worker.cassacafe.app`;
        const password = `ccpin_${pin}`;
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        loginForm.pin = "";
        await checkSession(true);
        if (member.value) playTone(true);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const completeSetup = async () => {
      if (setupName.value.length < 2) return notify(translateError("INVALID_NAME"), "err");
      busy.value = true;
      try {
        await callRpc("complete_worker_setup", { p_display_name: setupName.value });
        playTone(true);
        notify("تم حفظ اسمك بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const logout = async () => {
      try { await supabase.auth.signOut(); } finally { clearAllState(); }
    };

    // ===== وضع جرد الوردية الموحّد (استلام + تزويد − متبقّي) =====
    const setSalesEntryMode = (mode) => {
      salesEntryMode.value = mode;
      saveDraftLocal();
    };

    const onCoffeeWeightInput = (field, rawVal) => {
      if (field === "coffeeOpening" && handoverState.lockedOpening) return;
      handoverState[field] = formatSpacedIntInput(rawVal);
      if (field === "coffeeOpening" && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      resetShiftTxId();
    };

    const bumpCoffeeWeight = (field, delta) => {
      if (field === "coffeeOpening" && handoverState.lockedOpening) return;
      const cur = inputToMi(handoverState[field] ?? "");
      const next = Math.max(0, cur + delta);
      onCoffeeWeightInput(field, next > 0 ? String(next) : "");
    };

    const changeSplitCoffeeQty = (prodId, delta) => {
      const cur = Math.round(Number(qtyByProduct[prodId] || 0));
      const next = Math.max(0, Math.min(10000, cur + delta));
      if (next > 0) qtyByProduct[prodId] = next;
      else delete qtyByProduct[prodId];
      resetShiftTxId();
    };

    const setSplitCoffeeQty = (prodId, rawVal) => {
      const next = Math.max(0, Math.min(10000, Math.round(Number(rawVal || 0))));
      if (next > 0) qtyByProduct[prodId] = next;
      else delete qtyByProduct[prodId];
      resetShiftTxId();
    };

    const onHandoverInput = (side, prodId, rawVal) => {
      handoverState[side][prodId] = formatSpacedIntInput(rawVal);
      if (side === "opening" && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      resetShiftTxId();
    };

    const bumpHandoverVal = (side, prodId, delta) => {
      if (side === "opening" && handoverState.lockedOpening) return;
      const cur = inputToMi(handoverState[side][prodId] ?? "");
      const next = Math.max(0, cur + delta);
      onHandoverInput(side, prodId, String(next));
    };

    const fillOpeningFromSystemStock = () => {
      for (const { product, stockItem } of shiftCountSplit.value.countable) {
        handoverState.opening[product.id] = formatMi(Math.max(0, Number(stockItem.current_qty || 0)));
      }
      handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      resetShiftTxId();
      notify("تمت التعبئة برصيد النظام — راجع الأعداد فعلياً ثم ثبّت الاستلام.");
    };

    const toggleOpeningLock = () => {
      if (!handoverState.lockedOpening) {
        const hasAnyItem = shiftCountSplit.value.countable.some(
          ({ product }) => String(handoverState.opening[product.id] ?? "").trim() !== ""
        );
        const hasCoffee = coffeeConfig.value.active && String(handoverState.coffeeOpening ?? "").trim() !== "";
        if (!hasAnyItem && !hasCoffee) {
          return notify("أدخل رصيد الاستلام لمادة واحدة على الأقل أولاً.", "err");
        }
        if (!handoverState.startedAt) handoverState.startedAt = new Date(getServerNowMs()).toISOString();
        handoverState.lockedOpening = true;
        playTone(true);
        notify("✓ تم تثبيت رصيد استلام الوردية.");
      } else {
        handoverState.lockedOpening = false;
      }
      saveDraftLocal();
    };

    // ===== نافذة التزويد أثناء الوردية (+ تزويد) =====
    const refillModalLog = computed(() => {
      if (!refillModal.open) return [];
      if (refillModal.targetType === "coffee") return handoverState.coffeeRefills || [];
      return handoverState.refills[refillModal.productId] || [];
    });

    const openCoffeeRefillModal = async () => {
      refillModal.open = true;
      refillModal.targetType = "coffee";
      refillModal.productId = "";
      refillModal.title = coffeeConfig.value.stockItem?.name || "بن قهوة";
      refillModal.unit = "غ";
      refillModal.quickBumps = [250, 500, 1000, 2000];
      refillModal.qtyText = "";
      pushHistoryGuard();
      await nextTick();
      refillInputRef.value?.focus();
    };

    const openItemRefillModal = async (row) => {
      const pack = Math.max(1, Number(row.stockItem.pack_size || 6));
      const bumps = Array.from(new Set([1, 5, pack, pack * 2])).sort((a, b) => a - b);
      refillModal.open = true;
      refillModal.targetType = "item";
      refillModal.productId = row.product.id;
      refillModal.title = row.product.name;
      refillModal.unit = row.stockItem.unit;
      refillModal.quickBumps = bumps;
      refillModal.qtyText = "";
      pushHistoryGuard();
      await nextTick();
      refillInputRef.value?.focus();
    };

    const bumpRefillQty = (delta) => {
      const next = Math.max(0, inputToMi(refillModal.qtyText) + delta);
      refillModal.qtyText = next > 0 ? formatMi(next) : "";
    };

    const confirmRefillModal = () => {
      const qty = inputToMi(refillModal.qtyText);
      if (qty <= 0) return notify("أدخل كمية التزويد أولاً.", "err");
      const entry = { qty, time: currentTimeHHMM() };
      if (refillModal.targetType === "coffee") {
        handoverState.coffeeRefills.push(entry);
      } else {
        if (!Array.isArray(handoverState.refills[refillModal.productId])) {
          handoverState.refills[refillModal.productId] = [];
        }
        handoverState.refills[refillModal.productId].push(entry);
      }
      refillModal.qtyText = "";
      playTone(true);
      notify(`✓ تم تسجيل تزويد +${formatMi(qty)} ${refillModal.unit}.`);
      resetShiftTxId();
    };

    const removeRefillEntry = (idx) => {
      if (refillModal.targetType === "coffee") {
        handoverState.coffeeRefills.splice(idx, 1);
      } else if (Array.isArray(handoverState.refills[refillModal.productId])) {
        handoverState.refills[refillModal.productId].splice(idx, 1);
      }
      resetShiftTxId();
    };

    // ===== نافذة المبيعات المباشرة =====
    const openSaleModal = async (p) => {
      saleModal.product = p;
      saleModal.qtyText = qtyByProduct[p.id] > 0 ? formatMi(qtyByProduct[p.id]) : "";
      pushHistoryGuard();
      await nextTick();
      saleInputRef.value?.focus();
    };

    const bumpSaleQty = (delta) => {
      const next = Math.max(0, inputToMi(saleModal.qtyText) + delta);
      saleModal.qtyText = next > 0 ? formatMi(next) : "";
    };

    const confirmSaleModal = () => {
      if (!saleModal.product) return;
      const q = inputToMi(saleModal.qtyText);
      if (q <= 0) return notify("أدخل كمية أكبر من صفر.", "err");
      qtyByProduct[saleModal.product.id] = q;
      saleModal.product = null;
      playTone(true);
      resetShiftTxId();
    };

    const clearProductSale = (prodId) => {
      delete qtyByProduct[prodId];
      resetShiftTxId();
    };

    // ===== المصاريف اليومية =====
    const openDailyExpenseModal = () => {
      dailyExpModal.open = true;
      dailyExpModal.selectedTag = CONSUMABLE_QUICK_TAGS[0];
      dailyExpModal.amountText = "";
      pushHistoryGuard();
    };

    const bumpDailyExpAmount = (deltaMi) => {
      const next = Math.max(0, inputToMi(dailyExpModal.amountText) + deltaMi);
      dailyExpModal.amountText = next > 0 ? formatMi(next) : "";
    };

    const pushTaggedExpenseIfTyped = () => {
      const amt = inputToMi(dailyExpModal.amountText);
      if (amt <= 0) return false;
      const lbl = dailyExpModal.selectedTag;
      const existing = expenses.value.find((e) => e.label === lbl);
      if (existing) {
        existing.amount_mi = amt;
        existing.time = currentTimeHHMM();
      } else {
        expenses.value.push({ label: lbl, amount_mi: amt, time: currentTimeHHMM() });
      }
      dailyExpModal.amountText = "";
      resetShiftTxId();
      return true;
    };

    const selectDailyExpenseTag = (tag) => {
      pushTaggedExpenseIfTyped();
      dailyExpModal.selectedTag = tag;
    };

    const addDailyTaggedExpense = () => {
      if (!pushTaggedExpenseIfTyped()) return notify("أدخل المبلغ بالمليم أولاً.", "err");
      playTone(true);
      notify(`✓ تمت إضافة ${dailyExpModal.selectedTag}.`);
    };

    const finishDailyExpenseModal = () => {
      pushTaggedExpenseIfTyped();
      dailyExpModal.open = false;
    };

    const closeDailyExpenseModal = () => {
      dailyExpModal.open = false;
      dailyExpModal.amountText = "";
    };

    const addUnclassifiedExpense = () => {
      const amt = inputToMi(unclassifiedExpText.value);
      if (amt <= 0) return notify("أدخل المبلغ بالمليم أولاً.", "err");
      expenses.value.push({ label: "مصروف غير مصنف", amount_mi: amt, time: currentTimeHHMM() });
      unclassifiedExpText.value = "";
      playTone(true);
      resetShiftTxId();
    };

    const removeExpense = (idx) => {
      expenses.value.splice(idx, 1);
      resetShiftTxId();
    };

    // ===== تعديل يومية مُعاد فتحها =====
    const loadReopenedShift = async (rs) => {
      busy.value = true;
      try {
        const [sRes, eRes] = await Promise.all([
          supabase.from("shift_sales").select("*").eq("shift_id", rs.id),
          supabase.from("shift_expenses").select("*").eq("shift_id", rs.id),
        ]);
        if (sRes.error) throw sRes.error;
        if (eRes.error) throw eRes.error;

        reopenShiftId.value = rs.id;
        reopenWageMi.value = Number(rs.wage_mi ?? baseWorkerWageMi.value);
        workDate.value = rs.work_date;
        shiftType.value = rs.shift_type;
        shiftNote.value = rs.note || "";
        shiftClientTxId.value = generateTxId("sh");

        Object.keys(qtyByProduct).forEach((k) => delete qtyByProduct[k]);
        Object.keys(oldPriceByProduct).forEach((k) => delete oldPriceByProduct[k]);
        for (const ln of sRes.data || []) {
          if (ln.product_id) {
            qtyByProduct[ln.product_id] = Number(ln.qty || 0);
            oldPriceByProduct[ln.product_id] = Number(ln.unit_price_mi || 0);
          }
        }
        expenses.value = (eRes.data || []).map((ex) => ({
          label: ex.label || "مصروف يومي",
          amount_mi: Number(ex.amount_mi || 0),
          time: ex.expense_time || "",
        }));

        handoverState.lockedOpening = false;
        handoverState.startedAt = rs.handover_data?.started_at || "";
        handoverState.opening = {};
        handoverState.closing = {};
        handoverState.refills = {};
        handoverState.coffeeOpening = "";
        handoverState.coffeeClosing = "";
        handoverState.coffeeRefills = [];

        if (rs.handover_data?.mode === "shift_count") {
          salesEntryMode.value = "shift_count";
          if (rs.handover_data.coffee) {
            const c = rs.handover_data.coffee;
            handoverState.coffeeOpening = formatMi(c.opening_grams);
            handoverState.coffeeClosing = formatMi(c.closing_grams);
            handoverState.coffeeRefills = Array.isArray(c.refills_log) ? [...c.refills_log] : [];
          }
          if (Array.isArray(rs.handover_data.items)) {
            for (const item of rs.handover_data.items) {
              if (item.product_id) {
                handoverState.opening[item.product_id] = formatMi(item.opening_qty);
                handoverState.closing[item.product_id] = formatMi(item.closing_qty);
                if (Array.isArray(item.refills_log) && item.refills_log.length) {
                  handoverState.refills[item.product_id] = [...item.refills_log];
                }
              }
            }
          }
        } else {
          salesEntryMode.value = "direct";
        }

        activeTab.value = "daily";
        navStack.length = 0;
        notify("تم تحميل اليومية المُعاد فتحها للتعديل.");
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const cancelReopenEdit = () => {
      clearShiftDraft();
      workDate.value = serverDateStr.value;
      shiftType.value = allowedShiftTypes.value[0].val;
    };

    // ===== إرسال اليومية =====
    const openCloseShiftModal = () => {
      if (!reopenShiftId.value && isSlotBlocked(shiftType.value)) {
        return notify("هذه الحصة محجوزة مسبقاً اليوم، اختر حصة أخرى.", "err");
      }
      if (inputToMi(unclassifiedExpText.value) > 0) {
        return notify("كتبت مبلغاً في «مصروف آخر» ولم تضغط على «إضافة».", "err");
      }
      if (effectiveSalesEntryMode.value === "shift_count") {
        if (coffeeConfig.value.active && coffeeSummary.value.isWeightInvalid) {
          return notify("الوزن المتبقّي لبنّ القهوة أكبر من الاستلام والتزويد — راجع الأرقام.", "err");
        }
        if (coffeeConfig.value.active && coffeeSummary.value.isSplitOverflow) {
          return notify("مجموع قهاوي الحليب أكبر من إجمالي القهاوي المحسوب من البنّ.", "err");
        }
        if (handoverRows.value.some((r) => r.isInvalid)) {
          return notify("يوجد صنف رصيده المتبقّي أكبر من الاستلام — راجع جرد الوردية أولاً.", "err");
        }
      }
      if (!recordedSalesList.value.length && !expenses.value.length) {
        return notify(translateError("EMPTY_SHIFT"), "err");
      }
      closeModalOpen.value = true;
      pushHistoryGuard();
    };

    const executeSubmitShift = async () => {
      if (!navigator.onLine) return notify("الهاتف غير متصل بالإنترنت — مسوّدتك محفوظة محلياً.", "err");
      const salesPayload = recordedSalesList.value.map((ln) => ({
        product_id: ln.product.id,
        qty: Math.round(ln.qty),
      }));
      const expensesPayload = expenses.value
        .filter((ex) => Number(ex.amount_mi) > 0)
        .map((ex) => ({
          label: ex.label || "مصروف يومي",
          amount_mi: Math.round(Number(ex.amount_mi)),
          time: ex.time || "",
        }));

      let handoverPayload = null;
      if (effectiveSalesEntryMode.value === "shift_count") {
        const items = handoverRows.value
          .filter((r) => r.hasBoth)
          .map((r) => ({
            product_id: r.product.id,
            stock_item_id: r.stockItem.id,
            name: r.product.name,
            unit: r.stockItem.unit,
            opening_qty: r.openVal,
            added_qty: r.added,
            refills_log: [...(handoverState.refills[r.product.id] || [])],
            closing_qty: r.closeVal,
            consumed_qty: r.consumed,
            price_mi: productPriceMi(r.product),
            total_mi: r.totalMi,
          }));

        let coffeePayload = null;
        if (coffeeConfig.value.active && coffeeSummary.value.hasBoth) {
          const cfg = coffeeConfig.value;
          const cs = coffeeSummary.value;
          coffeePayload = {
            mode: cfg.mode,
            stock_item_id: cfg.stockItem?.id || null,
            stock_item_name: cfg.stockItem?.name || "بن قهوة",
            base_product_id: cfg.baseProduct.id,
            base_product_name: cfg.baseProduct.name,
            yield_per_kg: cfg.yieldPerKg,
            opening_grams: cs.openVal,
            refills_grams: cs.refillVal,
            refills_log: [...(handoverState.coffeeRefills || [])],
            closing_grams: cs.closeVal,
            consumed_grams: cs.consumedGrams,
            total_cups: cs.totalCups,
            base_cups: cs.baseQty,
            other_cups: cs.otherQty,
          };
        }

        if (coffeePayload || items.length) {
          handoverPayload = {
            mode: "shift_count",
            scope: workSettings.value.handoverScope,
            started_at: handoverState.startedAt || new Date(getServerNowMs()).toISOString(),
            ended_at: new Date(getServerNowMs()).toISOString(),
            coffee: coffeePayload,
            items,
          };
        }
      }

      if (!shiftClientTxId.value) shiftClientTxId.value = generateTxId("sh");
      saveDraftLocal();

      const submittedDate = workDate.value;
      const submittedNet = shiftNetMi.value;
      const submittedSales = salesTotalMi.value;
      const submittedExp = expensesTotalMi.value;

      busy.value = true;
      try {
        await callRpc("submit_shift_with_handover", {
          p_client_tx_id: shiftClientTxId.value,
          p_work_date: workDate.value,
          p_shift_type: shiftType.value,
          p_sales: salesPayload,
          p_expenses: expensesPayload,
          p_note: shiftNote.value,
          p_session_version: member.value.session_version ?? null,
          p_reopen_shift_id: reopenShiftId.value || null,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: null,
          p_auto_approve: false,
          p_handover: handoverPayload,
        });

        closeModalOpen.value = false;
        playTone(true);
        clearShiftDraft();
        thankYouInfo.value = { date: submittedDate, netMi: submittedNet };
        pushHistoryGuard(true);

        sendOptionalNtfy(
          `☕ ${cafeDisplayTitle.value} — يومية ${formatNotifDatePlain(submittedDate)}`,
          [
            `العامل: ${member.value.display_name}`,
            `المبيعات: ${formatNotifMiPlain(submittedSales)}`,
            `المصاريف: ${formatNotifMiPlain(submittedExp)}`,
            `الصافي: ${formatNotifMiPlain(submittedNet)}`,
          ],
          ["coffee", "bell"]
        );

        await refreshAll(false);
      } catch (e) {
        if (String(e?.message || "").includes("SESSION_RESET")) {
          await supabase.auth.signOut();
          clearAllState();
        }
        notify(translateError(e), "err");
      } finally {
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
      const next = Math.max(0, inputToMi(invQtyInputText.value) + delta);
      invQtyInputText.value = next > 0 ? formatMi(next) : "";
    };

    const pushInvoiceQtyIfTyped = () => {
      const st = currentInvStockItem.value;
      const entered = inputToMi(invQtyInputText.value);
      if (!st || entered <= 0) return false;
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
      playTone(true);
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
      saveDraftLocal();
    };

    const requestClearInvoiceDraft = async () => {
      const ok = await openConfirmDialog({
        title: "مسح مسوّدة الفاتورة",
        message: "هل تريد مسح جميع المواد المضافة في مسوّدة الفاتورة الحالية؟",
        confirmText: "مسح المسوّدة",
        confirmClass: "btn-danger",
      });
      if (!ok) return;
      invDraftItems.value = [];
      invStep.value = 1;
      invSupplierName.value = "";
      invNote.value = "";
      invQtyInputText.value = "";
      resetInvoiceTxId();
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
      saveDraftLocal();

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
          p_work_date: workDate.value,
          p_supplier_name: supplier,
          p_payment_source: invPaymentSource.value,
          p_items: itemsPayload,
          p_note: invNote.value,
          p_session_version: member.value.session_version ?? null,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: null,
          p_auto_approve: false,
        });

        playTone(true);
        invDraftItems.value = [];
        invStep.value = 1;
        invSupplierName.value = "";
        invNote.value = "";
        invQtyInputText.value = "";
        resetInvoiceTxId();
        notify("✓ تم إرسال فاتورة المخزن للإدارة بنجاح.");

        sendOptionalNtfy(
          `🧾 ${cafeDisplayTitle.value} — فاتورة مخزن (${formatNotifDatePlain(workDate.value)})`,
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
          await supabase.auth.signOut();
          clearAllState();
        }
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const onOnline = () => { isOnline.value = true; };
    const onOffline = () => { isOnline.value = false; };
    const onVisChange = () => {
      if (!document.hidden) {
        requestWakeLock();
        if (member.value && cafe.value && navigator.onLine) loadNotifications();
      }
    };

    onMounted(() => {
      history.replaceState({ ccApp: true, sentinel: true }, "");
      window.addEventListener("popstate", onPopState);
      document.addEventListener("click", ensureBackGuard, { passive: true });
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      document.addEventListener("visibilitychange", onVisChange);
      document.addEventListener("click", requestWakeLock, { passive: true });
      checkSession(false);
    });

    onUnmounted(() => {
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", ensureBackGuard);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisChange);
      document.removeEventListener("click", requestWakeLock);
    });

    return {
      CONSUMABLE_QUICK_TAGS, QUICK_EXP_BUMPS, formatWorkDateAr,
      booting, busy, refreshing, isOnline, member, cafe, cafeDisplayTitle, headerInfo,
      loginForm, setupName,
      activeTab, salesEntryMode, canToggleEntryMode, effectiveSalesEntryMode, isShiftAllocation,
      coffeeConfig, coffeeSummary,
      workDate, shiftType, allowedShiftTypes, takenSlots, isSlotBlocked,
      reopenShiftId, shiftNote, products, activeProducts, activeStockItems,
      reopenedShifts, notifications, notifMeta, formatNotifTime, dismissNotification, dismissAllNotifications,
      todayInvoices,
      qtyByProduct, expenses, unclassifiedExpText,
      handoverState, shiftCountSplit, handoverRows, isAutoCalculatedProduct,
      recordedSalesList, salesTotalMi, expensesTotalMi, baseWorkerWageMi, isFullDoubleWagePattern, workerWageMi, shiftNetMi,
      invStep, invSelectedStockId, currentInvStockItem, invQtyInputText, invQtyPreview,
      invDraftItems, invSupplierName, invPaymentSource, invNote, invTotalCostMi,
      saleInputRef, saleModal, refillInputRef, refillModal, refillModalLog,
      dailyExpModal, closeModalOpen, balanceState, thankYouInfo,
      uiDialog, closeUiDialog, toast,
      canWrite, hasFeature, canUseWorkerInvoices,
      formatMi, inputToMi, formatSpacedIntInput,
      shiftTypeLabel, invoiceStatusLabel,
      productCategoryClass, productPriceMi, productStockFooter, draftItemByStockId,
      loginWorker, completeSetup, logout, refreshAll, selectShiftType, navigateTab,
      setSalesEntryMode, onCoffeeWeightInput, bumpCoffeeWeight, changeSplitCoffeeQty, setSplitCoffeeQty,
      onHandoverInput, bumpHandoverVal, fillOpeningFromSystemStock, toggleOpeningLock,
      openCoffeeRefillModal, openItemRefillModal, bumpRefillQty, confirmRefillModal, removeRefillEntry,
      openSaleModal, bumpSaleQty, confirmSaleModal, clearProductSale,
      openDailyExpenseModal, selectDailyExpenseTag, bumpDailyExpAmount, addDailyTaggedExpense,
      finishDailyExpenseModal, closeDailyExpenseModal, addUnclassifiedExpense, removeExpense,
      loadReopenedShift, cancelReopenEdit, openCloseShiftModal, executeSubmitShift,
      selectInvoiceStockItem, bumpInvQty, addInvoiceDraftItem, removeInvoiceDraftItem,
      goToInvoiceStep2, requestClearInvoiceDraft, submitWorkerInvoice,
      openAccountTab, loadBalance, resetShiftTxId, resetInvoiceTxId, saveDraftLocal,
    };
  },
}).mount("#app");
