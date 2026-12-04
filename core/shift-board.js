// =====================================================================
// CassaCafe v1.3.8 — Unified 3-Step Shift & Cassa Board (Worker + Owner)
// - Strict LTR isolation (.num-ltr + <bdi>) for all numbers and +/- signs
// - Larger qty inputs and touch-friendly stepper buttons
// - Unified green date picker for Owner + clear pack breakdown
// - Worker sees clean guided steps; Owner 3-step bar is back-only
// =====================================================================

import {
  ref,
  reactive,
  computed,
  watch,
  nextTick,
  onMounted,
  onUnmounted,
} from "https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.esm-browser.prod.js";
import {
  supabase,
  callRpc,
  getServerNowMs,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  translateError,
  logAppError,
} from "./supabase.js?v=1.3.6";
import {
  CONSUMABLE_QUICK_TAGS,
  classifyShiftCountProducts,
  getCoffeeConfig,
  computeCoffeeWeightSummary,
} from "./finance.js?v=1.3.6";

const MAX_SALE_QTY = 100000;
const QUICK_EXP_BUMPS = [1000, 2000, 5000, 10000, 20000];
const TUNISIA_DAYS_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const TUNISIA_MONTHS_AR = [
  "جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان",
  "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

function injectShiftBoardStyles() {
  if (typeof document === "undefined" || document.getElementById("cc-shift-board-css")) return;
  const style = document.createElement("style");
  style.id = "cc-shift-board-css";
  style.textContent = `
    .num-ltr {
      direction: ltr !important;
      unicode-bidi: isolate !important;
      display: inline-block;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    .cc-sb-wizard {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
      margin-bottom: 12px;
    }
    .cc-sb-step-btn {
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      border-radius: 12px;
      padding: 8px 4px;
      text-align: center;
      font-family: inherit;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      touch-action: manipulation;
    }
    .cc-sb-step-btn strong {
      font-size: 0.8rem;
      font-weight: 800;
      line-height: 1.2;
    }
    .cc-sb-step-btn small {
      font-size: 0.68rem;
      font-weight: 600;
    }
    .cc-sb-step-btn.active {
      border-color: var(--primary);
      background: var(--primary-soft);
      color: var(--primary-dark);
    }
    .cc-sb-step-btn.done {
      border-color: #86efac;
      background: #f0fdf4;
      color: var(--ok);
    }
    .cc-sb-step-btn:disabled {
      opacity: 0.48;
      cursor: not-allowed;
      background: #f3f4f6;
      border-color: var(--border);
      color: var(--muted);
    }

    .cc-sb-hero {
      background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
      color: #fff;
      border-radius: var(--radius-lg);
      padding: 14px 14px 12px;
      margin-bottom: 12px;
      box-shadow: 0 6px 18px rgba(15, 118, 110, 0.2);
    }
    .cc-sb-hero-top { text-align: center; margin-bottom: 10px; }
    .cc-sb-lbl { display: block; font-size: 0.76rem; opacity: 0.9; }
    .cc-sb-val { font-size: 1.62rem; font-weight: 800; font-variant-numeric: tabular-nums; }
    .cc-sb-val small { font-size: 0.85rem; opacity: 0.9; }
    .cc-sb-split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border-top: 1px solid rgba(255, 255, 255, 0.2);
      padding-top: 8px;
      text-align: center;
    }
    .cc-sb-split > div:first-child { border-left: 1px solid rgba(255, 255, 255, 0.2); }
    .cc-sb-split strong { font-size: 0.92rem; font-weight: 700; }

    .cc-sb-date-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: var(--primary-soft);
      border: 1px solid #99f6e4;
      border-radius: 11px;
      padding: 8px 11px;
    }
    .cc-sb-date-hint {
      font-size: 0.7rem;
      font-weight: 700;
      color: var(--primary);
    }
    .cc-sb-date-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .cc-sb-date-ico {
      position: absolute;
      left: 10px;
      font-size: 0.95rem;
      line-height: 1;
      pointer-events: none;
      z-index: 1;
    }
    .cc-sb-date-input {
      width: 100%;
      min-height: 44px;
      padding: 8px 10px 8px 34px !important;
      border: 1.5px solid var(--primary) !important;
      border-radius: 10px;
      background-color: #f0fdfa !important;
      color: var(--primary-dark) !important;
      font-weight: 800;
      font-size: 0.92rem;
      cursor: pointer;
      box-sizing: border-box;
    }
    .cc-sb-wage-pill {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 4px 9px;
      text-align: center;
      flex-shrink: 0;
      line-height: 1.25;
    }
    .cc-sb-wage-pill.double { background: #fef3c7; border-color: #f59e0b; }

    .cc-sb-coffee {
      background: #f0fdfa;
      border: 1.5px solid #5eead4;
      border-radius: 14px;
      padding: 11px;
      margin-bottom: 10px;
    }
    .cc-sb-coffee.has-error {
      background: var(--danger-soft);
      border-color: var(--danger);
    }
    .cc-sb-refill-btn {
      border: 1px solid #0f766e;
      background: #fff;
      color: var(--primary-dark);
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 0.77rem;
      font-weight: 800;
      font-family: inherit;
      touch-action: manipulation;
    }
    .cc-sb-pack-btn {
      border: 1px solid #99f6e4;
      background: var(--primary-soft);
      color: var(--primary-dark);
      border-radius: 9px;
      padding: 5px 10px;
      font-size: 0.76rem;
      font-weight: 800;
      font-family: inherit;
      white-space: nowrap;
      touch-action: manipulation;
    }
    .cc-sb-split-row {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 7px 9px;
      margin-top: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .cc-sb-row {
      background: #f9fafb;
      border: 1.5px solid var(--border);
      border-radius: 13px;
      padding: 10px;
      margin-bottom: 8px;
    }
    .cc-sb-row.has-consumed { border-color: var(--ok); background: #f0fdf4; }
    .cc-sb-row.has-error { border-color: var(--danger); background: var(--danger-soft); }

    /* خانات العدد المكبّرة وأزرار الزيادة والنقصان */
    .cc-sb-stepper {
      display: flex;
      align-items: stretch;
      gap: 5px;
      width: 100%;
    }
    .cc-sb-step-action {
      min-width: 42px;
      height: 46px;
      padding: 0 7px;
      border-radius: 10px;
      font-size: 0.9rem;
      font-weight: 800;
      white-space: nowrap;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .cc-sb-qty-input {
      flex: 1;
      min-width: 0;
      height: 46px !important;
      padding: 0 8px !important;
      background: #fff !important;
      border: 1.5px solid var(--primary) !important;
      border-radius: 11px !important;
      color: var(--primary-dark) !important;
      font-size: 1.22rem !important;
      font-weight: 800 !important;
      text-align: center !important;
      direction: ltr !important;
      unicode-bidi: isolate !important;
      font-variant-numeric: tabular-nums;
      box-sizing: border-box;
    }

    .cc-sb-list-row {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 9px 10px;
      margin-top: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .cc-sb-big-input {
      font-size: 1.35rem !important;
      padding: 10px !important;
      font-weight: 800;
      text-align: center;
      direction: ltr !important;
      unicode-bidi: isolate !important;
      border: 1.5px solid var(--primary) !important;
      border-radius: 11px !important;
      color: var(--primary-dark) !important;
      background: #fff !important;
    }
    .cc-sb-local-tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.72rem;
      font-weight: 700;
      color: var(--primary-dark);
      background: var(--primary-soft);
      padding: 3px 8px;
      border-radius: 999px;
    }
    .cc-sb-nav-bar {
      display: flex;
      gap: 8px;
      margin-top: 10px;
    }
  `;
  document.head.appendChild(style);
}

// تطبيع إدخال الأعداد مع الحفاظ على الصفر "0" وتقييد الطول بـ 9 خانات
function formatCountInput(rawVal) {
  const digits = String(rawVal ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "")
    .slice(0, 9);
  if (!digits) return "";
  const n = parseInt(digits, 10);
  if (!Number.isFinite(n)) return "";
  if (n === 0) return "0";
  return formatSpacedIntInput(String(n));
}

function addDaysIso(isoDate, deltaDays) {
  const parts = String(isoDate || "").trim().split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return "";
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toISOString().slice(0, 10);
}

function getYesterdayIso(isoDate) {
  return addDaysIso(isoDate, -1);
}

function formatWorkDateAr(iso) {
  const parts = String(iso || "").trim().split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso || "—";
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return iso;
  return `${TUNISIA_DAYS_AR[dt.getUTCDay()]} ${d} ${TUNISIA_MONTHS_AR[m - 1] || m} ${y}`;
}

function generateTxId(prefix) {
  const rnd =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rnd}`;
}

function resolvePackLabel(st) {
  const lbl = String(st?.pack_label || "").trim();
  const unit = String(st?.unit || "").trim();
  if (lbl && lbl !== unit) return lbl;
  return "ستيكة";
}

function getPackBreakdown(qty, packSize) {
  const n = Math.max(0, Math.round(Number(qty || 0)));
  if (packSize <= 1 || n < packSize) return null;
  return {
    packs: Math.floor(n / packSize),
    rem: n % packSize,
  };
}

let sharedAudioCtx = null;
function playFeedbackTone(success = true) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") sharedAudioCtx = new Ctx();
    if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume().catch(() => {});
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(success ? 880 : 520, sharedAudioCtx.currentTime);
    gain.gain.setValueAtTime(0.1, sharedAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, sharedAudioCtx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + 0.15);
    if (navigator.vibrate) navigator.vibrate(success ? [35, 25, 45] : [45]);
  } catch { /* ignore */ }
}

export const ShiftBoard = {
  name: "ShiftBoard",
  props: {
    role: { type: String, default: "worker" }, // 'worker' | 'owner'
    cafe: { type: Object, required: true },
    member: { type: Object, default: null },
    products: { type: Array, default: () => [] },
    stockItems: { type: Array, default: () => [] },
    monthShifts: { type: Array, default: () => [] },
    activeWorkers: { type: Array, default: () => [] },
    serverDate: { type: String, required: true },
    canWrite: { type: Boolean, default: true },
    pendingInvoiceDraftCount: { type: Number, default: 0 },
  },
  emits: ["saved", "submitted", "notify", "open-menu", "draft-change", "modal-open", "session-reset"],
  setup(props, { emit, expose }) {
    injectShiftBoardStyles();

    const isWorker = computed(() => props.role === "worker");
    const isOwner = computed(() => props.role === "owner");

    const busy = ref(false);
    const currentStep = ref(1); // 1: البداية (المستلم) | 2: الباقي والتزويد | 3: المحاسبة
    const workDate = ref(props.serverDate || new Date().toISOString().slice(0, 10));
    const shiftType = ref("full");
    const workerTakenSlots = ref([]);
    const ownerRemoteSlots = ref([]);
    const ownerRemoteDate = ref("");
    let slotsReqSeq = 0;

    const selectedWorkerId = ref("");
    const reopenShiftId = ref(null);
    const reopenOriginalShiftType = ref(null);
    const reopenWageMi = ref(null);
    const shiftNote = ref("");
    const clientTxId = ref("");

    const qtyByProduct = reactive({});
    const oldPriceByProduct = reactive({});
    const expenses = ref([]);
    const unclassifiedExpText = ref("");
    const unclassifiedExpLabel = ref("");

    const handoverState = reactive({
      lockedOpening: false,
      startedAt: "",
      opening: {},
      closing: {},
      refills: {},
      coffeeOpening: "",
      coffeeClosing: "",
      coffeeRefills: [],
    });

    const saleInputRef = ref(null);
    const saleModal = reactive({ product: null, qtyText: "" });

    const refillInputRef = ref(null);
    const refillModal = reactive({
      open: false,
      targetType: "item",
      productId: "",
      title: "",
      unit: "",
      hasPack: false,
      packLabel: "ستيكة",
      packSize: 1,
      usePack: false,
      qtyText: "",
    });

    const dailyExpModal = reactive({
      open: false,
      selectedTag: CONSUMABLE_QUICK_TAGS[0],
      amountText: "",
    });
    const closeModalOpen = ref(false);
    const confirmIncompleteAck = ref(false);
    const resetConfirmOpen = ref(false);

    // تسجيل الأخطاء مع منع الازدواجية عبر _logged
    const recordBoardError = (screen, err) => {
      const alreadyLogged = Boolean(err && typeof err === "object" && err._logged);
      if (!alreadyLogged) {
        const msg = String(typeof err === "string" ? err : err?.message || err || "Unknown error");
        logAppError({
          cafeId: props.cafe?.id || null,
          role: isWorker.value ? "worker" : "owner",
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
        cafeId: props.cafe?.id || null,
      });
    };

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

    const hasStock = computed(() => Boolean(props.cafe?.features?.stock));
    const isTwoWorkersPattern = computed(() => props.cafe?.work_pattern === "two_workers");
    const isWorkerOwnerPattern = computed(() => props.cafe?.work_pattern === "worker_owner");
    const isMultiShiftPattern = computed(() => isTwoWorkersPattern.value || isWorkerOwnerPattern.value);
    const isOwnerWithWorker = computed(
      () => isOwner.value && props.cafe?.work_pattern === "owner_with_worker" && props.activeWorkers.length > 0
    );
    const isFullDoubleWagePattern = computed(() => isWorker.value && isMultiShiftPattern.value);

    const allowedShiftTypes = computed(() => {
      if (isTwoWorkersPattern.value) {
        return [
          { val: "morning", label: "صباحي" },
          { val: "evening", label: "مسائي" },
          { val: "full", label: "يوم كامل" },
        ];
      }
      if (isWorkerOwnerPattern.value) {
        return [
          { val: "half", label: "نصف يوم" },
          { val: "full", label: "يوم كامل" },
        ];
      }
      return [{ val: "full", label: "يوم كامل" }];
    });

    const loadedOwnerMonthKey = computed(() => {
      const first = props.monthShifts.find((s) => s?.work_date)?.work_date;
      if (first) return String(first).slice(0, 7);
      return String(props.serverDate || "").slice(0, 7);
    });

    const isOwnerDateInLoadedMonth = (isoDate) =>
      Boolean(isoDate) && String(isoDate).slice(0, 7) === loadedOwnerMonthKey.value;

    const slotsForOwnerDate = (isoDate) =>
      props.monthShifts.filter((s) => s.work_date === isoDate).map((s) => s.shift_type);

    const isOwnerDateFullyBlocked = (isoDate) => {
      const slots = slotsForOwnerDate(isoDate);
      if (!slots.length) return false;
      if (slots.includes("full")) return true;
      if (!isMultiShiftPattern.value) return slots.length > 0;
      return slots.includes("morning") && slots.includes("evening");
    };

    const findNextAvailableOwnerDate = (startIso) => {
      let cur = startIso || props.serverDate || new Date().toISOString().slice(0, 10);
      for (let i = 0; i < 31; i++) {
        if (!isOwnerDateFullyBlocked(cur)) return cur;
        const next = addDaysIso(cur, 1);
        if (!next) break;
        cur = next;
      }
      return cur;
    };

    const takenSlots = computed(() => {
      if (isOwner.value) {
        if (!isOwnerDateInLoadedMonth(workDate.value) && ownerRemoteDate.value === workDate.value) {
          return ownerRemoteSlots.value;
        }
        return slotsForOwnerDate(workDate.value);
      }
      return workerTakenSlots.value;
    });

    const isSlotBlocked = (val) => {
      if (!takenSlots.value.length) return false;
      if (takenSlots.value.includes("full")) return true;
      if (val === "full") return takenSlots.value.length > 0;
      if (val === "half") {
        return takenSlots.value.includes("morning") && takenSlots.value.includes("evening");
      }
      return takenSlots.value.includes(val);
    };

    const isCurrentDateFullyBlocked = computed(() => {
      if (!takenSlots.value.length) return false;
      if (takenSlots.value.includes("full")) return true;
      if (!isMultiShiftPattern.value) return takenSlots.value.length > 0;
      return takenSlots.value.includes("morning") && takenSlots.value.includes("evening");
    });

    const isYesterdayDraft = computed(
      () =>
        isWorker.value &&
        !reopenShiftId.value &&
        Boolean(props.serverDate) &&
        workDate.value === getYesterdayIso(props.serverDate)
    );

    const activeProducts = computed(() => props.products.filter((p) => p && p.active));

    const coffeeConfig = computed(() => {
      if (!hasStock.value) {
        return {
          enabled: false,
          active: false,
          mode: "count",
          yieldPerKg: 80,
          stockItem: null,
          baseProduct: null,
          coffeeProducts: [],
          splitOtherProducts: [],
        };
      }
      return getCoffeeConfig(props.cafe, props.products, props.stockItems);
    });

    const shiftCountSplit = computed(() => {
      if (!hasStock.value) {
        return {
          countable: [],
          direct: activeProducts.value.map((p) => ({ product: p, stockItem: null })),
        };
      }
      return classifyShiftCountProducts(props.products, props.stockItems, props.cafe);
    });

    const hasHandoverSection = computed(
      () => hasStock.value && (coffeeConfig.value.active || shiftCountSplit.value.countable.length > 0)
    );

    const viewStep = computed(() => (hasHandoverSection.value ? currentStep.value : 3));

    const countableIdSet = computed(
      () => new Set(shiftCountSplit.value.countable.map((x) => x.product.id))
    );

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
      const hasOpening = rawOpen !== "";
      const hasClosing = rawClose !== "";
      const refillGrams = (handoverState.coffeeRefills || []).reduce(
        (sum, r) => sum + Math.max(0, Number(r.qty || 0)),
        0
      );
      let otherSalesQty = 0;
      if (cfg.mode === "weight_split") {
        for (const op of cfg.splitOtherProducts) {
          otherSalesQty += Math.max(0, Math.round(Number(qtyByProduct[op.id] || 0)));
        }
      }
      const res = computeCoffeeWeightSummary({
        hasOpening,
        hasClosing,
        openingGrams: hasOpening ? inputToMi(rawOpen) : 0,
        refillsGrams: refillGrams,
        closingGrams: hasClosing ? inputToMi(rawClose) : 0,
        yieldPerKg: cfg.yieldPerKg,
        mode: cfg.mode,
        otherSalesQty,
      });
      return { ...res, hasOpening, hasClosing };
    });

    const coffeeOpeningSmallWarning = computed(() => {
      const raw = String(handoverState.coffeeOpening ?? "").trim();
      const v = raw !== "" ? inputToMi(raw) : 0;
      return v > 0 && v < 50;
    });

    const coffeeClosingSmallWarning = computed(() => {
      const raw = String(handoverState.coffeeClosing ?? "").trim();
      const v = raw !== "" ? inputToMi(raw) : 0;
      return v > 0 && v < 50;
    });

    // ===== حساب بقية المواد المعدودة (الوحدة الأساسية + زر ستيكة سريع) =====
    const handoverRows = computed(() =>
      shiftCountSplit.value.countable.map(({ product, stockItem }) => {
        const packSize = Math.max(1, Number(stockItem?.pack_size || 1));
        const hasPack = packSize > 1;
        const packLabel = resolvePackLabel(stockItem);

        const rawOpen = String(handoverState.opening[product.id] ?? "").trim();
        const rawClose = String(handoverState.closing[product.id] ?? "").trim();
        const hasOpening = rawOpen !== "";
        const hasClosing = rawClose !== "";
        const hasBoth = hasOpening && hasClosing;

        const openVal = hasOpening ? inputToMi(rawOpen) : 0;
        const closeVal = hasClosing ? inputToMi(rawClose) : 0;

        const added = (handoverState.refills[product.id] || []).reduce(
          (sum, r) => sum + Math.max(0, Number(r.qty || 0)),
          0
        );
        const consumed = hasBoth ? openVal + added - closeVal : 0;
        const isInvalid = hasBoth && consumed < 0;
        const totalMi = !isInvalid && consumed > 0 ? consumed * productPriceMi(product) : 0;

        return {
          product,
          stockItem,
          packSize,
          hasPack,
          packLabel,
          hasOpening,
          hasClosing,
          hasBoth,
          openVal,
          closeVal,
          openBreakdown: hasPack ? getPackBreakdown(openVal, packSize) : null,
          closeBreakdown: hasPack ? getPackBreakdown(closeVal, packSize) : null,
          added,
          consumed,
          isInvalid,
          totalMi,
        };
      })
    );

    const hasAnyOpeningInput = computed(() => {
      const hasCoffee = coffeeConfig.value.active && coffeeSummary.value.hasOpening;
      const hasItem = handoverRows.value.some((r) => r.hasOpening);
      return hasCoffee || hasItem;
    });

    const hasAnyClosingInput = computed(() => {
      const hasCoffee = coffeeConfig.value.active && coffeeSummary.value.hasClosing;
      const hasItem = handoverRows.value.some((r) => r.hasClosing);
      return hasCoffee || hasItem;
    });

    const incompleteHandoverItems = computed(() => {
      if (!hasHandoverSection.value) return [];
      const list = [];
      if (coffeeConfig.value.active) {
        const cs = coffeeSummary.value;
        if ((cs.openVal > 0 || cs.refillVal > 0) && !cs.hasClosing) {
          list.push(coffeeConfig.value.stockItem?.name || "بن قهوة");
        }
      }
      for (const row of handoverRows.value) {
        if ((row.openVal > 0 || row.added > 0) && !row.hasClosing) {
          list.push(row.product.name);
        }
      }
      return list;
    });

    const isAutoCalculatedProduct = (prodId) => {
      if (!hasHandoverSection.value) return false;
      if (countableIdSet.value.has(prodId)) {
        if (!reopenShiftId.value) return true;
        const row = handoverRows.value.find((r) => r.product.id === prodId);
        return Boolean(row && (row.hasOpening || row.hasClosing || row.added > 0));
      }
      if (coffeeConfig.value.active && coffeeConfig.value.baseProduct?.id === prodId) {
        if (!reopenShiftId.value) return true;
        const cs = coffeeSummary.value;
        return Boolean(cs.hasOpening || cs.hasClosing || cs.refillVal > 0);
      }
      return false;
    };

    const effectiveQtyByProduct = computed(() => {
      const out = {};
      for (const p of props.products) {
        if (!p) continue;
        if (!p.active && !(reopenShiftId.value && oldPriceByProduct[p.id] !== undefined)) continue;
        const q = Number(qtyByProduct[p.id] || 0);
        if (q > 0) out[p.id] = q;
      }
      if (hasHandoverSection.value) {
        for (const row of handoverRows.value) {
          const hasRowHandover = row.hasOpening || row.hasClosing || row.added > 0;
          if (!reopenShiftId.value || hasRowHandover) {
            delete out[row.product.id];
            if (row.hasBoth && row.consumed > 0) out[row.product.id] = row.consumed;
          }
        }
        if (coffeeConfig.value.active && coffeeConfig.value.baseProduct) {
          const baseId = coffeeConfig.value.baseProduct.id;
          const cs = coffeeSummary.value;
          const hasCoffeeHandover = cs.hasOpening || cs.hasClosing || cs.refillVal > 0;
          if (!reopenShiftId.value || hasCoffeeHandover) {
            delete out[baseId];
            if (cs.hasBoth && !cs.isWeightInvalid && !cs.isSplitOverflow && cs.baseQty > 0) {
              out[baseId] = cs.baseQty;
            }
          }
        }
      }
      return out;
    });

    const recordedSalesList = computed(() => {
      const map = effectiveQtyByProduct.value;
      const list = [];
      for (const p of props.products) {
        if (!p) continue;
        const qty = Number(map[p.id] || 0);
        if (qty > 0) {
          list.push({ product: p, qty, amountMi: qty * productPriceMi(p) });
        }
      }
      return list;
    });

    const baseWorkerWageMi = computed(() => Number(props.member?.default_wage_mi || 0));

    const effectiveWageMi = computed(() => {
      if (isWorker.value) {
        if (reopenShiftId.value && reopenWageMi.value !== null) {
          return Number(reopenWageMi.value);
        }
        if (isFullDoubleWagePattern.value && shiftType.value === "full") {
          return baseWorkerWageMi.value * 2;
        }
        return baseWorkerWageMi.value;
      }
      if (isOwnerWithWorker.value && selectedWorkerId.value) {
        const w = props.activeWorkers.find((x) => x.id === selectedWorkerId.value);
        return Number(w?.default_wage_mi || 0);
      }
      return 0;
    });

    const salesTotalMi = computed(() =>
      recordedSalesList.value.reduce((a, ln) => a + ln.amountMi, 0)
    );
    const expensesTotalMi = computed(() =>
      expenses.value.reduce((a, ex) => a + Number(ex.amount_mi || 0), 0)
    );
    const shiftNetMi = computed(
      () => salesTotalMi.value - expensesTotalMi.value - effectiveWageMi.value
    );

    const hasDraftData = computed(() => {
      const hasQty = Object.values(qtyByProduct).some((v) => Number(v || 0) > 0);
      const hasOpen = Object.values(handoverState.opening).some((v) => String(v || "").trim() !== "");
      const hasClose = Object.values(handoverState.closing).some((v) => String(v || "").trim() !== "");
      const hasItemRefills = Object.values(handoverState.refills).some(
        (arr) => Array.isArray(arr) && arr.length > 0
      );
      return (
        hasQty ||
        expenses.value.length > 0 ||
        hasOpen ||
        hasClose ||
        hasItemRefills ||
        String(handoverState.coffeeOpening || "").trim() !== "" ||
        String(handoverState.coffeeClosing || "").trim() !== "" ||
        (handoverState.coffeeRefills || []).length > 0
      );
    });

    const emitDraftSummary = () => {
      emit("draft-change", {
        hasData: hasDraftData.value,
        itemsCount: recordedSalesList.value.length,
        salesMi: salesTotalMi.value,
      });
    };

    const sanitizeSelectedWorker = () => {
      if (!selectedWorkerId.value) return;
      if (!props.activeWorkers.some((w) => w.id === selectedWorkerId.value)) {
        selectedWorkerId.value = "";
      }
    };

    // ===== التخزين المحلي مع debounce لحماية الهواتف الضعيفة =====
    let saveDraftTimer = null;
    let draftWritePending = false;

    const cancelPendingDraftSave = () => {
      if (saveDraftTimer) {
        clearTimeout(saveDraftTimer);
        saveDraftTimer = null;
      }
      draftWritePending = false;
    };

    const draftKey = () => {
      if (!props.cafe?.id) return "";
      if (isWorker.value) {
        if (!props.member?.id) return "";
        return `cc_shift_worker_${props.cafe.id}_${props.member.id}_v${props.member.session_version || 1}`;
      }
      return `cc_owner_cassa_${props.cafe.id}`;
    };

    const saveDraftNow = () => {
      cancelPendingDraftSave();
      if (reopenShiftId.value) return;
      const k = draftKey();
      if (!k) return;
      try {
        localStorage.setItem(
          k,
          JSON.stringify({
            currentStep: currentStep.value,
            workDate: workDate.value,
            shiftType: shiftType.value,
            selectedWorkerId: selectedWorkerId.value,
            clientTxId: clientTxId.value,
            shiftNote: shiftNote.value,
            qtyByProduct: { ...qtyByProduct },
            expenses: expenses.value,
            handoverState: {
              lockedOpening: handoverState.lockedOpening,
              startedAt: handoverState.startedAt,
              opening: { ...handoverState.opening },
              closing: { ...handoverState.closing },
              refills: handoverState.refills || {},
              coffeeOpening: handoverState.coffeeOpening,
              coffeeClosing: handoverState.coffeeClosing,
              coffeeRefills: handoverState.coffeeRefills || [],
            },
          })
        );
      } catch { /* ignore quota */ }
      emitDraftSummary();
    };

    const saveDraft = () => {
      if (reopenShiftId.value) return;
      draftWritePending = true;
      if (saveDraftTimer) clearTimeout(saveDraftTimer);
      saveDraftTimer = setTimeout(() => {
        saveDraftNow();
      }, 350);
    };

    const flushPendingDraft = () => {
      if (draftWritePending) saveDraftNow();
    };

    const pickDefaultShiftType = () => {
      if (!isMultiShiftPattern.value) {
        shiftType.value = "full";
        return;
      }
      const free = allowedShiftTypes.value.find((o) => !isSlotBlocked(o.val));
      if (free) {
        shiftType.value = free.val;
        return;
      }
      if (isWorkerOwnerPattern.value) {
        shiftType.value = "half";
      } else {
        shiftType.value = isOwner.value ? "evening" : allowedShiftTypes.value[0].val;
      }
    };

    const resetLocalFields = () => {
      cancelPendingDraftSave();
      Object.keys(qtyByProduct).forEach((k) => delete qtyByProduct[k]);
      Object.keys(oldPriceByProduct).forEach((k) => delete oldPriceByProduct[k]);
      expenses.value = [];
      unclassifiedExpText.value = "";
      unclassifiedExpLabel.value = "";
      shiftNote.value = "";
      selectedWorkerId.value = "";
      reopenShiftId.value = null;
      reopenOriginalShiftType.value = null;
      reopenWageMi.value = null;
      currentStep.value = 1;
      ownerRemoteDate.value = "";
      ownerRemoteSlots.value = [];
      handoverState.lockedOpening = false;
      handoverState.startedAt = "";
      handoverState.opening = {};
      handoverState.closing = {};
      handoverState.refills = {};
      handoverState.coffeeOpening = "";
      handoverState.coffeeClosing = "";
      handoverState.coffeeRefills = [];

      const baseDate = props.serverDate || new Date().toISOString().slice(0, 10);
      workDate.value = isOwner.value ? findNextAvailableOwnerDate(baseDate) : baseDate;
      clientTxId.value = generateTxId(isWorker.value ? "sh" : "csh");
      pickDefaultShiftType();
    };

    const clearDraft = () => {
      resetLocalFields();
      cancelPendingDraftSave();
      const k = draftKey();
      if (k) {
        try { localStorage.removeItem(k); } catch { /* ignore */ }
      }
      emitDraftSummary();
    };

    const draftObjectHasData = (d) => {
      if (!d || typeof d !== "object") return false;
      const hasQty = d.qtyByProduct && Object.values(d.qtyByProduct).some((v) => Number(v || 0) > 0);
      const hasExp = Array.isArray(d.expenses) && d.expenses.length > 0;
      const hs = d.handoverState || {};
      const hasOpen = hs.opening && Object.values(hs.opening).some((v) => String(v || "").trim() !== "");
      const hasClose = hs.closing && Object.values(hs.closing).some((v) => String(v || "").trim() !== "");
      const hasItemRefills = hs.refills && Object.values(hs.refills).some((arr) => Array.isArray(arr) && arr.length > 0);
      const hasCoffee =
        String(hs.coffeeOpening || "").trim() !== "" ||
        String(hs.coffeeClosing || "").trim() !== "" ||
        (Array.isArray(hs.coffeeRefills) && hs.coffeeRefills.length > 0);
      return Boolean(hasQty || hasExp || hasOpen || hasClose || hasItemRefills || hasCoffee);
    };

    const loadDraft = () => {
      resetLocalFields();
      const k = draftKey();
      if (!k) {
        emitDraftSummary();
        return;
      }
      try {
        const raw = localStorage.getItem(k);
        if (!raw) {
          emitDraftSummary();
          return;
        }
        const d = JSON.parse(raw);
        if (!d || typeof d !== "object") {
          emitDraftSummary();
          return;
        }

        const today = props.serverDate || workDate.value;
        const yesterday = getYesterdayIso(today);
        const savedHasData = draftObjectHasData(d);
        const allowRestore = isOwner.value
          ? savedHasData
          : (d.workDate === today || (d.workDate === yesterday && savedHasData));

        if (allowRestore) {
          if (d.workDate) workDate.value = d.workDate;
          let restoredType = d.shiftType;
          if (isWorkerOwnerPattern.value && (restoredType === "morning" || restoredType === "evening")) {
            restoredType = "half";
          }
          if (restoredType && allowedShiftTypes.value.some((o) => o.val === restoredType)) {
            shiftType.value = restoredType;
          }
          if (typeof d.selectedWorkerId === "string") selectedWorkerId.value = d.selectedWorkerId;
          sanitizeSelectedWorker();

          if (d.clientTxId) clientTxId.value = d.clientTxId;
          if (typeof d.shiftNote === "string") shiftNote.value = d.shiftNote;
          if (d.qtyByProduct && typeof d.qtyByProduct === "object") {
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

          if ([1, 2, 3].includes(Number(d.currentStep))) {
            currentStep.value = Number(d.currentStep);
          } else if (handoverState.lockedOpening) {
            currentStep.value = 2;
          } else {
            currentStep.value = 1;
          }
        }
      } catch { /* ignore */ }
      emitDraftSummary();
    };

    const loadOwnerRemoteSlots = async (targetDate = workDate.value) => {
      if (!isOwner.value || !props.cafe?.id || !targetDate || !navigator.onLine) return;
      if (isOwnerDateInLoadedMonth(targetDate)) {
        ownerRemoteDate.value = "";
        ownerRemoteSlots.value = [];
        return;
      }
      const reqId = ++slotsReqSeq;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const q = supabase
          .from("daily_shifts")
          .select("shift_type")
          .eq("cafe_id", props.cafe.id)
          .eq("work_date", targetDate);
        const { data, error } = await (q.abortSignal ? q.abortSignal(controller.signal) : q);
        if (error) throw error;
        if (reqId !== slotsReqSeq || workDate.value !== targetDate) return;
        ownerRemoteDate.value = targetDate;
        ownerRemoteSlots.value = (data || []).map((r) => r.shift_type);
        if (!reopenShiftId.value && allowedShiftTypes.value.length > 1 && isSlotBlocked(shiftType.value)) {
          pickDefaultShiftType();
        }
      } catch (e) {
        if (e?.name !== "AbortError") {
          recordBoardError("shift-board:ownerSlots", e);
        }
        if (reqId === slotsReqSeq && workDate.value === targetDate) {
          ownerRemoteDate.value = targetDate;
          ownerRemoteSlots.value = [];
        }
      } finally {
        clearTimeout(timer);
      }
    };

    const loadWorkerTakenSlots = async () => {
      if (!isWorker.value || !props.cafe?.id || !workDate.value || !navigator.onLine) return;
      const targetDate = workDate.value;
      const reqId = ++slotsReqSeq;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const q = supabase.rpc("get_day_taken_slots", { p_work_date: targetDate });
        const { data, error } = await (q.abortSignal ? q.abortSignal(controller.signal) : q);
        if (error) throw error;
        if (reqId !== slotsReqSeq || workDate.value !== targetDate) return;
        workerTakenSlots.value = Array.isArray(data) ? data : [];
        if (!reopenShiftId.value && allowedShiftTypes.value.length > 1 && isSlotBlocked(shiftType.value)) {
          const free = allowedShiftTypes.value.find((o) => !isSlotBlocked(o.val));
          if (free) shiftType.value = free.val;
        }
      } catch (e) {
        if (e?.name !== "AbortError") {
          recordBoardError("shift-board:workerSlots", e);
        }
        if (reqId === slotsReqSeq && workDate.value === targetDate) {
          workerTakenSlots.value = [];
        }
      } finally {
        clearTimeout(timer);
      }
    };

    const refreshCurrentDateSlots = () => {
      if (isWorker.value) return loadWorkerTakenSlots();
      return loadOwnerRemoteSlots(workDate.value);
    };

    const resetTxId = () => {
      clientTxId.value = generateTxId(isWorker.value ? "sh" : "csh");
      saveDraft();
    };

    const scrollTopSmooth = () => {
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { window.scrollTo(0, 0); }
    };

    const validateClosingErrors = () => {
      if (coffeeConfig.value.active && coffeeSummary.value.isWeightInvalid) {
        emit("notify", { text: "الباقي من بنّ القهوة أكبر من المستلم والتزويد — راجع الوزن.", type: "err" });
        return false;
      }
      if (handoverRows.value.some((r) => r.isInvalid)) {
        emit("notify", { text: "يوجد صنف الباقي منه أكبر من المستلم — راجع الأعداد.", type: "err" });
        return false;
      }
      return true;
    };

    const saveOpeningAndNext = () => {
      if (!hasAnyOpeningInput.value) {
        return emit("notify", {
          text: "أدخل المستلم لمادة واحدة على الأقل (أو اضغط «تخطّي الجرد» بالأسفل).",
          type: "err",
        });
      }
      if (!handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      handoverState.lockedOpening = true;
      currentStep.value = 2;
      saveDraftNow();
      playFeedbackTone(true);
      emit("notify", { text: "✓ تم حفظ بداية الوردية في ذاكرة الهاتف.", type: "ok" });
      scrollTopSmooth();
    };

    const goToAccountingStep = () => {
      if (!validateClosingErrors()) return;
      currentStep.value = 3;
      saveDraftNow();
      scrollTopSmooth();
    };

    const goToStep = (target) => {
      if (!hasHandoverSection.value) return;
      if (target === currentStep.value) return;
      if (target === 3 && !validateClosingErrors()) return;
      if (target === 1) {
        handoverState.lockedOpening = false;
      }
      if (target === 2 && hasAnyOpeningInput.value && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
        handoverState.lockedOpening = true;
      }
      currentStep.value = target;
      saveDraftNow();
      scrollTopSmooth();
    };

    // يمنع القفز للأمام في شريط المراحل ويسمح بالرجوع فقط
    const onWizardStepClick = (target) => {
      if (target >= viewStep.value) return;
      goToStep(target);
    };

    const shiftTypeLabel = (t) => {
      if (isWorkerOwnerPattern.value) {
        return ({ full: "يوم كامل", half: "نصف يوم", morning: "نصف يوم", evening: "نصف يوم" }[t] || t);
      }
      return ({ full: "يوم كامل", morning: "صباحي", evening: "مسائي" }[t] || t);
    };

    const productCategoryClass = (cat) => {
      const c = String(cat || "").toLowerCase();
      if (c.includes("ساخن") || c.includes("قهوة") || c === "hot") return "cat-hot";
      if (c.includes("بارد") || c.includes("ماء") || c === "cold") return "cat-cold";
      if (c.includes("مأكول") || c.includes("حلوي") || c === "food") return "cat-food";
      if (c.includes("ترفي") || c.includes("ألعاب") || c.includes("شيش") || c === "fun") return "cat-fun";
      return "cat-cold";
    };

    const productStockFooter = (p) => {
      if (isWorker.value) {
        return { text: "اضغط للتسجيل", cls: "" };
      }
      if (!hasStock.value || !p.stock_item_id || Number(p.stock_deduct_qty || 0) <= 0) {
        return { text: "تحضير مباشر", cls: "" };
      }
      const st = props.stockItems.find((x) => x.id === p.stock_item_id);
      if (!st) return { text: "تحضير مباشر", cls: "" };
      let totalDeducted = 0;
      const effMap = effectiveQtyByProduct.value;
      for (const prod of props.products) {
        if (prod.stock_item_id === st.id && Number(prod.stock_deduct_qty || 0) > 0) {
          totalDeducted += Number(effMap[prod.id] || 0) * Number(prod.stock_deduct_qty || 1);
        }
      }
      const avail = Math.max(0, Number(st.current_qty || 0) - totalDeducted);
      const deduct = Number(p.stock_deduct_qty || 1);
      if (avail < deduct) return { text: `نفد (\u2066${formatMi(avail)}\u2069 ${st.unit})`, cls: "danger" };
      if (st.low_threshold > 0 && avail <= st.low_threshold) {
        return { text: `منخفض: \u2066${formatMi(avail)}\u2069 ${st.unit}`, cls: "warn" };
      }
      return { text: `المخزون: \u2066${formatMi(avail)}\u2069 ${st.unit}`, cls: "" };
    };

    const selectShiftType = (val) => {
      if (reopenShiftId.value) return;
      shiftType.value = val;
      resetTxId();
    };

    const selectAssistantWorker = (id) => {
      selectedWorkerId.value = id;
      resetTxId();
    };

    const onWorkDateChange = () => {
      if (isOwner.value && isSlotBlocked(shiftType.value)) {
        pickDefaultShiftType();
      }
      resetTxId();
      refreshCurrentDateSlots();
    };

    const jumpToNextAvailableDate = () => {
      if (!isOwner.value) return;
      const nextDate = findNextAvailableOwnerDate(addDaysIso(workDate.value, 1) || workDate.value);
      if (nextDate && nextDate !== workDate.value) {
        workDate.value = nextDate;
        pickDefaultShiftType();
        resetTxId();
        loadOwnerRemoteSlots(nextDate);
      }
    };

    const discardYesterdayDraft = () => {
      clearDraft();
      loadWorkerTakenSlots();
      emit("notify", { text: "تم البدء بوردية اليوم الجديد.", type: "ok" });
    };

    // يحفظ الصفر "0" في الباقي، ويفرّغ المستلم عند الرجوع للصفر بالزر
    const onCoffeeWeightInput = (field, rawVal) => {
      handoverState[field] = formatCountInput(rawVal);
      if (field === "coffeeOpening" && handoverState[field] !== "" && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      resetTxId();
    };

    const bumpCoffeeWeight = (field, delta) => {
      const cur = inputToMi(handoverState[field] ?? "");
      const next = Math.max(0, cur + delta);
      if (field === "coffeeOpening" && next === 0) {
        onCoffeeWeightInput(field, "");
        return;
      }
      onCoffeeWeightInput(field, String(next));
    };

    const changeSplitCoffeeQty = (prodId, delta) => {
      const cur = Math.round(Number(qtyByProduct[prodId] || 0));
      const next = Math.max(0, Math.min(10000, cur + delta));
      if (next > 0) qtyByProduct[prodId] = next;
      else delete qtyByProduct[prodId];
      resetTxId();
    };

    const setSplitCoffeeQty = (prodId, rawVal) => {
      const next = Math.max(0, Math.min(10000, Math.round(Number(rawVal || 0))));
      if (next > 0) qtyByProduct[prodId] = next;
      else delete qtyByProduct[prodId];
      resetTxId();
    };

    const onHandoverInput = (side, prodId, rawVal) => {
      handoverState[side][prodId] = formatCountInput(rawVal);
      if (side === "opening" && handoverState[side][prodId] !== "" && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      resetTxId();
    };

    const bumpHandoverVal = (side, prodId, delta) => {
      const cur = inputToMi(handoverState[side][prodId] ?? "");
      const next = Math.max(0, cur + delta);
      if (side === "opening" && next === 0) {
        onHandoverInput(side, prodId, "");
        return;
      }
      onHandoverInput(side, prodId, String(next));
    };

    const refillModalLog = computed(() => {
      if (!refillModal.open) return [];
      if (refillModal.targetType === "coffee") return handoverState.coffeeRefills || [];
      return handoverState.refills[refillModal.productId] || [];
    });

    const refillQuickBumps = computed(() => {
      if (refillModal.targetType === "coffee") return [250, 500, 1000, 2000];
      if (refillModal.hasPack && refillModal.usePack) return [1, 2, 3, 5];
      const pack = refillModal.packSize > 1 ? refillModal.packSize : 10;
      return Array.from(new Set([1, 5, pack, pack * 2])).sort((a, b) => a - b);
    });

    const refillConvertedQty = computed(() => {
      const entered = inputToMi(refillModal.qtyText);
      if (entered <= 0) return 0;
      return entered * (refillModal.hasPack && refillModal.usePack ? refillModal.packSize : 1);
    });

    const openCoffeeRefillModal = async () => {
      refillModal.open = true;
      refillModal.targetType = "coffee";
      refillModal.productId = "";
      refillModal.title = coffeeConfig.value.stockItem?.name || "بن قهوة";
      refillModal.unit = "غ";
      refillModal.hasPack = false;
      refillModal.packLabel = "ستيكة";
      refillModal.packSize = 1;
      refillModal.usePack = false;
      refillModal.qtyText = "";
      emit("modal-open");
      await nextTick();
      refillInputRef.value?.focus();
    };

    const openItemRefillModal = async (row) => {
      refillModal.open = true;
      refillModal.targetType = "item";
      refillModal.productId = row.product.id;
      refillModal.title = row.product.name;
      refillModal.unit = row.stockItem.unit;
      refillModal.hasPack = row.hasPack;
      refillModal.packLabel = row.packLabel;
      refillModal.packSize = row.packSize;
      refillModal.usePack = row.hasPack;
      refillModal.qtyText = "";
      emit("modal-open");
      await nextTick();
      refillInputRef.value?.focus();
    };

    const bumpRefillQty = (delta) => {
      const next = Math.max(0, inputToMi(refillModal.qtyText) + delta);
      refillModal.qtyText = next > 0 ? formatMi(next) : "";
    };

    const confirmRefillModal = () => {
      const qty = refillConvertedQty.value;
      if (qty <= 0) return emit("notify", { text: "أدخل كمية التزويد أولاً.", type: "err" });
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
      playFeedbackTone(true);
      emit("notify", { text: `✓ تم تسجيل تزويد \u2066+${formatMi(qty)}\u2069 ${refillModal.unit}.`, type: "ok" });
      resetTxId();
    };

    const removeRefillEntry = (idx) => {
      if (refillModal.targetType === "coffee") {
        handoverState.coffeeRefills.splice(idx, 1);
      } else if (Array.isArray(handoverState.refills[refillModal.productId])) {
        handoverState.refills[refillModal.productId].splice(idx, 1);
      }
      resetTxId();
    };

    const openSaleModal = async (p) => {
      saleModal.product = p;
      saleModal.qtyText = qtyByProduct[p.id] > 0 ? formatMi(qtyByProduct[p.id]) : "";
      emit("modal-open");
      await nextTick();
      saleInputRef.value?.focus();
    };

    const bumpSaleQty = (delta) => {
      const next = Math.max(0, Math.min(MAX_SALE_QTY, inputToMi(saleModal.qtyText) + delta));
      saleModal.qtyText = next > 0 ? formatMi(next) : "";
    };

    const confirmSaleModal = () => {
      if (!saleModal.product) return;
      const q = inputToMi(saleModal.qtyText);
      if (q <= 0) return emit("notify", { text: "أدخل كمية أكبر من صفر.", type: "err" });
      if (q > MAX_SALE_QTY) {
        return emit("notify", { text: `الكمية القصوى المسموحة هي \u2066${formatMi(MAX_SALE_QTY)}\u2069.`, type: "err" });
      }
      qtyByProduct[saleModal.product.id] = q;
      saleModal.product = null;
      playFeedbackTone(true);
      resetTxId();
    };

    const clearProductSale = (prodId) => {
      delete qtyByProduct[prodId];
      resetTxId();
    };

    const openDailyExpenseModal = () => {
      dailyExpModal.open = true;
      dailyExpModal.selectedTag = CONSUMABLE_QUICK_TAGS[0];
      dailyExpModal.amountText = "";
      emit("modal-open");
    };

    const bumpDailyExpAmount = (deltaMi) => {
      const next = Math.max(0, inputToMi(dailyExpModal.amountText) + deltaMi);
      dailyExpModal.amountText = next > 0 ? formatMi(next) : "";
    };

    const pushTaggedExpenseIfTyped = () => {
      const amt = inputToMi(dailyExpModal.amountText);
      if (amt <= 0) return false;
      expenses.value.push({
        label: dailyExpModal.selectedTag,
        amount_mi: amt,
        time: currentTimeHHMM(),
      });
      dailyExpModal.amountText = "";
      resetTxId();
      return true;
    };

    const selectDailyExpenseTag = (tag) => {
      pushTaggedExpenseIfTyped();
      dailyExpModal.selectedTag = tag;
    };

    const addDailyTaggedExpense = () => {
      if (!pushTaggedExpenseIfTyped()) {
        return emit("notify", { text: "أدخل المبلغ بالمليم أولاً.", type: "err" });
      }
      playFeedbackTone(true);
      emit("notify", { text: `✓ تمت إضافة ${dailyExpModal.selectedTag}.`, type: "ok" });
    };

    const finishDailyExpenseModal = () => {
      pushTaggedExpenseIfTyped();
      dailyExpModal.open = false;
      saveDraftNow();
    };

    const closeDailyExpenseModal = () => {
      dailyExpModal.open = false;
      dailyExpModal.amountText = "";
    };

    const addUnclassifiedExpense = () => {
      const amt = inputToMi(unclassifiedExpText.value);
      if (amt <= 0) return emit("notify", { text: "أدخل المبلغ بالمليم أولاً.", type: "err" });
      const label = String(unclassifiedExpLabel.value || "").trim() || "مصروف آخر";
      expenses.value.push({ label, amount_mi: amt, time: currentTimeHHMM() });
      unclassifiedExpText.value = "";
      unclassifiedExpLabel.value = "";
      playFeedbackTone(true);
      resetTxId();
    };

    const removeExpense = (idx) => {
      expenses.value.splice(idx, 1);
      resetTxId();
    };

    const loadReopenedShift = async (rs) => {
      if (!rs?.id) return;
      busy.value = true;
      try {
        const [sRes, eRes] = await Promise.all([
          supabase.from("shift_sales").select("*").eq("shift_id", rs.id),
          supabase.from("shift_expenses").select("*").eq("shift_id", rs.id),
        ]);
        if (sRes.error) throw sRes.error;
        if (eRes.error) throw eRes.error;

        resetLocalFields();
        reopenShiftId.value = rs.id;
        reopenOriginalShiftType.value = rs.shift_type;
        reopenWageMi.value = Number(rs.wage_mi ?? baseWorkerWageMi.value);
        workDate.value = rs.work_date;
        shiftType.value = (isWorkerOwnerPattern.value && (rs.shift_type === "morning" || rs.shift_type === "evening"))
          ? "half"
          : rs.shift_type;
        shiftNote.value = rs.note || "";
        clientTxId.value = generateTxId("sh");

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

        if (rs.handover_data) {
          handoverState.startedAt = rs.handover_data.started_at || "";
          if (rs.handover_data.coffee) {
            const c = rs.handover_data.coffee;
            handoverState.coffeeOpening = formatCountInput(c.opening_grams);
            handoverState.coffeeClosing = formatCountInput(c.closing_grams);
            handoverState.coffeeRefills = Array.isArray(c.refills_log) ? [...c.refills_log] : [];
          }
          if (Array.isArray(rs.handover_data.items)) {
            for (const item of rs.handover_data.items) {
              if (item.product_id) {
                handoverState.opening[item.product_id] = formatCountInput(item.opening_qty);
                handoverState.closing[item.product_id] = formatCountInput(item.closing_qty);
                if (Array.isArray(item.refills_log) && item.refills_log.length) {
                  handoverState.refills[item.product_id] = [...item.refills_log];
                }
              }
            }
          }
        }

        currentStep.value = 3;
        emit("notify", { text: "تم تحميل اليومية المُعاد فتحها للتعديل.", type: "ok" });
        scrollTopSmooth();
      } catch (e) {
        emit("notify", { text: recordBoardError("shift-board:loadReopened", e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    const cancelReopenEdit = () => {
      reopenShiftId.value = null;
      reopenOriginalShiftType.value = null;
      reopenWageMi.value = null;
      loadDraft();
      refreshCurrentDateSlots();
    };

    const confirmResetDraft = () => {
      resetConfirmOpen.value = true;
      emit("modal-open");
    };

    const executeResetDraft = () => {
      resetConfirmOpen.value = false;
      clearDraft();
      emit("notify", { text: "تم تصفير البيانات المحلية.", type: "ok" });
    };

    const openCloseModal = () => {
      if (!props.canWrite) {
        return emit("notify", { text: "وضع القراءة فقط مفعل حالياً.", type: "err" });
      }
      if (!reopenShiftId.value && isSlotBlocked(shiftType.value)) {
        return emit("notify", { text: "هذه الحصة مسجّلة مسبقاً في هذا التاريخ، اختر حصة أخرى أو يوماً موالياً.", type: "err" });
      }
      if (inputToMi(unclassifiedExpText.value) > 0) {
        return emit("notify", { text: "كتبت مبلغاً في «مصروف آخر» ولم تضغط على «إضافة».", type: "err" });
      }
      if (hasHandoverSection.value) {
        if (!validateClosingErrors()) return;
        if (coffeeConfig.value.active && coffeeSummary.value.isSplitOverflow) {
          return emit("notify", { text: "عدد القهاوي المسجّلة حسب النوع أكبر من إجمالي الميزان.", type: "err" });
        }
      }
      if (!recordedSalesList.value.length && !expenses.value.length) {
        if (incompleteHandoverItems.value.length) {
          return emit("notify", {
            text: "أدخل «الباقي» للأصناف المسجّلة في الصفحة 2 أولاً حتى تُحسب المبيعات.",
            type: "err",
          });
        }
        return emit("notify", { text: translateError("EMPTY_SHIFT"), type: "err" });
      }
      confirmIncompleteAck.value = false;
      closeModalOpen.value = true;
      emit("modal-open");
    };

    const resolveSubmitShiftType = () => {
      if (!isMultiShiftPattern.value) return "full";
      if (isWorkerOwnerPattern.value) {
        if (shiftType.value === "full") return "full";
        if (reopenShiftId.value && reopenOriginalShiftType.value) {
          return reopenOriginalShiftType.value;
        }
        return !takenSlots.value.includes("morning") ? "morning" : "evening";
      }
      return shiftType.value;
    };

    const executeSubmit = async () => {
      if (incompleteHandoverItems.value.length && !confirmIncompleteAck.value) {
        return emit("notify", { text: "أكمل «الباقي» للأصناف الناقصة أو أكّد المتابعة بدونها.", type: "err" });
      }
      if (!navigator.onLine) {
        return emit("notify", { text: "الهاتف غير متصل بالإنترنت — بياناتك محفوظة محلياً ولن تضيع.", type: "err" });
      }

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
      if (hasHandoverSection.value) {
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
            scope: "shift_allocation",
            started_at: handoverState.startedAt || new Date(getServerNowMs()).toISOString(),
            ended_at: new Date(getServerNowMs()).toISOString(),
            coffee: coffeePayload,
            items,
          };
        }
      }

      if (!clientTxId.value) clientTxId.value = generateTxId(isWorker.value ? "sh" : "csh");
      saveDraftNow();

      const snapDate = workDate.value;
      const snapNet = shiftNetMi.value;
      const snapSales = salesTotalMi.value;
      const snapExp = expensesTotalMi.value;
      const wasReopen = Boolean(reopenShiftId.value);
      const finalShiftType = resolveSubmitShiftType();

      sanitizeSelectedWorker();

      busy.value = true;
      try {
        await callRpc("submit_shift_with_handover", {
          p_client_tx_id: clientTxId.value,
          p_work_date: workDate.value,
          p_shift_type: finalShiftType,
          p_sales: salesPayload,
          p_expenses: expensesPayload,
          p_note: shiftNote.value,
          p_session_version: isWorker.value ? (props.member?.session_version ?? null) : null,
          p_reopen_shift_id: isWorker.value ? (reopenShiftId.value || null) : null,
          p_cafe_id: props.cafe.id,
          p_worker_member_id: isOwnerWithWorker.value ? (selectedWorkerId.value || null) : null,
          p_auto_approve: isOwner.value,
          p_handover: handoverPayload,
        });

        closeModalOpen.value = false;
        playFeedbackTone(true);

        if (wasReopen) {
          reopenShiftId.value = null;
          reopenOriginalShiftType.value = null;
          reopenWageMi.value = null;
          loadDraft();
        } else {
          clearDraft();
        }

        if (isOwner.value) {
          emit("notify", { text: "تم إغلاق الكاسة وحفظ اليومية واعتمادها بنجاح.", type: "ok" });
          emit("saved");
        } else {
          await loadWorkerTakenSlots();
          emit("submitted", {
            date: snapDate,
            netMi: snapNet,
            salesMi: snapSales,
            expensesMi: snapExp,
          });
        }
      } catch (e) {
        if (isWorker.value && String(e?.message || "").includes("SESSION_RESET")) {
          emit("session-reset");
        }
        emit("notify", { text: recordBoardError("shift-board:submit", e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    const closeTopModal = () => {
      if (resetConfirmOpen.value) { resetConfirmOpen.value = false; return true; }
      if (closeModalOpen.value) {
        if (!busy.value) closeModalOpen.value = false;
        return true;
      }
      if (refillModal.open) { refillModal.open = false; return true; }
      if (dailyExpModal.open) { closeDailyExpenseModal(); return true; }
      if (saleModal.product) { saleModal.product = null; return true; }
      return false;
    };

    expose({
      closeTopModal,
      loadReopenedShift,
      refreshTakenSlots: refreshCurrentDateSlots,
      isEditingReopen: () => Boolean(reopenShiftId.value),
    });

    watch(
      () => `${props.cafe?.id || ""}|${props.member?.id || ""}`,
      () => {
        loadDraft();
        refreshCurrentDateSlots();
      }
    );

    watch(() => props.activeWorkers, sanitizeSelectedWorker);

    watch(() => props.serverDate, (nextDate) => {
      if (!nextDate || reopenShiftId.value) return;
      if (!hasDraftData.value) {
        workDate.value = isOwner.value ? findNextAvailableOwnerDate(nextDate) : nextDate;
        pickDefaultShiftType();
        refreshCurrentDateSlots();
      }
    });

    watch(() => props.monthShifts, () => {
      if (!isOwner.value || reopenShiftId.value || hasDraftData.value) return;
      if (isOwnerDateInLoadedMonth(workDate.value)) {
        if (isOwnerDateFullyBlocked(workDate.value)) {
          workDate.value = findNextAvailableOwnerDate(workDate.value);
          pickDefaultShiftType();
        } else if (isSlotBlocked(shiftType.value)) {
          pickDefaultShiftType();
        }
      }
    });

    watch([salesTotalMi, hasDraftData], emitDraftSummary);

    onMounted(() => {
      window.addEventListener("pagehide", flushPendingDraft);
      loadDraft();
      refreshCurrentDateSlots();
    });

    onUnmounted(() => {
      flushPendingDraft();
      window.removeEventListener("pagehide", flushPendingDraft);
    });

    return {
      CONSUMABLE_QUICK_TAGS,
      QUICK_EXP_BUMPS,
      formatWorkDateAr,
      isWorker,
      isOwner,
      busy,
      currentStep,
      viewStep,
      workDate,
      shiftType,
      allowedShiftTypes,
      takenSlots,
      isSlotBlocked,
      isCurrentDateFullyBlocked,
      isYesterdayDraft,
      reopenShiftId,
      selectedWorkerId,
      shiftNote,
      hasStock,
      isMultiShiftPattern,
      isWorkerOwnerPattern,
      isOwnerWithWorker,
      isFullDoubleWagePattern,
      coffeeConfig,
      coffeeSummary,
      coffeeOpeningSmallWarning,
      coffeeClosingSmallWarning,
      shiftCountSplit,
      hasHandoverSection,
      handoverState,
      handoverRows,
      hasAnyOpeningInput,
      hasAnyClosingInput,
      incompleteHandoverItems,
      isAutoCalculatedProduct,
      qtyByProduct,
      expenses,
      unclassifiedExpText,
      unclassifiedExpLabel,
      recordedSalesList,
      salesTotalMi,
      expensesTotalMi,
      effectiveWageMi,
      shiftNetMi,
      hasDraftData,
      saleInputRef,
      saleModal,
      refillInputRef,
      refillModal,
      refillModalLog,
      refillQuickBumps,
      refillConvertedQty,
      dailyExpModal,
      closeModalOpen,
      confirmIncompleteAck,
      resetConfirmOpen,
      formatMi,
      inputToMi,
      formatSpacedIntInput,
      shiftTypeLabel,
      productCategoryClass,
      productPriceMi,
      productStockFooter,
      selectShiftType,
      selectAssistantWorker,
      onWorkDateChange,
      jumpToNextAvailableDate,
      discardYesterdayDraft,
      saveOpeningAndNext,
      goToAccountingStep,
      goToStep,
      onWizardStepClick,
      onCoffeeWeightInput,
      bumpCoffeeWeight,
      changeSplitCoffeeQty,
      setSplitCoffeeQty,
      onHandoverInput,
      bumpHandoverVal,
      openCoffeeRefillModal,
      openItemRefillModal,
      bumpRefillQty,
      confirmRefillModal,
      removeRefillEntry,
      openSaleModal,
      bumpSaleQty,
      confirmSaleModal,
      clearProductSale,
      openDailyExpenseModal,
      selectDailyExpenseTag,
      bumpDailyExpAmount,
      addDailyTaggedExpense,
      finishDailyExpenseModal,
      closeDailyExpenseModal,
      addUnclassifiedExpense,
      removeExpense,
      cancelReopenEdit,
      confirmResetDraft,
      executeResetDraft,
      openCloseModal,
      executeSubmit,
      resetTxId,
    };
  },
  template: `
    <div>
      <!-- شريط تعديل يومية مُعاد فتحها -->
      <div v-if="reopenShiftId" class="cc-alert">
        <div class="row" style="gap:6px;">
          <strong>تعديل يومية مُعاد فتحها (<bdi class="num-ltr">{{ workDate }}</bdi>)</strong>
          <div class="row" style="gap:5px;">
            <button
              v-if="hasHandoverSection && viewStep === 3"
              type="button"
              class="btn btn-sm btn-primary"
              @click="goToStep(2)"
            >
              تعديل الجرد
            </button>
            <button type="button" class="btn btn-sm btn-outline" @click="cancelReopenEdit">إلغاء</button>
          </div>
        </div>
      </div>

      <!-- تنبيه مسوّدة الأمس (بعد منتصف الليل) -->
      <div v-if="isYesterdayDraft" class="cc-alert" style="font-size:0.82rem;">
        <div class="row" style="gap:8px;">
          <span>🌙 تواصل العمل على مسوّدة وردية أمس (<strong class="num-ltr">{{ workDate }}</strong>).</span>
          <button type="button" class="btn btn-sm btn-outline" @click="discardYesterdayDraft">بدء يوم جديد</button>
        </div>
      </div>

      <!-- شريط المراحل الـ 3 (يظهر للمالك كمؤشّر تقدّم مع منع القفز للأمام) -->
      <div v-if="hasHandoverSection && isOwner" class="cc-sb-wizard">
        <button
          type="button"
          class="cc-sb-step-btn"
          :class="{ 'cc-tap': viewStep > 1, active: viewStep === 1, done: viewStep > 1 && hasAnyOpeningInput }"
          @click="onWizardStepClick(1)"
        >
          <strong>{{ viewStep > 1 && hasAnyOpeningInput ? '✓ 1. البداية' : '1. البداية' }}</strong>
          <small>المستلم</small>
        </button>

        <button
          type="button"
          class="cc-sb-step-btn"
          :class="{ 'cc-tap': viewStep > 2, active: viewStep === 2, done: viewStep === 3 && hasAnyClosingInput }"
          :disabled="viewStep < 2"
          @click="onWizardStepClick(2)"
        >
          <strong>{{ viewStep < 2 ? '🔒 2. الباقي' : (viewStep === 3 && hasAnyClosingInput ? '✓ 2. الباقي' : '2. الباقي') }}</strong>
          <small>+ التزويد</small>
        </button>

        <button
          type="button"
          class="cc-sb-step-btn"
          :class="{ active: viewStep === 3 }"
          :disabled="viewStep < 3"
          @click="onWizardStepClick(3)"
        >
          <strong>{{ viewStep < 3 ? '🔒 3. المحاسبة' : '3. المحاسبة' }}</strong>
          <small>البقية والمصاريف</small>
        </button>
      </div>

      <!-- =============================================================== -->
      <!-- الصفحة 1: بداية الوردية (التاريخ + الحصّة + المستلم فقط)        -->
      <!-- =============================================================== -->
      <template v-if="viewStep === 1">
        <div class="card" style="padding:10px 12px;">
          <div v-if="isWorker" class="cc-sb-date-bar">
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              <span style="font-size:1.15rem;">📅</span>
              <div style="min-width:0;">
                <div style="font-size:0.9rem; font-weight:800; color:var(--primary-dark);">{{ formatWorkDateAr(workDate) }}</div>
                <div class="muted" style="font-size:0.75rem; font-weight:700;">
                  <bdi class="num-ltr">{{ workDate }}</bdi>
                  <span v-if="reopenShiftId" style="color:var(--warn); margin-right:4px;">• تعديل</span>
                </div>
              </div>
            </div>
            <div class="cc-sb-wage-pill" :class="{ double: isFullDoubleWagePattern && shiftType === 'full' }">
              <span style="display:block; font-size:0.68rem; color:var(--muted); font-weight:700;">
                <template v-if="isFullDoubleWagePattern && shiftType === 'full'">أجر يوم كامل (<bdi class="num-ltr">×2</bdi>)</template>
                <template v-else>الأجر</template>
              </span>
              <strong style="font-size:0.8rem; color:var(--primary-dark);"><bdi class="num-ltr">{{ formatMi(effectiveWageMi) }}</bdi> مي</strong>
            </div>
          </div>

          <div v-else class="row" style="gap:8px; flex-wrap:nowrap; align-items:flex-end;">
            <div style="flex:1; min-width:0;">
              <div style="font-size:0.78rem; font-weight:800; color:var(--primary-dark); margin-bottom:4px;">
                📅 {{ formatWorkDateAr(workDate) }} <span class="cc-sb-date-hint">(اضغط للتغيير)</span>
              </div>
              <div class="cc-sb-date-wrap">
                <span class="cc-sb-date-ico">📅</span>
                <input
                  type="date"
                  v-model="workDate"
                  @change="onWorkDateChange"
                  class="ltr cc-sb-date-input"
                />
              </div>
            </div>
            <button
              v-if="hasDraftData"
              type="button"
              class="btn btn-sm btn-danger-soft"
              style="height:44px;"
              @click="confirmResetDraft"
            >
              تصفير
            </button>
          </div>

          <div v-if="isMultiShiftPattern" style="margin-top:9px;">
            <div
              class="cc-segment"
              :style="{ display: 'grid', gridTemplateColumns: 'repeat(' + allowedShiftTypes.length + ', minmax(0, 1fr))', margin: 0 }"
            >
              <button
                type="button"
                v-for="opt in allowedShiftTypes"
                :key="opt.val"
                class="cc-seg-btn cc-tap"
                :class="{ active: shiftType === opt.val }"
                :disabled="Boolean(reopenShiftId)"
                style="padding:8px 4px; font-size:0.84rem;"
                @click="selectShiftType(opt.val)"
              >
                {{ opt.label }}<span v-if="isSlotBlocked(opt.val)" style="color:var(--warn); margin-right:2px;">•</span>
              </button>
            </div>
          </div>

          <div v-if="isOwnerWithWorker" style="margin-top:8px;">
            <div class="muted" style="font-size:0.76rem; margin-bottom:4px;">احتساب أجر العامل المساعد اليوم:</div>
            <div class="cc-chips" style="margin:0;">
              <button
                type="button"
                class="cc-chip cc-tap"
                :class="{ active: selectedWorkerId === '' }"
                @click="selectAssistantWorker('')"
              >
                بدون أجر
              </button>
              <button
                type="button"
                v-for="w in activeWorkers"
                :key="w.id"
                class="cc-chip cc-tap"
                :class="{ active: selectedWorkerId === w.id }"
                @click="selectAssistantWorker(w.id)"
              >
                {{ w.display_name }} (<bdi class="num-ltr">{{ formatMi(w.default_wage_mi) }}</bdi> مي)
              </button>
            </div>
          </div>

          <div v-if="isSlotBlocked(shiftType) && !reopenShiftId" class="row" style="margin-top:7px; gap:6px;">
            <span style="font-size:0.78rem; color:var(--danger); font-weight:700; flex:1;">
              <template v-if="takenSlots.includes('full')">⚠️ تم تسجيل «يوم كامل» مسبقاً لهذا التاريخ.</template>
              <template v-else-if="isCurrentDateFullyBlocked">⚠️ تم تسجيل جميع حصص هذا اليوم مسبقاً.</template>
              <template v-else-if="shiftType === 'full'">⚠️ لا يمكن اختيار «يوم كامل» لوجود حصّة مسجّلة مسبقاً.</template>
              <template v-else>⚠️ توجد يومية مسجّلة مسبقاً لهذه الحصّة.</template>
            </span>
            <button
              v-if="isOwner && isCurrentDateFullyBlocked"
              type="button"
              class="btn btn-sm btn-primary"
              @click="jumpToNextAvailableDate"
            >
              اليوم الموالي ⬅
            </button>
          </div>
        </div>

        <div class="card">
          <div class="row" style="margin-bottom:10px;">
            <div>
              <strong style="font-size:0.98rem;">📦 بداية الوردية (المستلم)</strong>
              <div class="muted" style="font-size:0.76rem;">
                أدخل ما استلمته في بداية العمل ثم اضغط حفظ
              </div>
            </div>
            <span class="cc-sb-local-tag">💾 ذاكرة الهاتف</span>
          </div>

          <div v-if="coffeeConfig.active" class="cc-sb-coffee">
            <div style="margin-bottom:8px;">
              <strong style="font-size:0.95rem; color:var(--primary-dark);">
                ☕ {{ coffeeConfig.stockItem?.name || 'بن قهوة' }} (بالغرام)
              </strong>
              <div class="muted" style="font-size:0.74rem;">
                الدوزة: <strong class="num-ltr">{{ coffeeConfig.yieldPerKg }}</strong> قهوة / كغ • <bdi class="num-ltr">1</bdi> كغ = <bdi class="num-ltr">1 000</bdi> غ
              </div>
            </div>

            <label style="display:block; font-size:0.78rem; color:var(--primary-dark); font-weight:700; margin-bottom:5px;">
              الوزن المستلم في البداية (غ)
            </label>
            <div class="cc-sb-stepper">
              <button type="button" class="cc-step-btn cc-sb-step-action cc-tap" @click="bumpCoffeeWeight('coffeeOpening', -100)">
                <bdi class="num-ltr">-100</bdi>
              </button>
              <input
                type="tel"
                inputmode="numeric"
                class="cc-sb-qty-input"
                :value="handoverState.coffeeOpening"
                @input="onCoffeeWeightInput('coffeeOpening', $event.target.value)"
                placeholder="1 500"
              />
              <button type="button" class="cc-step-btn plus cc-sb-step-action cc-tap" @click="bumpCoffeeWeight('coffeeOpening', 500)">
                <bdi class="num-ltr">+500</bdi>
              </button>
              <button type="button" class="cc-step-btn plus cc-sb-step-action cc-tap" @click="bumpCoffeeWeight('coffeeOpening', 1000)">
                <bdi class="num-ltr">+1</bdi>&nbsp;كغ
              </button>
            </div>

            <div
              v-if="coffeeOpeningSmallWarning"
              style="margin-top:7px; padding:6px 9px; border-radius:9px; background:var(--warn-soft); color:#92400e; font-size:0.76rem; font-weight:700;"
            >
              ⚠️ تذكير: الوزن يُكتب <strong>بالغرام</strong> (مثلاً <bdi class="num-ltr">1</bdi> كغ = <bdi class="num-ltr">1 000</bdi> غ).
            </div>
          </div>

          <div
            v-for="row in handoverRows"
            :key="row.product.id"
            class="cc-sb-row"
            :class="{ 'has-consumed': row.hasOpening && row.openVal > 0 }"
          >
            <div class="row" style="margin-bottom:7px; gap:6px;">
              <div style="min-width:0;">
                <strong style="font-size:0.95rem;">{{ row.product.name }}</strong>
                <div class="muted" style="font-size:0.74rem;">
                  <bdi class="num-ltr">{{ formatMi(productPriceMi(row.product)) }}</bdi> مي / {{ row.stockItem.unit }}
                </div>
              </div>

              <button
                v-if="row.hasPack"
                type="button"
                class="cc-sb-pack-btn cc-tap"
                @click="bumpHandoverVal('opening', row.product.id, row.packSize)"
              >
                <bdi class="num-ltr">+1</bdi> {{ row.packLabel }} (<bdi class="num-ltr">+{{ row.packSize }}</bdi>)
              </button>
            </div>

            <div class="cc-sb-stepper">
              <button type="button" class="cc-step-btn cc-sb-step-action cc-tap" @click="bumpHandoverVal('opening', row.product.id, -1)">
                <bdi class="num-ltr">-</bdi>
              </button>
              <input
                type="tel"
                inputmode="numeric"
                class="cc-sb-qty-input"
                :value="handoverState.opening[row.product.id] ?? ''"
                @input="onHandoverInput('opening', row.product.id, $event.target.value)"
                :placeholder="'0 (' + row.stockItem.unit + ')'"
              />
              <button type="button" class="cc-step-btn plus cc-sb-step-action cc-tap" @click="bumpHandoverVal('opening', row.product.id, 1)">
                <bdi class="num-ltr">+1</bdi>
              </button>
              <button
                v-if="!row.hasPack"
                type="button"
                class="cc-step-btn plus cc-sb-step-action cc-tap"
                @click="bumpHandoverVal('opening', row.product.id, 5)"
              >
                <bdi class="num-ltr">+5</bdi>
              </button>
            </div>

            <div
              v-if="row.openBreakdown"
              style="margin-top:5px; font-size:0.76rem; color:var(--primary-dark); font-weight:700;"
            >
              = <bdi class="num-ltr">{{ formatMi(row.openBreakdown.packs) }}</bdi> {{ row.packLabel }}<template v-if="row.openBreakdown.rem > 0"> و <bdi class="num-ltr">{{ formatMi(row.openBreakdown.rem) }}</bdi> {{ row.stockItem.unit }}</template>
            </div>
          </div>

          <button
            type="button"
            class="btn btn-primary btn-block"
            style="min-height:48px; font-size:0.96rem; margin-top:6px;"
            @click="saveOpeningAndNext"
          >
            💾 حفظ البداية والمتابعة للباقي ⬅
          </button>

          <button
            v-if="!hasAnyOpeningInput"
            type="button"
            class="btn btn-outline btn-block"
            style="margin-top:8px; font-size:0.84rem;"
            @click="goToStep(3)"
          >
            تخطّي الجرد ← الانتقال للمحاسبة
          </button>
        </div>
      </template>

      <!-- =============================================================== -->
      <!-- الصفحة 2: نهاية الوردية (الباقي + التزويد أثناء العمل)          -->
      <!-- =============================================================== -->
      <template v-else-if="viewStep === 2">
        <div class="card" style="padding:10px 12px;">
          <div class="row" style="gap:8px;">
            <div style="min-width:0;">
              <strong style="font-size:0.88rem; color:var(--primary-dark);">
                📅 {{ formatWorkDateAr(workDate) }}
              </strong>
              <div class="muted" style="font-size:0.75rem;">
                {{ shiftTypeLabel(shiftType) }} • بداية الوردية محفوظة في الهاتف
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" @click="goToStep(1)">
              ✏️ تعديل البداية
            </button>
          </div>
        </div>

        <div class="card">
          <div style="margin-bottom:10px;">
            <strong style="font-size:0.98rem;">📦 ما بقي في نهاية الوردية</strong>
            <div class="muted" style="font-size:0.76rem;">
              أدخل الباقي الآن (وسجّل أي «+ تزويد» وصلك أثناء العمل)
            </div>
          </div>

          <div
            v-if="coffeeConfig.active"
            class="cc-sb-coffee"
            :class="{ 'has-error': coffeeSummary.isWeightInvalid }"
          >
            <div class="row" style="margin-bottom:8px;">
              <div>
                <strong style="font-size:0.95rem; color:var(--primary-dark);">
                  ☕ {{ coffeeConfig.stockItem?.name || 'بن قهوة' }} (بالغرام)
                </strong>
                <div class="muted" style="font-size:0.76rem; margin-top:2px;">
                  المستلم: <strong class="num-ltr">{{ formatMi(coffeeSummary.openVal) }}</strong> غ
                  <span v-if="coffeeSummary.refillVal > 0" style="color:var(--primary-dark);">
                    • تزويد: <strong class="num-ltr">+{{ formatMi(coffeeSummary.refillVal) }}</strong> غ
                  </span>
                </div>
              </div>
              <button type="button" class="cc-sb-refill-btn cc-tap" @click="openCoffeeRefillModal">
                + تزويد
              </button>
            </div>

            <label style="display:block; font-size:0.78rem; color:var(--primary-dark); font-weight:700; margin-bottom:5px;">
              الوزن الباقي الآن (غ)
            </label>
            <div class="cc-sb-stepper">
              <button type="button" class="cc-step-btn cc-sb-step-action cc-tap" @click="bumpCoffeeWeight('coffeeClosing', -50)">
                <bdi class="num-ltr">-50</bdi>
              </button>
              <input
                type="tel"
                inputmode="numeric"
                class="cc-sb-qty-input"
                :value="handoverState.coffeeClosing"
                @input="onCoffeeWeightInput('coffeeClosing', $event.target.value)"
                placeholder="0"
              />
              <button type="button" class="cc-step-btn plus cc-sb-step-action cc-tap" @click="bumpCoffeeWeight('coffeeClosing', 50)">
                <bdi class="num-ltr">+50</bdi>
              </button>
              <button type="button" class="cc-step-btn plus cc-sb-step-action cc-tap" @click="bumpCoffeeWeight('coffeeClosing', 500)">
                <bdi class="num-ltr">+500</bdi>
              </button>
            </div>

            <div
              v-if="coffeeClosingSmallWarning"
              style="margin-top:7px; padding:6px 9px; border-radius:9px; background:var(--warn-soft); color:#92400e; font-size:0.76rem; font-weight:700;"
            >
              ⚠️ تذكير: الوزن يُكتب <strong>بالغرام</strong> (مثلاً <bdi class="num-ltr">1</bdi> كغ = <bdi class="num-ltr">1 000</bdi> غ).
            </div>

            <div style="margin-top:8px; font-size:0.82rem;">
              <strong v-if="coffeeSummary.isWeightInvalid" style="color:var(--danger);">
                ⚠️ الباقي أكبر من المستلم والتزويد (<bdi class="num-ltr">+{{ formatMi(Math.abs(coffeeSummary.consumedGrams)) }}</bdi> غ)
              </strong>
              <div v-else-if="coffeeSummary.hasBoth" class="row" style="gap:6px;">
                <span class="muted">مستهلك: <strong class="num-ltr">{{ formatMi(coffeeSummary.consumedGrams) }}</strong> غ</span>
                <strong style="color:var(--ok);">
                  ← <bdi class="num-ltr">{{ coffeeSummary.totalCups }}</bdi> قهوة
                </strong>
              </div>
              <div v-else-if="!coffeeSummary.hasOpening" class="muted" style="font-size:0.75rem; color:var(--warn);">
                لم يُسجّل وزن المستلم في البداية.
              </div>
              <div v-else class="muted" style="font-size:0.75rem;">
                أدخل الوزن الباقي (أو <bdi class="num-ltr">0</bdi> إن فرغت المطحنة) لحساب عدد القهاوي تلقائياً.
              </div>
            </div>
          </div>

          <div
            v-for="row in handoverRows"
            :key="row.product.id"
            class="cc-sb-row"
            :class="{ 'has-consumed': row.consumed > 0, 'has-error': row.isInvalid }"
          >
            <div class="row" style="margin-bottom:7px; gap:6px;">
              <div style="min-width:0;">
                <strong style="font-size:0.95rem;">{{ row.product.name }}</strong>
                <div class="muted" style="font-size:0.75rem; margin-top:2px;">
                  المستلم: <strong class="num-ltr">{{ row.hasOpening ? formatMi(row.openVal) : 0 }}</strong> {{ row.stockItem.unit }}
                  <span v-if="row.added > 0" style="color:var(--primary-dark);">
                    • تزويد: <strong class="num-ltr">+{{ formatMi(row.added) }}</strong>
                  </span>
                </div>
              </div>
              <button type="button" class="cc-sb-refill-btn cc-tap" @click="openItemRefillModal(row)">
                + تزويد
              </button>
            </div>

            <div class="cc-sb-stepper">
              <button type="button" class="cc-step-btn cc-sb-step-action cc-tap" @click="bumpHandoverVal('closing', row.product.id, -1)">
                <bdi class="num-ltr">-</bdi>
              </button>
              <input
                type="tel"
                inputmode="numeric"
                class="cc-sb-qty-input"
                :value="handoverState.closing[row.product.id] ?? ''"
                @input="onHandoverInput('closing', row.product.id, $event.target.value)"
                :placeholder="'0 (' + row.stockItem.unit + ')'"
              />
              <button type="button" class="cc-step-btn plus cc-sb-step-action cc-tap" @click="bumpHandoverVal('closing', row.product.id, 1)">
                <bdi class="num-ltr">+1</bdi>
              </button>
              <button
                v-if="row.hasPack"
                type="button"
                class="cc-sb-pack-btn cc-tap"
                style="height:46px;"
                @click="bumpHandoverVal('closing', row.product.id, row.packSize)"
              >
                <bdi class="num-ltr">+1</bdi> {{ row.packLabel }}
              </button>
            </div>

            <div
              v-if="row.closeBreakdown"
              style="margin-top:4px; font-size:0.75rem; color:var(--primary-dark); font-weight:700;"
            >
              الباقي = <bdi class="num-ltr">{{ formatMi(row.closeBreakdown.packs) }}</bdi> {{ row.packLabel }}<template v-if="row.closeBreakdown.rem > 0"> و <bdi class="num-ltr">{{ formatMi(row.closeBreakdown.rem) }}</bdi> {{ row.stockItem.unit }}</template>
            </div>

            <div class="row" style="margin-top:6px; font-size:0.79rem;">
              <span v-if="!row.hasOpening" class="muted" style="font-size:0.73rem;">لم يُسجّل مستلم</span>
              <span v-else class="muted" style="font-size:0.73rem;">
                <bdi class="num-ltr">{{ formatMi(productPriceMi(row.product)) }}</bdi> مي / {{ row.stockItem.unit }}
              </span>

              <strong v-if="row.isInvalid" style="color:var(--danger);">
                ⚠️ الباقي أكبر من المستلم
              </strong>
              <strong v-else-if="row.hasBoth && row.consumed > 0" style="color:var(--ok);">
                مباع: <bdi class="num-ltr">{{ formatMi(row.consumed) }}</bdi> ← <bdi class="num-ltr">{{ formatMi(row.totalMi) }}</bdi> مي
              </strong>
              <span v-else class="muted">
                <template v-if="row.hasBoth">مباع: <bdi class="num-ltr">0</bdi></template>
                <template v-else>أدخل الباقي</template>
              </span>
            </div>
          </div>

          <div class="cc-sb-nav-bar">
            <button type="button" class="btn btn-outline" style="flex:1;" @click="goToStep(1)">
              ⬅ البداية
            </button>
            <button
              type="button"
              class="btn btn-primary"
              style="flex:2; min-height:46px; font-size:0.95rem;"
              @click="goToAccountingStep"
            >
              المتابعة للمحاسبة ⬅
            </button>
          </div>
        </div>
      </template>

      <!-- =============================================================== -->
      <!-- الصفحة 3: المحاسبة (الملخّص + بقية المواد + المصاريف + الإرسال) -->
      <!-- =============================================================== -->
      <template v-else>
        <div class="cc-sb-hero">
          <div class="cc-sb-hero-top">
            <span class="cc-sb-lbl">{{ isWorker ? 'الصافي المودع لليومية' : 'صافي الكاسة الحالية' }}</span>
            <div class="cc-sb-val" :style="{ color: shiftNetMi < 0 ? '#fecaca' : '#ffffff' }">
              <bdi class="num-ltr">{{ formatMi(shiftNetMi) }}</bdi> <small>مي</small>
            </div>
          </div>
          <div class="cc-sb-split">
            <div>
              <span class="cc-sb-lbl">المبيعات ▲</span>
              <strong><bdi class="num-ltr">{{ formatMi(salesTotalMi) }}</bdi> مي</strong>
            </div>
            <div>
              <span class="cc-sb-lbl">{{ effectiveWageMi > 0 ? 'المصاريف + الأجر ▼' : 'المصاريف ▼' }}</span>
              <strong><bdi class="num-ltr">{{ formatMi(expensesTotalMi + effectiveWageMi) }}</bdi> مي</strong>
            </div>
          </div>
        </div>

        <div v-if="!hasHandoverSection" class="card" style="padding:10px 12px;">
          <div v-if="isWorker" class="cc-sb-date-bar">
            <div style="display:flex; align-items:center; gap:8px; min-width:0;">
              <span style="font-size:1.15rem;">📅</span>
              <div style="min-width:0;">
                <div style="font-size:0.9rem; font-weight:800; color:var(--primary-dark);">{{ formatWorkDateAr(workDate) }}</div>
                <div class="muted" style="font-size:0.75rem; font-weight:700;">
                  <bdi class="num-ltr">{{ workDate }}</bdi>
                  <span v-if="reopenShiftId" style="color:var(--warn); margin-right:4px;">• تعديل</span>
                </div>
              </div>
            </div>
            <div class="cc-sb-wage-pill" :class="{ double: isFullDoubleWagePattern && shiftType === 'full' }">
              <span style="display:block; font-size:0.68rem; color:var(--muted); font-weight:700;">
                <template v-if="isFullDoubleWagePattern && shiftType === 'full'">أجر يوم كامل (<bdi class="num-ltr">×2</bdi>)</template>
                <template v-else>الأجر</template>
              </span>
              <strong style="font-size:0.8rem; color:var(--primary-dark);"><bdi class="num-ltr">{{ formatMi(effectiveWageMi) }}</bdi> مي</strong>
            </div>
          </div>

          <div v-else class="row" style="gap:8px; flex-wrap:nowrap; align-items:flex-end;">
            <div style="flex:1; min-width:0;">
              <div style="font-size:0.78rem; font-weight:800; color:var(--primary-dark); margin-bottom:4px;">
                📅 {{ formatWorkDateAr(workDate) }} <span class="cc-sb-date-hint">(اضغط للتغيير)</span>
              </div>
              <div class="cc-sb-date-wrap">
                <span class="cc-sb-date-ico">📅</span>
                <input
                  type="date"
                  v-model="workDate"
                  @change="onWorkDateChange"
                  class="ltr cc-sb-date-input"
                />
              </div>
            </div>
            <button
              v-if="hasDraftData"
              type="button"
              class="btn btn-sm btn-danger-soft"
              style="height:44px;"
              @click="confirmResetDraft"
            >
              تصفير
            </button>
          </div>

          <div v-if="isMultiShiftPattern" style="margin-top:9px;">
            <div
              class="cc-segment"
              :style="{ display: 'grid', gridTemplateColumns: 'repeat(' + allowedShiftTypes.length + ', minmax(0, 1fr))', margin: 0 }"
            >
              <button
                type="button"
                v-for="opt in allowedShiftTypes"
                :key="opt.val"
                class="cc-seg-btn cc-tap"
                :class="{ active: shiftType === opt.val }"
                :disabled="Boolean(reopenShiftId)"
                style="padding:8px 4px; font-size:0.84rem;"
                @click="selectShiftType(opt.val)"
              >
                {{ opt.label }}<span v-if="isSlotBlocked(opt.val)" style="color:var(--warn); margin-right:2px;">•</span>
              </button>
            </div>
          </div>

          <div v-if="isOwnerWithWorker" style="margin-top:8px;">
            <div class="muted" style="font-size:0.76rem; margin-bottom:4px;">احتساب أجر العامل المساعد اليوم:</div>
            <div class="cc-chips" style="margin:0;">
              <button
                type="button"
                class="cc-chip cc-tap"
                :class="{ active: selectedWorkerId === '' }"
                @click="selectAssistantWorker('')"
              >
                بدون أجر
              </button>
              <button
                type="button"
                v-for="w in activeWorkers"
                :key="w.id"
                class="cc-chip cc-tap"
                :class="{ active: selectedWorkerId === w.id }"
                @click="selectAssistantWorker(w.id)"
              >
                {{ w.display_name }} (<bdi class="num-ltr">{{ formatMi(w.default_wage_mi) }}</bdi> مي)
              </button>
            </div>
          </div>

          <div v-if="isSlotBlocked(shiftType) && !reopenShiftId" class="row" style="margin-top:7px; gap:6px;">
            <span style="font-size:0.78rem; color:var(--danger); font-weight:700; flex:1;">
              <template v-if="takenSlots.includes('full')">⚠️ تم تسجيل «يوم كامل» مسبقاً لهذا التاريخ.</template>
              <template v-else-if="isCurrentDateFullyBlocked">⚠️ تم تسجيل جميع حصص هذا اليوم مسبقاً.</template>
              <template v-else-if="shiftType === 'full'">⚠️ لا يمكن اختيار «يوم كامل» لوجود حصّة مسجّلة مسبقاً.</template>
              <template v-else>⚠️ توجد يومية مسجّلة مسبقاً لهذه الحصّة.</template>
            </span>
            <button
              v-if="isOwner && isCurrentDateFullyBlocked"
              type="button"
              class="btn btn-sm btn-primary"
              @click="jumpToNextAvailableDate"
            >
              اليوم الموالي ⬅
            </button>
          </div>
        </div>

        <div v-if="incompleteHandoverItems.length" class="cc-alert" style="font-size:0.82rem;">
          <div class="row" style="gap:8px;">
            <span>⚠️ لم تُدخل «الباقي» لـ: <strong>{{ incompleteHandoverItems.join('، ') }}</strong></span>
            <button type="button" class="btn btn-sm btn-primary" @click="goToStep(2)">إكمال</button>
          </div>
        </div>

        <div
          v-if="hasHandoverSection && coffeeConfig.active && coffeeConfig.mode === 'weight_split'"
          class="cc-sb-coffee"
          :class="{ 'has-error': coffeeSummary.isSplitOverflow }"
        >
          <div class="row" style="margin-bottom:6px;">
            <strong style="font-size:0.93rem; color:var(--primary-dark);">☕ تفصيل أنواع القهوة</strong>
            <span v-if="coffeeSummary.hasBoth" class="badge badge-info">
              إجمالي الميزان: <bdi class="num-ltr">{{ coffeeSummary.totalCups }}</bdi> قهوة
            </span>
            <button v-else type="button" class="btn btn-sm btn-outline" @click="goToStep(2)">إدخال الباقي</button>
          </div>

          <div class="muted" style="font-size:0.75rem; margin-bottom:6px;">
            أدخل عدد الأنواع الأخرى ويُحسب «{{ coffeeConfig.baseProduct.name }}» تلقائياً من باقي الميزان:
          </div>

          <div v-for="op in coffeeConfig.splitOtherProducts" :key="op.id" class="cc-sb-split-row">
            <div style="min-width:0;">
              <strong style="font-size:0.88rem;">{{ op.name }}</strong>
              <div class="muted" style="font-size:0.72rem;"><bdi class="num-ltr">{{ formatMi(productPriceMi(op)) }}</bdi> مي</div>
            </div>
            <div class="cc-stepper">
              <button type="button" class="cc-step-btn cc-tap" style="min-width:34px; height:38px;" @click="changeSplitCoffeeQty(op.id, -1)">
                <bdi class="num-ltr">-</bdi>
              </button>
              <input
                type="number"
                min="0"
                max="10000"
                inputmode="numeric"
                class="ltr cc-step-input"
                style="width:62px; height:38px; font-size:1.05rem; font-weight:800; border:1.5px solid var(--primary); border-radius:9px; color:var(--primary-dark); background:#fff;"
                :value="qtyByProduct[op.id] || 0"
                @input="setSplitCoffeeQty(op.id, $event.target.value)"
              />
              <button type="button" class="cc-step-btn plus cc-tap" style="min-width:36px; height:38px;" @click="changeSplitCoffeeQty(op.id, 1)">
                <bdi class="num-ltr">+1</bdi>
              </button>
              <button type="button" class="cc-step-btn plus cc-tap" style="min-width:36px; height:38px;" @click="changeSplitCoffeeQty(op.id, 5)">
                <bdi class="num-ltr">+5</bdi>
              </button>
            </div>
          </div>

          <div class="cc-sb-split-row" style="background:var(--primary-soft); border-color:#99f6e4;">
            <div>
              <strong style="font-size:0.86rem; color:var(--primary-dark);">{{ coffeeConfig.baseProduct.name }} (تلقائي)</strong>
              <div class="muted" style="font-size:0.72rem;"><bdi class="num-ltr">{{ formatMi(productPriceMi(coffeeConfig.baseProduct)) }}</bdi> مي</div>
            </div>
            <strong v-if="coffeeSummary.isSplitOverflow" style="color:var(--danger); font-size:0.78rem;">
              ⚠️ تجاوز الإجمالي (<bdi class="num-ltr">{{ coffeeSummary.totalCups }}</bdi>)
            </strong>
            <strong v-else style="color:var(--primary-dark); font-size:0.9rem;">
              <bdi class="num-ltr">{{ coffeeSummary.baseQty }}</bdi> {{ coffeeConfig.baseProduct.sale_unit }}
            </strong>
          </div>
        </div>

        <div v-if="shiftCountSplit.direct.length || !hasHandoverSection" class="card">
          <strong style="display:block; font-size:0.92rem; margin-bottom:8px;">
            {{ hasHandoverSection ? '🍵 بقية المواد (اضغط لإدخال العدد)' : 'اضغط على السلعة لتسجيل البيع' }}
          </strong>

          <div v-if="!shiftCountSplit.direct.length" style="text-align:center; padding:12px 4px;">
            <p class="muted" style="margin:0 0 10px;">لا توجد سلع مضافة بعد.</p>
            <button v-if="isOwner" type="button" class="btn btn-primary" @click="$emit('open-menu')">
              + إضافة سلع المقهى الآن
            </button>
          </div>

          <div v-else class="cc-prod-grid">
            <button
              v-for="item in shiftCountSplit.direct"
              :key="item.product.id"
              type="button"
              class="cc-prod-card cc-tap"
              :class="[productCategoryClass(item.product.category), qtyByProduct[item.product.id] > 0 ? 'registered' : '']"
              @click="openSaleModal(item.product)"
            >
              <div class="cc-prod-title">{{ item.product.name }}</div>
              <div v-if="qtyByProduct[item.product.id] > 0" class="cc-prod-sold">
                ✓ <bdi class="num-ltr">{{ formatMi(qtyByProduct[item.product.id]) }}</bdi> {{ item.product.sale_unit }}
              </div>
              <div v-else class="cc-prod-price">
                <bdi class="num-ltr">{{ formatMi(productPriceMi(item.product)) }}</bdi> مي / {{ item.product.sale_unit }}
              </div>
              <div class="cc-prod-foot" :class="productStockFooter(item.product).cls">
                {{ productStockFooter(item.product).text }}
              </div>
            </button>
          </div>
        </div>

        <div class="card">
          <div class="row" style="margin-bottom:8px;">
            <strong>💸 المصاريف اليومية ({{ expenses.length }})</strong>
            <button type="button" class="btn btn-sm btn-primary" @click="openDailyExpenseModal">
              + مواد يومية (بالضغط)
            </button>
          </div>

          <form @submit.prevent="addUnclassifiedExpense" style="margin-bottom:6px;">
            <div class="row" style="gap:6px; flex-wrap:nowrap;">
              <input
                type="text"
                v-model.trim="unclassifiedExpLabel"
                maxlength="40"
                style="flex:1.1; min-width:0;"
                placeholder="السبب (اختياري)..."
              />
              <input
                type="tel"
                inputmode="numeric"
                :value="unclassifiedExpText"
                @input="unclassifiedExpText = formatSpacedIntInput($event.target.value)"
                class="ltr"
                style="flex:1; min-width:0; text-align:center; font-weight:800; font-size:1rem;"
                placeholder="المبلغ (مي)"
              />
              <button type="submit" class="btn btn-outline" style="border-color:var(--primary); color:var(--primary-dark); flex-shrink:0;">إضافة</button>
            </div>
          </form>

          <div v-if="!expenses.length" class="muted" style="text-align:center; padding:4px 0; font-size:0.82rem;">
            لا توجد مصاريف يومية مسجّلة.
          </div>
          <div v-for="(ex, idx) in expenses" :key="idx" class="cc-sb-list-row">
            <div style="min-width:0; flex:1;">
              <strong style="font-size:0.88rem;">{{ ex.label }}</strong>
              <span v-if="ex.time" class="muted num-ltr" style="margin-right:6px; font-size:0.75rem;">{{ ex.time }}</span>
            </div>
            <div class="row" style="flex-wrap:nowrap; gap:6px;">
              <strong style="color:var(--danger); font-size:0.88rem;"><bdi class="num-ltr">{{ formatMi(ex.amount_mi) }}</bdi> مي</strong>
              <button type="button" class="btn btn-sm btn-danger-soft" @click="removeExpense(idx)">×</button>
            </div>
          </div>
        </div>

        <div class="card" v-if="recordedSalesList.length">
          <div class="row" style="margin-bottom:6px;">
            <strong>ملخّص المبيعات ({{ recordedSalesList.length }})</strong>
            <span class="badge badge-ok">محفوظة محلياً</span>
          </div>
          <div v-for="ln in recordedSalesList" :key="ln.product.id" class="cc-sb-list-row">
            <div style="min-width:0; flex:1;">
              <strong style="font-size:0.88rem;">{{ ln.product.name }}</strong>
              <span class="muted" style="margin-right:4px; font-size:0.8rem;">(<bdi class="num-ltr">{{ formatMi(ln.qty) }}</bdi> {{ ln.product.sale_unit }})</span>
            </div>
            <div class="row" style="flex-wrap:nowrap; gap:6px;">
              <strong style="color:var(--ok); font-size:0.88rem;"><bdi class="num-ltr">{{ formatMi(ln.amountMi) }}</bdi> مي</strong>
              <button
                v-if="!isAutoCalculatedProduct(ln.product.id)"
                type="button"
                class="btn btn-sm btn-danger-soft"
                @click="clearProductSale(ln.product.id)"
              >×</button>
            </div>
          </div>
        </div>

        <div class="card" style="padding:10px;">
          <input type="text" v-model.trim="shiftNote" maxlength="500" @input="resetTxId" placeholder="ملاحظة اختيارية..." />
        </div>

        <div class="cc-sb-nav-bar">
          <button
            v-if="hasHandoverSection"
            type="button"
            class="btn btn-outline"
            style="flex:0.85;"
            @click="goToStep(2)"
          >
            ⬅ الباقي
          </button>
          <button
            type="button"
            class="btn btn-primary"
            style="flex:2.2; min-height:48px; font-size:0.95rem;"
            :disabled="busy || !canWrite"
            @click="openCloseModal"
          >
            <template v-if="isWorker">
              <template v-if="reopenShiftId">📤 إرسال التعديل للإدارة</template>
              <template v-else>📤 إرسال يومية (<bdi class="num-ltr">{{ workDate }}</bdi>)</template>
            </template>
            <template v-else>
              🔒 حفظ وإغلاق كاسة (<bdi class="num-ltr">{{ workDate }}</bdi>)
            </template>
          </button>
        </div>
      </template>

      <!-- 1. نافذة تسجيل كمية صنف مباشر -->
      <div v-if="saleModal.product" class="modal-backdrop" style="z-index:65;" @click.self="saleModal.product = null">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:8px;">
            <div>
              <h3 style="margin:0;">{{ saleModal.product.name }}</h3>
              <div class="muted" style="font-size:0.82rem;">
                <bdi class="num-ltr">{{ formatMi(productPriceMi(saleModal.product)) }}</bdi> مي / {{ saleModal.product.sale_unit }}
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" @click="saleModal.product = null">إغلاق</button>
          </div>

          <form @submit.prevent="confirmSaleModal">
            <div class="field">
              <label>الكمية المباعة ({{ saleModal.product.sale_unit }})</label>
              <div class="cc-chips">
                <button type="button" class="cc-chip cc-tap" @click="bumpSaleQty(-1)"><bdi class="num-ltr">-1</bdi></button>
                <button type="button" class="cc-chip cc-tap" @click="bumpSaleQty(1)"><bdi class="num-ltr">+1</bdi></button>
                <button type="button" class="cc-chip cc-tap" @click="bumpSaleQty(5)"><bdi class="num-ltr">+5</bdi></button>
                <button type="button" class="cc-chip cc-tap" @click="bumpSaleQty(10)"><bdi class="num-ltr">+10</bdi></button>
                <button type="button" class="cc-chip cc-tap" @click="saleModal.qtyText = ''">مسح</button>
              </div>
              <input
                ref="saleInputRef"
                type="tel"
                inputmode="numeric"
                :value="saleModal.qtyText"
                @input="saleModal.qtyText = formatSpacedIntInput($event.target.value)"
                class="cc-sb-big-input"
                placeholder="0"
              />
            </div>

            <div class="card" style="background:#f9fafb; padding:10px; margin-bottom:12px;">
              <div class="row">
                <span class="muted">المجموع:</span>
                <strong style="color:var(--primary); font-size:1.05rem;">
                  <bdi class="num-ltr">{{ formatMi(inputToMi(saleModal.qtyText) * productPriceMi(saleModal.product)) }}</bdi> مي
                </strong>
              </div>
            </div>

            <div class="row" style="gap:8px;">
              <button type="submit" class="btn btn-primary" style="flex:2;">✓ حفظ الكمية</button>
              <button
                v-if="qtyByProduct[saleModal.product.id] > 0"
                type="button"
                class="btn btn-danger-soft"
                style="flex:1;"
                @click="clearProductSale(saleModal.product.id); saleModal.product = null"
              >حذف</button>
            </div>
          </form>
        </div>
      </div>

      <!-- 2. نافذة التزويد أثناء الوردية (+ تزويد بالقطعة أو بالستيكة) -->
      <div v-if="refillModal.open" class="modal-backdrop" style="z-index:68;" @click.self="refillModal.open = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:8px;">
            <div>
              <h3 style="margin:0;">تزويد: {{ refillModal.title }}</h3>
              <div class="muted" style="font-size:0.8rem;">
                أدخل الكمية المضافة أثناء الوردية ({{ refillModal.hasPack && refillModal.usePack ? refillModal.packLabel : refillModal.unit }})
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" @click="refillModal.open = false">إغلاق</button>
          </div>

          <form @submit.prevent="confirmRefillModal">
            <div v-if="refillModal.hasPack" class="cc-segment" style="margin-bottom:10px;">
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: !refillModal.usePack }"
                @click="refillModal.usePack = false"
              >
                بالـ {{ refillModal.unit }}
              </button>
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: refillModal.usePack }"
                @click="refillModal.usePack = true"
              >
                بالـ {{ refillModal.packLabel }} (<bdi class="num-ltr">×{{ refillModal.packSize }}</bdi>)
              </button>
            </div>

            <div class="field">
              <div class="cc-chips">
                <button
                  v-for="b in refillQuickBumps"
                  :key="b"
                  type="button"
                  class="cc-chip cc-tap"
                  @click="bumpRefillQty(b)"
                >
                  <bdi class="num-ltr">+{{ formatMi(b) }}</bdi>
                </button>
                <button type="button" class="cc-chip cc-tap" @click="refillModal.qtyText = ''">مسح</button>
              </div>
              <input
                ref="refillInputRef"
                type="tel"
                inputmode="numeric"
                :value="refillModal.qtyText"
                @input="refillModal.qtyText = formatSpacedIntInput($event.target.value)"
                class="cc-sb-big-input"
                placeholder="0"
              />
              <div
                v-if="refillModal.hasPack && refillModal.usePack && refillConvertedQty > 0"
                style="text-align:center; margin-top:6px; font-size:0.84rem; color:var(--primary-dark); font-weight:800;"
              >
                = <bdi class="num-ltr">+{{ formatMi(refillConvertedQty) }}</bdi> {{ refillModal.unit }}
              </div>
              <div
                v-if="refillModal.targetType === 'coffee' && inputToMi(refillModal.qtyText) > 0 && inputToMi(refillModal.qtyText) < 50"
                style="margin-top:6px; padding:6px 8px; border-radius:8px; background:var(--warn-soft); color:#92400e; font-size:0.76rem; font-weight:700;"
              >
                ⚠️ تذكير: التزويد بالغرام (مثلاً <bdi class="num-ltr">1</bdi> كغ = <bdi class="num-ltr">1 000</bdi> غ).
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-block" :disabled="refillConvertedQty <= 0">
              + إضافة التزويد الآن
            </button>
          </form>

          <div v-if="refillModalLog.length" style="margin-top:12px;">
            <div class="muted" style="font-size:0.78rem; font-weight:700; margin-bottom:4px;">
              التزويدات المسجّلة ({{ refillModalLog.length }}):
            </div>
            <div v-for="(entry, idx) in refillModalLog" :key="idx" class="cc-sb-list-row">
              <span>
                <strong style="color:var(--primary-dark);"><bdi class="num-ltr">+{{ formatMi(entry.qty) }}</bdi> {{ refillModal.unit }}</strong>
                <span v-if="entry.time" class="muted num-ltr" style="margin-right:6px; font-size:0.76rem;">{{ entry.time }}</span>
              </span>
              <button type="button" class="btn btn-sm btn-danger-soft" @click="removeRefillEntry(idx)">×</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. نافذة المصاريف والمواد اليومية -->
      <div v-if="dailyExpModal.open" class="modal-backdrop" style="z-index:65;" @click.self="closeDailyExpenseModal">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:10px;">
            <h3 style="margin:0;">المصاريف والمواد اليومية</h3>
            <button type="button" class="btn btn-sm btn-outline" @click="closeDailyExpenseModal">إغلاق</button>
          </div>

          <div class="cc-chips" style="margin-bottom:10px; max-height:175px; overflow-y:auto;">
            <button
              v-for="tag in CONSUMABLE_QUICK_TAGS"
              :key="tag"
              type="button"
              class="cc-chip cc-tap"
              :class="{ active: dailyExpModal.selectedTag === tag }"
              @click="selectDailyExpenseTag(tag)"
            >
              {{ dailyExpModal.selectedTag === tag ? '✓' : '+' }} {{ tag }}
            </button>
          </div>

          <form @submit.prevent="addDailyTaggedExpense">
            <div class="field">
              <label>المبلغ بالمليم ({{ dailyExpModal.selectedTag }})</label>
              <div class="cc-chips">
                <button
                  type="button"
                  v-for="amt in QUICK_EXP_BUMPS"
                  :key="amt"
                  class="cc-chip cc-tap"
                  @click="bumpDailyExpAmount(amt)"
                >
                  <bdi class="num-ltr">+{{ formatMi(amt) }}</bdi>
                </button>
                <button type="button" class="cc-chip cc-tap" @click="dailyExpModal.amountText = ''">مسح</button>
              </div>
              <input
                type="tel"
                inputmode="numeric"
                :value="dailyExpModal.amountText"
                @input="dailyExpModal.amountText = formatSpacedIntInput($event.target.value)"
                class="cc-sb-big-input"
                placeholder="0"
              />
            </div>

            <div class="cc-quick-grid" style="margin-bottom:0;">
              <button type="submit" class="btn btn-outline" style="border-color:var(--primary); color:var(--primary-dark);">+ إضافة</button>
              <button type="button" class="btn btn-primary" @click="finishDailyExpenseModal">✓ حفظ وإغلاق</button>
            </div>
          </form>
        </div>
      </div>

      <!-- 4. نافذة تأكيد الإرسال / إغلاق الكاسة -->
      <div v-if="closeModalOpen" class="modal-backdrop" style="z-index:65;" @click.self="!busy && (closeModalOpen = false)">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:10px;">
            <div>
              <h3 style="margin:0;">{{ isWorker ? 'مراجعة يومية' : 'إغلاق كاسة' }} <bdi class="num-ltr">{{ workDate }}</bdi></h3>
              <div class="muted" style="font-size:0.82rem;">{{ formatWorkDateAr(workDate) }} • {{ shiftTypeLabel(shiftType) }}</div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" :disabled="busy" @click="closeModalOpen = false">إلغاء</button>
          </div>

          <div v-if="incompleteHandoverItems.length" class="cc-alert danger" style="font-size:0.83rem;">
            <div style="font-weight:800; margin-bottom:4px;">
              ⚠️ أصناف مسجّل لها مستلم أو تزويد بدون «باقي» (لن تُحسب مبيعاتها):
            </div>
            <div style="margin-bottom:8px;">{{ incompleteHandoverItems.join(' • ') }}</div>
            <button
              type="button"
              class="btn btn-sm btn-outline btn-block"
              style="background:#fff; margin-bottom:8px;"
              @click="closeModalOpen = false; goToStep(2)"
            >
              ↩️ العودة لصفحة «الباقي» لإكمالها
            </button>
            <label style="display:flex; align-items:center; gap:6px; font-size:0.78rem; cursor:pointer;">
              <input type="checkbox" v-model="confirmIncompleteAck" />
              أؤكد المتابعة بدون احتساب هذه الأصناف
            </label>
          </div>

          <div v-if="!recordedSalesList.length" class="cc-alert danger" style="font-size:0.84rem;">
            ⚠️ لم تُسجّل أي مبيعات بعد (المداخيل <bdi class="num-ltr">0</bdi> مي).
          </div>
          <div v-if="isWorker && pendingInvoiceDraftCount > 0" class="cc-alert" style="font-size:0.84rem;">
            ⚠️ لديك فاتورة مخزن غير مرسلة بعد في باب «الفواتير» ({{ pendingInvoiceDraftCount }} مواد).
          </div>

          <div class="card" style="background:#f9fafb; line-height:1.95; font-size:0.9rem;">
            <div class="row"><span>إجمالي المبيعات</span><strong style="color:var(--ok);"><bdi class="num-ltr">{{ formatMi(salesTotalMi) }}</bdi> مي</strong></div>
            <div class="row"><span>المصاريف اليومية</span><strong style="color:var(--danger);"><bdi class="num-ltr">-{{ formatMi(expensesTotalMi) }}</bdi> مي</strong></div>
            <div v-if="effectiveWageMi > 0" class="row">
              <span>
                <template v-if="isFullDoubleWagePattern && shiftType === 'full'">أجر اليوم الكامل (<bdi class="num-ltr">×2</bdi>)</template>
                <template v-else>الأجر</template>
              </span>
              <strong style="color:var(--danger);"><bdi class="num-ltr">-{{ formatMi(effectiveWageMi) }}</bdi> مي</strong>
            </div>
            <hr class="divider" />
            <div class="row" style="font-size:1.05rem;">
              <strong>{{ isWorker ? 'الصافي المودع' : 'الصافي المحفوظ' }}</strong>
              <strong :style="{ color: shiftNetMi >= 0 ? 'var(--primary)' : 'var(--danger)' }">
                <bdi class="num-ltr">{{ formatMi(shiftNetMi) }}</bdi> مي
              </strong>
            </div>
          </div>

          <button
            type="button"
            class="btn btn-primary btn-block"
            :disabled="busy || (incompleteHandoverItems.length > 0 && !confirmIncompleteAck)"
            @click="executeSubmit"
          >
            <template v-if="isWorker">
              {{ busy ? 'جارٍ الإرسال...' : '✓ تأكيد وإرسال للإدارة' }}
            </template>
            <template v-else>
              {{ busy ? 'جارٍ الحفظ والاعتماد...' : '✓ تأكيد إغلاق الكاسة' }}
            </template>
          </button>
        </div>
      </div>

      <!-- 5. نافذة تأكيد تصفير الكاسة (للمالك) -->
      <div v-if="resetConfirmOpen" class="modal-backdrop" style="z-index:70;" @click.self="resetConfirmOpen = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <h3 style="margin:0 0 8px;">تصفير البيانات المحلية</h3>
          <p class="muted" style="margin:0 0 14px;">هل تريد مسح جميع الأرقام غير المحفوظة في الكاسة الحالية؟</p>
          <div class="row" style="gap:8px;">
            <button type="button" class="btn btn-outline" style="flex:1;" @click="resetConfirmOpen = false">إلغاء</button>
            <button type="button" class="btn btn-danger" style="flex:1.4;" @click="executeResetDraft">تأكيد التصفير</button>
          </div>
        </div>
      </div>
    </div>
  `,
};
