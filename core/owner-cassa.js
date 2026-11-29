// =====================================================================
// CassaCafe v1.3.2 — Owner Live Cassa Component
// =====================================================================

import {
  ref,
  reactive,
  computed,
  watch,
  nextTick,
  onMounted,
} from "https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.esm-browser.prod.js";
import {
  supabase,
  callRpc,
  getServerNowMs,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  translateError,
} from "./supabase.js?v=1.3.2";
import {
  CONSUMABLE_QUICK_TAGS,
  classifyShiftCountProducts,
  normalizeCafeWorkSettings,
  getCoffeeConfig,
  computeCoffeeWeightSummary,
} from "./finance.js?v=1.3.2";

const QUICK_EXP_BUMPS = [1000, 2000, 5000, 10000, 20000];
const TUNISIA_DAYS_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const TUNISIA_MONTHS_AR = [
  "جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان",
  "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

export const OwnerCassa = {
  name: "OwnerCassa",
  props: {
    cafe: { type: Object, required: true },
    products: { type: Array, default: () => [] },
    stockItems: { type: Array, default: () => [] },
    monthShifts: { type: Array, default: () => [] },
    activeWorkers: { type: Array, default: () => [] },
    serverDate: { type: String, required: true },
    canWrite: { type: Boolean, default: true },
  },
  emits: ["saved", "notify", "open-menu", "draft-change", "modal-open"],
  setup(props, { emit, expose }) {
    const busy = ref(false);
    const workDate = ref(props.serverDate || new Date().toISOString().slice(0, 10));
    const shiftType = ref("full");
    const salesEntryMode = ref("shift_count");
    const selectedWorkerId = ref("");
    const shiftNote = ref("");
    const clientTxId = ref("");

    const qtyByProduct = reactive({});
    const expenses = ref([]);
    const unclassifiedExpText = ref("");
    const todayInvoiceItems = ref([]);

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

    const dailyExpModal = reactive({
      open: false,
      selectedTag: CONSUMABLE_QUICK_TAGS[0],
      amountText: "",
    });
    const closeModalOpen = ref(false);
    const resetConfirmOpen = ref(false);

    const formatWorkDateAr = (iso) => {
      const parts = String(iso || "").trim().split("-").map(Number);
      if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso || "—";
      const [y, m, d] = parts;
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (Number.isNaN(dt.getTime())) return iso;
      return `${TUNISIA_DAYS_AR[dt.getUTCDay()]} ${d} ${TUNISIA_MONTHS_AR[m - 1] || m} ${y}`;
    };

    const generateTxId = () => {
      const rnd =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : Date.now() + "_" + Math.random().toString(36).slice(2, 10);
      return "csh_" + rnd;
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
    const workSettings = computed(() => normalizeCafeWorkSettings(props.cafe));
    const isShiftAllocation = computed(() => workSettings.value.handoverScope === "shift_allocation");
    const coffeeConfig = computed(() => getCoffeeConfig(props.cafe, props.products, props.stockItems));

    const isMultiShiftPattern = computed(() =>
      ["worker_owner", "two_workers"].includes(props.cafe?.work_pattern)
    );
    const isOwnerWithWorker = computed(
      () => props.cafe?.work_pattern === "owner_with_worker" && props.activeWorkers.length > 0
    );

    const allowedShiftTypes = computed(() => {
      if (isMultiShiftPattern.value) {
        return [
          { val: "morning", label: "صباحي" },
          { val: "evening", label: "مسائي" },
          { val: "full", label: "يوم كامل" },
        ];
      }
      return [{ val: "full", label: "يوم كامل" }];
    });

    const takenSlots = computed(() =>
      props.monthShifts
        .filter((s) => s.work_date === workDate.value)
        .map((s) => s.shift_type)
    );

    const isSlotBlocked = (val) => {
      if (!takenSlots.value.length) return false;
      if (takenSlots.value.includes("full")) return true;
      if (val === "full") return takenSlots.value.length > 0;
      return takenSlots.value.includes(val);
    };

    const activeProducts = computed(() => props.products.filter((p) => p.active));

    const shiftCountSplit = computed(() =>
      classifyShiftCountProducts(props.products, props.stockItems, props.cafe)
    );

    const hasHandoverCapability = computed(() =>
      hasStock.value && (coffeeConfig.value.active || shiftCountSplit.value.countable.length > 0)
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

    const countableIdSet = computed(
      () => new Set(shiftCountSplit.value.countable.map((x) => x.product.id))
    );

    const isAutoCalculatedProduct = (prodId) => {
      if (effectiveSalesEntryMode.value !== "shift_count") return false;
      if (countableIdSet.value.has(prodId)) return true;
      if (coffeeConfig.value.active && coffeeConfig.value.baseProduct?.id === prodId) return true;
      return false;
    };

    const addedInShiftByStockId = computed(() => {
      const map = {};
      for (const it of todayInvoiceItems.value) {
        if (!it.stock_item_id) continue;
        map[it.stock_item_id] = (map[it.stock_item_id] || 0) + Number(it.converted_qty || 0);
      }
      return map;
    });

    // حساب بنّ القهوة بالوزن (الاستلام + التزويد − المتبقّي)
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

    // حساب بقية البضائع المعدودة (الاستلام + التزويد − المتبقّي)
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
        const consumed = hasBoth ? openVal + added - closeVal : 0;
        const isInvalid = hasBoth && consumed < 0;
        const totalMi = !isInvalid && consumed > 0 ? consumed * Number(product.price_mi || 0) : 0;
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
          if (row.hasBoth && row.consumed > 0) out[row.product.id] = row.consumed;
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
      for (const p of props.products) {
        const qty = Number(map[p.id] || 0);
        if (qty > 0) {
          list.push({ product: p, qty, amountMi: qty * Number(p.price_mi || 0) });
        }
      }
      return list;
    });

    const selectedWorkerWageMi = computed(() => {
      if (!isOwnerWithWorker.value || !selectedWorkerId.value) return 0;
      const w = props.activeWorkers.find((x) => x.id === selectedWorkerId.value);
      return Number(w?.default_wage_mi || 0);
    });

    const salesTotalMi = computed(() =>
      recordedSalesList.value.reduce((a, ln) => a + ln.amountMi, 0)
    );
    const expensesTotalMi = computed(() =>
      expenses.value.reduce((a, ex) => a + Number(ex.amount_mi || 0), 0)
    );
    const shiftNetMi = computed(
      () => salesTotalMi.value - expensesTotalMi.value - selectedWorkerWageMi.value
    );
    const hasDraftData = computed(
      () =>
        recordedSalesList.value.length > 0 ||
        expenses.value.length > 0 ||
        Object.values(handoverState.opening).some((v) => String(v || "").trim() !== "") ||
        String(handoverState.coffeeOpening || "").trim() !== "" ||
        (handoverState.coffeeRefills || []).length > 0
    );

    const emitDraftSummary = () => {
      emit("draft-change", {
        hasData: hasDraftData.value,
        itemsCount: recordedSalesList.value.length,
        salesMi: salesTotalMi.value,
      });
    };

    const draftKey = () => (props.cafe?.id ? "cc_owner_cassa_" + props.cafe.id : "");

    const saveDraft = () => {
      const k = draftKey();
      if (!k) return;
      try {
        localStorage.setItem(
          k,
          JSON.stringify({
            workDate: workDate.value,
            shiftType: shiftType.value,
            salesEntryMode: salesEntryMode.value,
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
              refills: JSON.parse(JSON.stringify(handoverState.refills || {})),
              coffeeOpening: handoverState.coffeeOpening,
              coffeeClosing: handoverState.coffeeClosing,
              coffeeRefills: [...(handoverState.coffeeRefills || [])],
            },
          })
        );
      } catch {
        // ignore storage quota errors
      }
      emitDraftSummary();
    };

    const pickDefaultShiftType = () => {
      if (!isMultiShiftPattern.value) {
        shiftType.value = "full";
        return;
      }
      const free = allowedShiftTypes.value.find((o) => !isSlotBlocked(o.val));
      shiftType.value = free ? free.val : "evening";
    };

    const clearDraft = () => {
      Object.keys(qtyByProduct).forEach((k) => delete qtyByProduct[k]);
      expenses.value = [];
      unclassifiedExpText.value = "";
      shiftNote.value = "";
      selectedWorkerId.value = "";
      handoverState.lockedOpening = false;
      handoverState.startedAt = "";
      handoverState.opening = {};
      handoverState.closing = {};
      handoverState.refills = {};
      handoverState.coffeeOpening = "";
      handoverState.coffeeClosing = "";
      handoverState.coffeeRefills = [];
      workDate.value = props.serverDate || workDate.value;
      clientTxId.value = generateTxId();
      pickDefaultShiftType();
      saveDraft();
    };

    const loadDraft = () => {
      Object.keys(qtyByProduct).forEach((k) => delete qtyByProduct[k]);
      expenses.value = [];
      unclassifiedExpText.value = "";
      shiftNote.value = "";
      selectedWorkerId.value = "";
      handoverState.lockedOpening = false;
      handoverState.startedAt = "";
      handoverState.opening = {};
      handoverState.closing = {};
      handoverState.refills = {};
      handoverState.coffeeOpening = "";
      handoverState.coffeeClosing = "";
      handoverState.coffeeRefills = [];
      workDate.value = props.serverDate || new Date().toISOString().slice(0, 10);
      salesEntryMode.value =
        workSettings.value.salesEntryMode === "direct" ? "direct" : "shift_count";
      clientTxId.value = generateTxId();
      pickDefaultShiftType();

      const k = draftKey();
      if (k) {
        try {
          const raw = localStorage.getItem(k);
          if (raw) {
            const d = JSON.parse(raw);
            if (d && typeof d === "object") {
              if (d.workDate) workDate.value = d.workDate;
              if (d.shiftType && allowedShiftTypes.value.some((o) => o.val === d.shiftType)) {
                shiftType.value = d.shiftType;
              }
              if (d.salesEntryMode === "shift_count" || d.salesEntryMode === "direct") {
                salesEntryMode.value = d.salesEntryMode;
              }
              if (typeof d.selectedWorkerId === "string") selectedWorkerId.value = d.selectedWorkerId;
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
            }
          }
        } catch {
          // ignore corrupted draft
        }
      }
      emitDraftSummary();
    };

    const resetTxId = () => {
      clientTxId.value = generateTxId();
      saveDraft();
    };

    const loadTodayInvoiceItems = async () => {
      if (!props.cafe?.id || !hasStock.value || !workDate.value) {
        todayInvoiceItems.value = [];
        return;
      }
      try {
        const { data: invs } = await supabase
          .from("stock_invoices")
          .select("id, status")
          .eq("cafe_id", props.cafe.id)
          .eq("work_date", workDate.value);
        const ids = (invs || [])
          .filter((i) => i.status !== "rejected" && i.status !== "reversed")
          .map((i) => i.id);
        if (!ids.length) {
          todayInvoiceItems.value = [];
          return;
        }
        const { data: items } = await supabase
          .from("stock_invoice_items")
          .select("stock_item_id, converted_qty")
          .in("invoice_id", ids);
        todayInvoiceItems.value = items || [];
      } catch {
        todayInvoiceItems.value = [];
      }
    };

    const shiftTypeLabel = (t) => ({ full: "يوم كامل", morning: "صباحي", evening: "مسائي" }[t] || t);

    const productCategoryClass = (cat) => {
      const c = String(cat || "").toLowerCase();
      if (c.includes("ساخن") || c.includes("قهوة") || c === "hot") return "cat-hot";
      if (c.includes("بارد") || c.includes("ماء") || c === "cold") return "cat-cold";
      if (c.includes("مأكول") || c.includes("حلوي") || c === "food") return "cat-food";
      if (c.includes("ترفي") || c.includes("ألعاب") || c.includes("شيش") || c === "fun") return "cat-fun";
      return "cat-cold";
    };

    const productStockFooter = (p) => {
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

    const selectShiftType = (val) => {
      shiftType.value = val;
      resetTxId();
    };

    const selectAssistantWorker = (id) => {
      selectedWorkerId.value = id;
      resetTxId();
    };

    const onWorkDateChange = () => {
      resetTxId();
      loadTodayInvoiceItems();
    };

    const setSalesEntryMode = (mode) => {
      salesEntryMode.value = mode;
      saveDraft();
    };

    const onCoffeeWeightInput = (field, rawVal) => {
      if (field === "coffeeOpening" && handoverState.lockedOpening) return;
      handoverState[field] = formatSpacedIntInput(rawVal);
      if (field === "coffeeOpening" && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      resetTxId();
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
      resetTxId();
    };

    const setSplitCoffeeQty = (prodId, rawVal) => {
      const next = Math.max(0, Math.min(10000, Math.round(Number(rawVal || 0))));
      if (next > 0) qtyByProduct[prodId] = next;
      else delete qtyByProduct[prodId];
      resetTxId();
    };

    const onHandoverInput = (side, prodId, rawVal) => {
      handoverState[side][prodId] = formatSpacedIntInput(rawVal);
      if (side === "opening" && !handoverState.startedAt) {
        handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      }
      resetTxId();
    };

    const bumpHandoverVal = (side, prodId, delta) => {
      if (side === "opening" && handoverState.lockedOpening) return;
      const cur = inputToMi(handoverState[side][prodId] ?? "");
      onHandoverInput(side, prodId, String(Math.max(0, cur + delta)));
    };

    const fillOpeningFromSystemStock = () => {
      for (const { product, stockItem } of shiftCountSplit.value.countable) {
        handoverState.opening[product.id] = formatMi(Math.max(0, Number(stockItem.current_qty || 0)));
      }
      handoverState.startedAt = new Date(getServerNowMs()).toISOString();
      resetTxId();
      emit("notify", { text: "تمت التعبئة برصيد النظام — راجع الأعداد ثم ثبّت الاستلام.", type: "ok" });
    };

    const toggleOpeningLock = () => {
      if (!handoverState.lockedOpening) {
        const hasAnyItem = shiftCountSplit.value.countable.some(
          ({ product }) => String(handoverState.opening[product.id] ?? "").trim() !== ""
        );
        const hasCoffee = coffeeConfig.value.active && String(handoverState.coffeeOpening ?? "").trim() !== "";
        if (!hasAnyItem && !hasCoffee) {
          return emit("notify", { text: "أدخل رصيد الاستلام لمادة واحدة على الأقل أولاً.", type: "err" });
        }
        if (!handoverState.startedAt) handoverState.startedAt = new Date(getServerNowMs()).toISOString();
        handoverState.lockedOpening = true;
        emit("notify", { text: "تم تثبيت رصيد الاستلام.", type: "ok" });
      } else {
        handoverState.lockedOpening = false;
      }
      saveDraft();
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
      emit("modal-open");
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
      emit("modal-open");
      await nextTick();
      refillInputRef.value?.focus();
    };

    const bumpRefillQty = (delta) => {
      const next = Math.max(0, inputToMi(refillModal.qtyText) + delta);
      refillModal.qtyText = next > 0 ? formatMi(next) : "";
    };

    const confirmRefillModal = () => {
      const qty = inputToMi(refillModal.qtyText);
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
      emit("notify", { text: `تم تسجيل تزويد +${formatMi(qty)} ${refillModal.unit}.`, type: "ok" });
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
      const next = Math.max(0, inputToMi(saleModal.qtyText) + delta);
      saleModal.qtyText = next > 0 ? formatMi(next) : "";
    };

    const confirmSaleModal = () => {
      if (!saleModal.product) return;
      const q = inputToMi(saleModal.qtyText);
      if (q <= 0) return emit("notify", { text: "أدخل كمية أكبر من صفر.", type: "err" });
      qtyByProduct[saleModal.product.id] = q;
      saleModal.product = null;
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
      const lbl = dailyExpModal.selectedTag;
      const existing = expenses.value.find((e) => e.label === lbl);
      if (existing) {
        existing.amount_mi = amt;
        existing.time = currentTimeHHMM();
      } else {
        expenses.value.push({ label: lbl, amount_mi: amt, time: currentTimeHHMM() });
      }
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
      emit("notify", { text: "تمت إضافة " + dailyExpModal.selectedTag + ".", type: "ok" });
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
      if (amt <= 0) return emit("notify", { text: "أدخل المبلغ بالمليم أولاً.", type: "err" });
      expenses.value.push({ label: "مصروف غير مصنف", amount_mi: amt, time: currentTimeHHMM() });
      unclassifiedExpText.value = "";
      resetTxId();
    };

    const removeExpense = (idx) => {
      expenses.value.splice(idx, 1);
      resetTxId();
    };

    const confirmResetCassa = () => {
      resetConfirmOpen.value = true;
      emit("modal-open");
    };

    const executeResetCassa = () => {
      resetConfirmOpen.value = false;
      clearDraft();
      emit("notify", { text: "تم تصفير الكاسة.", type: "ok" });
    };

    const openCloseModal = () => {
      if (!props.canWrite) return emit("notify", { text: "وضع القراءة فقط مفعل حالياً.", type: "err" });
      if (isSlotBlocked(shiftType.value)) {
        return emit("notify", { text: "هذه الحصة محجوزة مسبقاً في هذا التاريخ.", type: "err" });
      }
      if (inputToMi(unclassifiedExpText.value) > 0) {
        return emit("notify", { text: "كتبت مبلغاً في «مصروف آخر» ولم تضغط على «إضافة».", type: "err" });
      }
      if (effectiveSalesEntryMode.value === "shift_count") {
        if (coffeeConfig.value.active && coffeeSummary.value.isWeightInvalid) {
          return emit("notify", { text: "الوزن المتبقّي لبنّ القهوة أكبر من الاستلام والتزويد — راجع الأرقام.", type: "err" });
        }
        if (coffeeConfig.value.active && coffeeSummary.value.isSplitOverflow) {
          return emit("notify", { text: "مجموع قهاوي الحليب أكبر من إجمالي القهاوي المحسوب من البنّ.", type: "err" });
        }
        if (handoverRows.value.some((r) => r.isInvalid)) {
          return emit("notify", { text: "يوجد صنف رصيده المتبقّي أكبر من الاستلام — راجع الجرد.", type: "err" });
        }
      }
      if (!recordedSalesList.value.length && !expenses.value.length) {
        return emit("notify", { text: translateError("EMPTY_SHIFT"), type: "err" });
      }
      closeModalOpen.value = true;
      emit("modal-open");
    };

    const executeCloseCassa = async () => {
      if (!navigator.onLine) {
        return emit("notify", { text: "لا يوجد اتصال بالإنترنت — مسوّدة الكاسة محفوظة محلياً.", type: "err" });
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
            price_mi: Number(r.product.price_mi || 0),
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

      if (!clientTxId.value) clientTxId.value = generateTxId();
      saveDraft();

      busy.value = true;
      try {
        await callRpc("submit_shift_with_handover", {
          p_client_tx_id: clientTxId.value,
          p_work_date: workDate.value,
          p_shift_type: isMultiShiftPattern.value ? shiftType.value : "full",
          p_sales: salesPayload,
          p_expenses: expensesPayload,
          p_note: shiftNote.value,
          p_session_version: null,
          p_reopen_shift_id: null,
          p_cafe_id: props.cafe.id,
          p_worker_member_id: isOwnerWithWorker.value ? (selectedWorkerId.value || null) : null,
          p_auto_approve: true,
          p_handover: handoverPayload,
        });

        closeModalOpen.value = false;
        clearDraft();
        emit("notify", { text: "تم إغلاق الكاسة وحفظ اليومية واعتمادها بنجاح.", type: "ok" });
        emit("saved");
      } catch (e) {
        emit("notify", { text: translateError(e), type: "err" });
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

    expose({ closeTopModal });

    watch(() => props.cafe?.id, () => {
      loadDraft();
      loadTodayInvoiceItems();
    });

    watch([salesTotalMi, hasDraftData], emitDraftSummary);

    onMounted(() => {
      loadDraft();
      loadTodayInvoiceItems();
    });

    return {
      CONSUMABLE_QUICK_TAGS,
      QUICK_EXP_BUMPS,
      formatWorkDateAr,
      busy,
      workDate,
      shiftType,
      allowedShiftTypes,
      takenSlots,
      isSlotBlocked,
      selectedWorkerId,
      selectedWorkerWageMi,
      shiftNote,
      hasStock,
      isMultiShiftPattern,
      isOwnerWithWorker,
      canToggleEntryMode,
      effectiveSalesEntryMode,
      isShiftAllocation,
      coffeeConfig,
      coffeeSummary,
      activeProducts,
      shiftCountSplit,
      handoverState,
      handoverRows,
      isAutoCalculatedProduct,
      qtyByProduct,
      expenses,
      unclassifiedExpText,
      recordedSalesList,
      salesTotalMi,
      expensesTotalMi,
      shiftNetMi,
      hasDraftData,
      saleInputRef,
      saleModal,
      refillInputRef,
      refillModal,
      refillModalLog,
      dailyExpModal,
      closeModalOpen,
      resetConfirmOpen,
      formatMi,
      inputToMi,
      formatSpacedIntInput,
      shiftTypeLabel,
      productCategoryClass,
      productStockFooter,
      selectShiftType,
      selectAssistantWorker,
      onWorkDateChange,
      setSalesEntryMode,
      onCoffeeWeightInput,
      bumpCoffeeWeight,
      changeSplitCoffeeQty,
      setSplitCoffeeQty,
      onHandoverInput,
      bumpHandoverVal,
      fillOpeningFromSystemStock,
      toggleOpeningLock,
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
      confirmResetCassa,
      executeResetCassa,
      openCloseModal,
      executeCloseCassa,
      resetTxId,
    };
  },
  template: `
    <div>
      <!-- ملخص الكاسة الحيّة -->
      <div class="cc-cassa-hero">
        <div class="cc-cassa-hero-top">
          <div class="cc-cassa-lbl">صافي الكاسة الحالية</div>
          <div class="cc-cassa-val">
            <bdi class="num-ltr">{{ formatMi(shiftNetMi) }}</bdi> <small>مي</small>
          </div>
        </div>
        <div class="cc-cassa-split">
          <div>
            <div class="cc-cassa-lbl">المبيعات ▲</div>
            <strong><bdi class="num-ltr">{{ formatMi(salesTotalMi) }}</bdi> مي</strong>
          </div>
          <div>
            <div class="cc-cassa-lbl">{{ selectedWorkerWageMi > 0 ? 'المصاريف + الأجر ▼' : 'المصاريف ▼' }}</div>
            <strong><bdi class="num-ltr">{{ formatMi(expensesTotalMi + selectedWorkerWageMi) }}</bdi> مي</strong>
          </div>
        </div>
      </div>

      <!-- التاريخ (قابل للتعديل للمالك) في الأعلى + سطر الحصص الكامل في الأسفل -->
      <div class="card" style="padding:10px 12px;">
        <div class="row" style="gap:8px; flex-wrap:nowrap;">
          <div style="flex:1; min-width:0;">
            <div style="font-size:0.78rem; font-weight:800; color:var(--primary-dark); margin-bottom:4px;">
              📅 {{ formatWorkDateAr(workDate) }}
            </div>
            <input
              type="date"
              v-model="workDate"
              @change="onWorkDateChange"
              class="ltr"
              style="width:100%; padding:7px 8px; font-size:0.88rem; font-weight:700;"
            />
          </div>
          <button
            v-if="hasDraftData"
            type="button"
            class="btn btn-sm btn-danger-soft"
            style="align-self:flex-end; height:38px;"
            @click="confirmResetCassa"
          >
            تصفير
          </button>
        </div>

        <div v-if="isMultiShiftPattern" style="margin-top:9px;">
          <div class="cc-segment" style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); margin:0;">
            <button
              type="button"
              v-for="opt in allowedShiftTypes"
              :key="opt.val"
              class="cc-seg-btn cc-tap"
              :class="{ active: shiftType === opt.val }"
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

        <div v-if="isSlotBlocked(shiftType)" style="margin-top:7px; font-size:0.78rem; color:var(--danger); font-weight:700;">
          <template v-if="takenSlots.includes('full')">
            ⚠️ تم تسجيل «يوم كامل» مسبقاً في هذا التاريخ.
          </template>
          <template v-else-if="shiftType === 'full'">
            ⚠️ لا يمكن اختيار «يوم كامل» لوجود حصّة مسجّلة مسبقاً في هذا التاريخ.
          </template>
          <template v-else>
            ⚠️ توجد يومية مسجّلة مسبقاً لهذه الحصة في هذا التاريخ.
          </template>
        </div>
      </div>

      <!-- تبديل طريقة الإدخال (يظهر فقط إذا كان إعداد المقهى "مرن") -->
      <div v-if="canToggleEntryMode" class="cc-segment">
        <button
          type="button"
          class="cc-seg-btn cc-tap"
          :class="{ active: effectiveSalesEntryMode === 'shift_count' }"
          @click="setSalesEntryMode('shift_count')"
        >
          📦 جرد الوردية
        </button>
        <button
          type="button"
          class="cc-seg-btn cc-tap"
          :class="{ active: effectiveSalesEntryMode === 'direct' }"
          @click="setSalesEntryMode('direct')"
        >
          ☕ إدخال مباشر
        </button>
      </div>

      <!-- أ) جرد الوردية الموحّد (استلام + تزويد − متبقّي) -->
      <div v-if="effectiveSalesEntryMode === 'shift_count'" class="card">
        <div class="row" style="margin-bottom:8px;">
          <div>
            <strong style="font-size:0.94rem;">جرد الوردية (استلام ← متبقّي)</strong>
            <div class="muted" style="font-size:0.75rem;">
              {{ isShiftAllocation
                ? 'سجّل ما خُصّص للوردية، وأضف الزيادات بزر «+ تزويد»، ثم المتبقّي في النهاية'
                : 'سجّل رصيد البدء ثم المتبقّي ليُحسب المستهلك تلقائياً' }}
            </div>
          </div>
          <span v-if="handoverState.lockedOpening" class="badge badge-ok">✓ تم الاستلام</span>
        </div>

        <div class="cc-quick-grid" :style="isShiftAllocation ? 'grid-template-columns:1fr; margin-bottom:10px;' : 'margin-bottom:10px;'">
          <button
            v-if="!isShiftAllocation"
            type="button"
            class="btn btn-sm btn-outline"
            @click="fillOpeningFromSystemStock"
            :disabled="handoverState.lockedOpening"
          >
            ⚡ تعبئة برصيد النظام
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="handoverState.lockedOpening ? 'btn-outline' : 'btn-primary'"
            @click="toggleOpeningLock"
          >
            {{ handoverState.lockedOpening ? '🔓 تعديل أرقام الاستلام' : '✓ تثبيت الاستلام' }}
          </button>
        </div>

        <!-- تنبيه إذا فُعّل حساب البن بالوزن دون ربط سلعة قهوة -->
        <div v-if="coffeeConfig.enabled && !coffeeConfig.active" class="cc-alert" style="font-size:0.8rem;">
          ⚠️ حساب القهوة بالوزن مفعّل، حدّد سلعة القهوة من «الإعدادات».
        </div>

        <!-- بطاقة جرد بنّ القهوة بالوزن (بالغرام) -->
        <div
          v-if="coffeeConfig.active"
          :style="coffeeSummary.isWeightInvalid || coffeeSummary.isSplitOverflow
            ? 'background:var(--danger-soft); border:1.5px solid var(--danger); border-radius:14px; padding:11px; margin-bottom:10px;'
            : 'background:#f0fdfa; border:1.5px solid #5eead4; border-radius:14px; padding:11px; margin-bottom:10px;'"
        >
          <div class="row" style="margin-bottom:8px;">
            <div>
              <strong style="font-size:0.95rem; color:var(--primary-dark);">
                ☕ {{ coffeeConfig.stockItem?.name || 'بن قهوة' }} (بالغرام)
              </strong>
              <div class="muted" style="font-size:0.74rem;">
                عيار <strong class="num-ltr">{{ coffeeConfig.yieldPerKg }}</strong> قهوة / كغ
                • {{ coffeeConfig.mode === 'weight_unified' ? 'سعر موحّد (' + formatMi(coffeeConfig.baseProduct.price_mi) + ' مي)' : 'أسعار مختلفة' }}
              </div>
            </div>
            <button
              type="button"
              class="cc-tap"
              style="border:1px solid #0f766e; background:#fff; color:var(--primary-dark); border-radius:8px; padding:4px 9px; font-size:0.75rem; font-weight:800; font-family:inherit;"
              @click="openCoffeeRefillModal"
            >
              + تزويد<span v-if="coffeeSummary.refillVal > 0"> (<bdi class="num-ltr">{{ formatMi(coffeeSummary.refillVal) }}</bdi> غ)</span>
            </button>
          </div>

          <div class="grid-2" style="grid-template-columns:1fr 1fr; gap:8px;">
            <div>
              <label style="display:block; font-size:0.74rem; color:var(--muted); font-weight:700; margin-bottom:3px;">
                الاستلام (غ)
              </label>
              <div class="cc-stepper">
                <button type="button" class="cc-step-btn cc-tap" style="min-width:28px; height:36px;" :disabled="handoverState.lockedOpening" @click="bumpCoffeeWeight('coffeeOpening', -100)">-</button>
                <input
                  type="tel"
                  inputmode="numeric"
                  class="ltr cc-step-input"
                  style="flex:1; background:#fff;"
                  :disabled="handoverState.lockedOpening"
                  :value="handoverState.coffeeOpening"
                  @input="onCoffeeWeightInput('coffeeOpening', $event.target.value)"
                  placeholder="1 500"
                />
                <button type="button" class="cc-step-btn plus cc-tap" style="min-width:28px; height:36px;" :disabled="handoverState.lockedOpening" @click="bumpCoffeeWeight('coffeeOpening', 500)">+</button>
              </div>
            </div>
            <div>
              <label style="display:block; font-size:0.74rem; color:var(--primary-dark); font-weight:700; margin-bottom:3px;">
                المتبقّي (غ)
              </label>
              <div class="cc-stepper">
                <button type="button" class="cc-step-btn cc-tap" style="min-width:28px; height:36px;" @click="bumpCoffeeWeight('coffeeClosing', -50)">-</button>
                <input
                  type="tel"
                  inputmode="numeric"
                  class="ltr cc-step-input"
                  style="flex:1; background:#fff;"
                  :value="handoverState.coffeeClosing"
                  @input="onCoffeeWeightInput('coffeeClosing', $event.target.value)"
                  placeholder="0"
                />
                <button type="button" class="cc-step-btn plus cc-tap" style="min-width:28px; height:36px;" @click="bumpCoffeeWeight('coffeeClosing', 50)">+</button>
              </div>
            </div>
          </div>

          <div style="margin-top:8px; font-size:0.8rem;">
            <strong v-if="coffeeSummary.isWeightInvalid" style="color:var(--danger);">
              ⚠️ الوزن المتبقّي أكبر من الاستلام والتزويد (<bdi class="num-ltr">+{{ formatMi(Math.abs(coffeeSummary.consumedGrams)) }}</bdi> غ)
            </strong>
            <div v-else-if="coffeeSummary.hasBoth" class="row" style="gap:6px;">
              <span class="muted">
                مستهلك: <strong class="num-ltr">{{ formatMi(coffeeSummary.consumedGrams) }} غ</strong>
              </span>
              <strong style="color:var(--ok);">
                ← <bdi class="num-ltr">{{ coffeeSummary.totalCups }}</bdi> قهوة
                <span v-if="coffeeConfig.mode === 'weight_unified'">
                  (<bdi class="num-ltr">{{ formatMi(coffeeSummary.baseQty * Number(coffeeConfig.baseProduct.price_mi || 0)) }}</bdi> مي)
                </span>
              </strong>
            </div>
            <div v-else class="muted" style="font-size:0.75rem;">
              أدخل وزن الاستلام بالغرام ثم المتبقّي في نهاية الوردية.
            </div>
          </div>

          <!-- توزيع الأسعار المختلفة -->
          <div
            v-if="coffeeConfig.mode === 'weight_split'"
            style="margin-top:8px; padding-top:8px; border-top:1px dashed #5eead4;"
          >
            <div style="font-size:0.76rem; font-weight:700; color:var(--primary-dark); margin-bottom:4px;">
              توزيع القهاوي حسب السعر (يُحسب «{{ coffeeConfig.baseProduct.name }}» تلقائياً من الباقي):
            </div>

            <div
              v-for="op in coffeeConfig.splitOtherProducts"
              :key="op.id"
              style="background:#fff; border:1px solid var(--border); border-radius:10px; padding:7px 9px; margin-top:6px; display:flex; align-items:center; justify-content:space-between; gap:8px;"
            >
              <div style="min-width:0;">
                <strong style="font-size:0.85rem;">{{ op.name }}</strong>
                <div class="muted" style="font-size:0.72rem;"><bdi class="num-ltr">{{ formatMi(op.price_mi) }}</bdi> مي</div>
              </div>
              <div class="cc-stepper">
                <button type="button" class="cc-step-btn cc-tap" style="min-width:28px; height:32px;" @click="changeSplitCoffeeQty(op.id, -1)">-</button>
                <input
                  type="number"
                  min="0"
                  max="10000"
                  inputmode="numeric"
                  class="ltr cc-step-input"
                  style="width:52px; height:32px;"
                  :value="qtyByProduct[op.id] || 0"
                  @input="setSplitCoffeeQty(op.id, $event.target.value)"
                />
                <button type="button" class="cc-step-btn plus cc-tap" style="min-width:28px; height:32px;" @click="changeSplitCoffeeQty(op.id, 1)">+1</button>
                <button type="button" class="cc-step-btn plus cc-tap" style="min-width:28px; height:32px;" @click="changeSplitCoffeeQty(op.id, 5)">+5</button>
              </div>
            </div>

            <div style="background:var(--primary-soft); border:1px solid #99f6e4; border-radius:10px; padding:7px 9px; margin-top:6px; display:flex; align-items:center; justify-content:space-between; gap:8px;">
              <div>
                <strong style="font-size:0.86rem; color:var(--primary-dark);">{{ coffeeConfig.baseProduct.name }} (تلقائي)</strong>
                <div class="muted" style="font-size:0.72rem;"><bdi class="num-ltr">{{ formatMi(coffeeConfig.baseProduct.price_mi) }}</bdi> مي</div>
              </div>
              <strong v-if="coffeeSummary.isSplitOverflow" style="color:var(--danger); font-size:0.78rem;">
                ⚠️ العدد تجاوز الإجمالي (<bdi class="num-ltr">{{ coffeeSummary.totalCups }}</bdi>)
              </strong>
              <strong v-else style="color:var(--primary-dark); font-size:0.9rem;">
                <bdi class="num-ltr">{{ coffeeSummary.baseQty }}</bdi> {{ coffeeConfig.baseProduct.sale_unit }}
              </strong>
            </div>
          </div>
        </div>

        <!-- جدول البضائع المعدودة -->
        <div
          v-for="row in handoverRows"
          :key="row.product.id"
          class="cc-handover-row"
          :class="{ 'has-consumed': row.consumed > 0, 'has-error': row.isInvalid }"
        >
          <div class="row" style="margin-bottom:6px;">
            <div style="min-width:0;">
              <strong style="font-size:0.9rem;">{{ row.product.name }}</strong>
              <div class="muted" style="font-size:0.74rem;">
                <bdi class="num-ltr">{{ formatMi(row.product.price_mi) }}</bdi> مي / {{ row.stockItem.unit }}
              </div>
            </div>
            <button
              type="button"
              class="cc-tap"
              style="border:1px solid #0f766e; background:#fff; color:var(--primary-dark); border-radius:8px; padding:4px 9px; font-size:0.75rem; font-weight:800; font-family:inherit;"
              @click="openItemRefillModal(row)"
            >
              + تزويد<span v-if="row.manualRefills > 0"> (<bdi class="num-ltr">{{ row.manualRefills }}</bdi>)</span>
            </button>
          </div>

          <div class="grid-2" style="grid-template-columns:1fr 1fr; gap:8px;">
            <div>
              <label style="display:block; font-size:0.74rem; color:var(--muted); font-weight:700; margin-bottom:3px;">
                الاستلام ({{ row.stockItem.unit }})
              </label>
              <div class="cc-stepper">
                <button type="button" class="cc-step-btn cc-tap" style="min-width:28px; height:36px;" :disabled="handoverState.lockedOpening" @click="bumpHandoverVal('opening', row.product.id, -1)">-</button>
                <input
                  type="tel"
                  inputmode="numeric"
                  class="ltr cc-step-input"
                  style="flex:1;"
                  :disabled="handoverState.lockedOpening"
                  :value="handoverState.opening[row.product.id] ?? ''"
                  @input="onHandoverInput('opening', row.product.id, $event.target.value)"
                  :placeholder="isShiftAllocation ? '0' : String(row.stockItem.current_qty)"
                />
                <button type="button" class="cc-step-btn plus cc-tap" style="min-width:28px; height:36px;" :disabled="handoverState.lockedOpening" @click="bumpHandoverVal('opening', row.product.id, 1)">+</button>
              </div>
            </div>
            <div>
              <label style="display:block; font-size:0.74rem; color:var(--primary-dark); font-weight:700; margin-bottom:3px;">
                المتبقّي (النهاية)
              </label>
              <div class="cc-stepper">
                <button type="button" class="cc-step-btn cc-tap" style="min-width:28px; height:36px;" @click="bumpHandoverVal('closing', row.product.id, -1)">-</button>
                <input
                  type="tel"
                  inputmode="numeric"
                  class="ltr cc-step-input"
                  style="flex:1;"
                  :value="handoverState.closing[row.product.id] ?? ''"
                  @input="onHandoverInput('closing', row.product.id, $event.target.value)"
                  placeholder="0"
                />
                <button type="button" class="cc-step-btn plus cc-tap" style="min-width:28px; height:36px;" @click="bumpHandoverVal('closing', row.product.id, 1)">+</button>
              </div>
            </div>
          </div>

          <div class="row" style="margin-top:6px; font-size:0.78rem;">
            <span v-if="row.added > 0" class="badge badge-info">+ تزويد: <bdi class="num-ltr">{{ row.added }}</bdi></span>
            <span v-else class="muted" style="font-size:0.74rem;">رصيد المخزن: <strong class="num-ltr">{{ row.stockItem.current_qty }}</strong></span>
            <strong v-if="row.isInvalid" style="color:var(--danger);">⚠️ المتبقّي أكبر من الاستلام</strong>
            <strong v-else-if="row.hasBoth && row.consumed > 0" style="color:var(--ok);">
              المستهلك: <bdi class="num-ltr">{{ row.consumed }}</bdi> ← <bdi class="num-ltr">{{ formatMi(row.totalMi) }}</bdi> مي
            </strong>
            <span v-else class="muted">{{ row.hasBoth ? 'المستهلك: 0' : 'أدخل الاستلام والمتبقّي' }}</span>
          </div>
        </div>

        <!-- أصناف أخرى بالإدخال المباشر -->
        <div v-if="shiftCountSplit.direct.length" style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border);">
          <strong style="display:block; font-size:0.86rem; color:var(--muted); margin-bottom:8px;">أصناف أخرى (اضغط لإدخال العدد)</strong>
          <div class="cc-prod-grid">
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
                ✓ <bdi class="num-ltr">{{ qtyByProduct[item.product.id] }}</bdi> {{ item.product.sale_unit }}
              </div>
              <div v-else class="cc-prod-price">
                <bdi class="num-ltr">{{ formatMi(item.product.price_mi) }}</bdi> مي / {{ item.product.sale_unit }}
              </div>
              <div class="cc-prod-foot" :class="productStockFooter(item.product).cls">
                {{ productStockFooter(item.product).text }}
              </div>
            </button>
          </div>
        </div>
      </div>

      <!-- ب) الإدخال المباشر بالبطاقات -->
      <div v-else class="card">
        <strong style="display:block; font-size:0.92rem; margin-bottom:8px;">اضغط على السلعة لتسجيل البيع</strong>
        <div v-if="!activeProducts.length" style="text-align:center; padding:14px 4px;">
          <p class="muted" style="margin:0 0 12px;">لم تضف سلع المقهى بعد (القهوة، الماء، الشاي...).</p>
          <button type="button" class="btn btn-primary" @click="$emit('open-menu')">
            + إضافة سلع المقهى الآن
          </button>
        </div>
        <div v-else class="cc-prod-grid">
          <button
            v-for="p in activeProducts"
            :key="p.id"
            type="button"
            class="cc-prod-card cc-tap"
            :class="[productCategoryClass(p.category), qtyByProduct[p.id] > 0 ? 'registered' : '']"
            @click="openSaleModal(p)"
          >
            <div class="cc-prod-title">{{ p.name }}</div>
            <div v-if="qtyByProduct[p.id] > 0" class="cc-prod-sold">
              ✓ <bdi class="num-ltr">{{ qtyByProduct[p.id] }}</bdi> {{ p.sale_unit }}
            </div>
            <div v-else class="cc-prod-price">
              <bdi class="num-ltr">{{ formatMi(p.price_mi) }}</bdi> مي / {{ p.sale_unit }}
            </div>
            <div class="cc-prod-foot" :class="productStockFooter(p).cls">
              {{ productStockFooter(p).text }}
            </div>
          </button>
        </div>
      </div>

      <!-- المصاريف اليومية -->
      <div class="card">
        <div class="row" style="margin-bottom:8px;">
          <strong>المصاريف اليومية ({{ expenses.length }})</strong>
          <button type="button" class="btn btn-sm btn-primary" @click="openDailyExpenseModal">
            + مواد يومية (بالضغط)
          </button>
        </div>

        <form @submit.prevent="addUnclassifiedExpense" class="row" style="flex-wrap:nowrap; margin-bottom:6px;">
          <input
            type="tel"
            inputmode="numeric"
            :value="unclassifiedExpText"
            @input="unclassifiedExpText = formatSpacedIntInput($event.target.value)"
            class="ltr"
            style="flex:1; text-align:center; font-weight:700;"
            placeholder="مصروف آخر بالمليم..."
          />
          <button type="submit" class="btn btn-outline" style="border-color:var(--primary); color:var(--primary-dark); flex-shrink:0;">إضافة</button>
        </form>

        <div v-if="!expenses.length" class="muted" style="text-align:center; padding:4px 0; font-size:0.82rem;">
          لا توجد مصاريف يومية مسجّلة.
        </div>
        <div v-for="(ex, idx) in expenses" :key="idx" class="cc-cassa-list-row">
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

      <!-- المبيعات المسجّلة -->
      <div class="card" v-if="recordedSalesList.length">
        <div class="row" style="margin-bottom:6px;">
          <strong>مبيعات الكاسة ({{ recordedSalesList.length }})</strong>
          <span class="badge badge-ok">محفوظة تلقائياً</span>
        </div>
        <div v-for="ln in recordedSalesList" :key="ln.product.id" class="cc-cassa-list-row">
          <div style="min-width:0; flex:1;">
            <strong style="font-size:0.88rem;">{{ ln.product.name }}</strong>
            <span class="muted" style="margin-right:4px; font-size:0.8rem;">(<bdi class="num-ltr">{{ ln.qty }}</bdi> {{ ln.product.sale_unit }})</span>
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

      <!-- ملاحظة اختيارية -->
      <div class="card" style="padding:10px;">
        <input type="text" v-model.trim="shiftNote" maxlength="500" @input="resetTxId" placeholder="ملاحظة اختيارية لليومية..." />
      </div>

      <!-- زر إغلاق الكاسة -->
      <button
        type="button"
        class="btn btn-primary btn-block"
        style="min-height:48px; font-size:0.96rem;"
        :disabled="busy || !canWrite"
        @click="openCloseModal"
      >
        🔒 إغلاق الكاسة وحفظ يومية ({{ workDate }})
      </button>

      <!-- نافذة تسجيل كمية سلعة -->
      <div v-if="saleModal.product" class="modal-backdrop" style="z-index:65;" @click.self="saleModal.product = null">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:8px;">
            <div>
              <h3 style="margin:0;">{{ saleModal.product.name }}</h3>
              <div class="muted" style="font-size:0.82rem;">
                <bdi class="num-ltr">{{ formatMi(saleModal.product.price_mi) }}</bdi> مي / {{ saleModal.product.sale_unit }}
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" @click="saleModal.product = null">إغلاق</button>
          </div>

          <form @submit.prevent="confirmSaleModal">
            <div class="field">
              <label>الكمية المباعة ({{ saleModal.product.sale_unit }})</label>
              <div class="cc-chips">
                <button type="button" class="cc-chip cc-tap ltr" @click="bumpSaleQty(-1)">-1</button>
                <button type="button" class="cc-chip cc-tap ltr" @click="bumpSaleQty(1)">+1</button>
                <button type="button" class="cc-chip cc-tap ltr" @click="bumpSaleQty(5)">+5</button>
                <button type="button" class="cc-chip cc-tap ltr" @click="bumpSaleQty(10)">+10</button>
                <button type="button" class="cc-chip cc-tap" @click="saleModal.qtyText = ''">مسح</button>
              </div>
              <input
                ref="saleInputRef"
                type="tel"
                inputmode="numeric"
                :value="saleModal.qtyText"
                @input="saleModal.qtyText = formatSpacedIntInput($event.target.value)"
                class="ltr"
                style="text-align:center; font-size:1.3rem; font-weight:800; padding:10px;"
                placeholder="0"
              />
            </div>

            <div class="card" style="background:#f9fafb; padding:10px; margin-bottom:12px;">
              <div class="row">
                <span class="muted">المجموع:</span>
                <strong style="color:var(--primary); font-size:1.05rem;">
                  <bdi class="num-ltr">{{ formatMi(inputToMi(saleModal.qtyText) * Number(saleModal.product.price_mi || 0)) }}</bdi> مي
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

      <!-- نافذة التزويد أثناء الوردية (+ تزويد) -->
      <div v-if="refillModal.open" class="modal-backdrop" style="z-index:68;" @click.self="refillModal.open = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:8px;">
            <div>
              <h3 style="margin:0;">تزويد: {{ refillModal.title }}</h3>
              <div class="muted" style="font-size:0.8rem;">أدخل الكمية المضافة أثناء الوردية ({{ refillModal.unit }})</div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" @click="refillModal.open = false">إغلاق</button>
          </div>

          <form @submit.prevent="confirmRefillModal">
            <div class="field">
              <div class="cc-chips">
                <button
                  v-for="b in refillModal.quickBumps"
                  :key="b"
                  type="button"
                  class="cc-chip cc-tap num-ltr"
                  @click="bumpRefillQty(b)"
                >
                  +{{ formatMi(b) }}
                </button>
                <button type="button" class="cc-chip cc-tap" @click="refillModal.qtyText = ''">مسح</button>
              </div>
              <input
                ref="refillInputRef"
                type="tel"
                inputmode="numeric"
                :value="refillModal.qtyText"
                @input="refillModal.qtyText = formatSpacedIntInput($event.target.value)"
                class="ltr"
                style="text-align:center; font-size:1.3rem; font-weight:800; padding:10px;"
                placeholder="0"
              />
            </div>
            <button type="submit" class="btn btn-primary btn-block" :disabled="inputToMi(refillModal.qtyText) <= 0">
              + إضافة التزويد الآن
            </button>
          </form>

          <div v-if="refillModalLog.length" style="margin-top:12px;">
            <div class="muted" style="font-size:0.78rem; font-weight:700; margin-bottom:4px;">
              التزويدات المسجّلة في هذه الوردية ({{ refillModalLog.length }}):
            </div>
            <div v-for="(entry, idx) in refillModalLog" :key="idx" class="cc-cassa-list-row">
              <span>
                <strong style="color:var(--primary-dark);">+<bdi class="num-ltr">{{ formatMi(entry.qty) }}</bdi> {{ refillModal.unit }}</strong>
                <span v-if="entry.time" class="muted num-ltr" style="margin-right:6px; font-size:0.76rem;">{{ entry.time }}</span>
              </span>
              <button type="button" class="btn btn-sm btn-danger-soft" @click="removeRefillEntry(idx)">×</button>
            </div>
          </div>
        </div>
      </div>

      <!-- نافذة المواد اليومية -->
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
              {{ tag }}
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
                  class="cc-chip cc-tap num-ltr"
                  @click="bumpDailyExpAmount(amt)"
                >
                  +{{ formatMi(amt) }}
                </button>
                <button type="button" class="cc-chip cc-tap" @click="dailyExpModal.amountText = ''">مسح</button>
              </div>
              <input
                type="tel"
                inputmode="numeric"
                :value="dailyExpModal.amountText"
                @input="dailyExpModal.amountText = formatSpacedIntInput($event.target.value)"
                class="ltr"
                style="text-align:center; font-size:1.3rem; font-weight:800; padding:10px;"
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

      <!-- نافذة تأكيد إغلاق الكاسة -->
      <div v-if="closeModalOpen" class="modal-backdrop" style="z-index:65;" @click.self="!busy && (closeModalOpen = false)">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:10px;">
            <div>
              <h3 style="margin:0;">إغلاق كاسة <bdi class="num-ltr">{{ workDate }}</bdi></h3>
              <div class="muted" style="font-size:0.82rem;">{{ formatWorkDateAr(workDate) }} • {{ shiftTypeLabel(shiftType) }}</div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" :disabled="busy" @click="closeModalOpen = false">إلغاء</button>
          </div>

          <div class="card" style="background:#f9fafb; line-height:1.95; font-size:0.9rem;">
            <div class="row"><span>إجمالي المبيعات</span><strong style="color:var(--ok);"><bdi class="num-ltr">{{ formatMi(salesTotalMi) }}</bdi> مي</strong></div>
            <div class="row"><span>المصاريف اليومية</span><strong style="color:var(--danger);"><bdi class="num-ltr">-{{ formatMi(expensesTotalMi) }}</bdi> مي</strong></div>
            <div v-if="selectedWorkerWageMi > 0" class="row"><span>أجر العامل المساعد</span><strong style="color:var(--danger);"><bdi class="num-ltr">-{{ formatMi(selectedWorkerWageMi) }}</bdi> مي</strong></div>
            <hr class="divider" />
            <div class="row" style="font-size:1.05rem;">
              <strong>الصافي المحفوظ</strong>
              <strong :style="{ color: shiftNetMi >= 0 ? 'var(--primary)' : 'var(--danger)' }">
                <bdi class="num-ltr">{{ formatMi(shiftNetMi) }}</bdi> مي
              </strong>
            </div>
          </div>

          <button type="button" class="btn btn-primary btn-block" :disabled="busy" @click="executeCloseCassa">
            {{ busy ? 'جارٍ الحفظ والاعتماد...' : '✓ تأكيد إغلاق الكاسة' }}
          </button>
        </div>
      </div>

      <!-- نافذة تأكيد تصفير الكاسة -->
      <div v-if="resetConfirmOpen" class="modal-backdrop" style="z-index:70;" @click.self="resetConfirmOpen = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <h3 style="margin:0 0 8px;">تصفير الكاسة المفتوحة</h3>
          <p class="muted" style="margin:0 0 14px;">هل تريد مسح جميع المبيعات والمصاريف غير المحفوظة في الكاسة الحالية؟</p>
          <div class="row" style="gap:8px;">
            <button type="button" class="btn btn-outline" style="flex:1;" @click="resetConfirmOpen = false">إلغاء</button>
            <button type="button" class="btn btn-danger" style="flex:1.4;" @click="executeResetCassa">تأكيد التصفير</button>
          </div>
        </div>
      </div>
    </div>
  `,
};
