// =====================================================================
// CassaCafe v1.3.2 — Owner Dashboard Application Module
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
  callManageAccounts,
  getServerTime,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  daysRemaining,
  formatDate,
  translateError,
  logAppError,
  isStrongPin,
  generateRandomPin,
  WORK_PATTERNS,
  FEATURE_LABELS,
} from "./supabase.js?v=1.3.2";
import { normalizeCafeWorkSettings } from "./finance.js?v=1.3.2";
import { OwnerCassa } from "./owner-cassa.js?v=1.3.2";

createApp({
  components: { OwnerCassa },
  setup() {
    const ARABIC_DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    const ARABIC_MONTHS = [
      "جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان",
      "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
    ];
    const SHORT_ARABIC_MONTHS = [
      "جان", "فيف", "مار", "أفر", "ماي", "جوا",
      "جوي", "أوت", "سبت", "أكت", "نوف", "ديس",
    ];

    const QUICK_EXPENSE_LABELS = ["ثلج", "ماء", "حليب", "تنظيف", "غاز", "خبز", "نقل"];
    const QUICK_EXPENSE_BUMPS = [1000, 2000, 5000, 10000, 20000];
    const QUICK_FIXED_LABELS = ["كراء", "كهرباء STEG", "ماء SONEDE", "أنترنت", "beIN Sports", "صيانة"];
    const QUICK_PRICES_MI = [200, 300, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000, 10000];
    const QUICK_UNITS = ["كأس", "قارورة", "رأس", "قطعة", "حصة", "وحدة"];

    const PRODUCT_CATALOG = [
      {
        category: "قهوة ومشروبات ساخنة",
        defaultUnit: "كأس",
        items: [
          { name: "قهوة" }, { name: "إكسبراس" }, { name: "كابوسان" }, { name: "ديريكت" },
          { name: "قهوة حليب" }, { name: "قهوة عربي" }, { name: "قهوة تركي" },
          { name: "نسكافي" }, { name: "قهوة بوفريوة" }, { name: "شاي أخضر" },
          { name: "شاي أحمر" }, { name: "شاي بالنعناع" }, { name: "شاي باللوز" },
          { name: "شاي بالبندق" }, { name: "تيزانة" }, { name: "شوكولا ساخنة" },
          { name: "قوبلي (كأس ورقي)", unit: "كأس" },
        ],
      },
      {
        category: "ماء ومشروبات باردة",
        defaultUnit: "قارورة",
        items: [
          { name: "ماء 0.5 لتر", unit: "قارورة" }, { name: "ماء 1 لتر", unit: "قارورة" },
          { name: "ماء 1.5 لتر", unit: "قارورة" }, { name: "ماء غازي", unit: "قارورة" },
          { name: "كوكا كولا", unit: "قارورة" }, { name: "بوقة", unit: "قارورة" },
          { name: "فانتا", unit: "قارورة" }, { name: "سبرايت", unit: "قارورة" },
          { name: "شويبس", unit: "قارورة" }, { name: "أورانجينا", unit: "قارورة" },
          { name: "عصير معلب", unit: "علبة" }, { name: "عصير طازج", unit: "كأس" },
          { name: "ليموناضة", unit: "كأس" }, { name: "مشروب طاقة", unit: "علبة" },
          { name: "قهوة باردة", unit: "كأس" },
        ],
      },
      {
        category: "شيشة",
        defaultUnit: "رأس",
        items: [
          { name: "شيشة تفاح" }, { name: "شيشة نعناع" }, { name: "شيشة لوف" },
          { name: "شيشة عنب" }, { name: "شيشة علكة" }, { name: "شيشة فواكه" },
          { name: "تغيير رأس" },
        ],
      },
      {
        category: "حلويات ومأكولات",
        defaultUnit: "قطعة",
        items: [
          { name: "كرواسون" }, { name: "بان أو شوكولا" }, { name: "كعك" },
          { name: "مادلان" }, { name: "كريب" }, { name: "وافل" },
          { name: "توست" }, { name: "فطور صباح", unit: "وحدة" }, { name: "فاكهة جافة", unit: "طبق" },
        ],
      },
      {
        category: "ألعاب وخدمات",
        defaultUnit: "حصة",
        items: [
          { name: "بلياردو" }, { name: "بلايستيشن" }, { name: "بيبي فوت" }, { name: "كارطة / رامي" },
        ],
      },
    ];

    const STOCK_CATALOG = [
      { name: "بن قهوة", unit: "قهوة", pack_label: "كغ", pack_size: 80, low_threshold: 80 },
      { name: "قوبلي (كأس ورقي)", unit: "كأس", pack_label: "رولو", pack_size: 50, low_threshold: 50 },
      { name: "ماء 0.5 لتر", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, low_threshold: 12 },
      { name: "ماء 1 لتر", unit: "قارورة", pack_label: "ستيكة", pack_size: 6, low_threshold: 6 },
      { name: "ماء 1.5 لتر", unit: "قارورة", pack_label: "ستيكة", pack_size: 6, low_threshold: 6 },
      { name: "ماء غازي", unit: "قارورة", pack_label: "ستيكة", pack_size: 6, low_threshold: 6 },
      { name: "حليب", unit: "لتر", pack_label: "صندوق", pack_size: 6, low_threshold: 6 },
      { name: "كوكا كولا", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, low_threshold: 12 },
      { name: "بوقة", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, low_threshold: 12 },
      { name: "فانتا / غازوز", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, low_threshold: 12 },
      { name: "عصير معلب", unit: "علبة", pack_label: "صندوق", pack_size: 12, low_threshold: 6 },
      { name: "مشروب طاقة", unit: "علبة", pack_label: "صندوق", pack_size: 24, low_threshold: 6 },
      { name: "سكر", unit: "كغ", pack_label: "كيس", pack_size: 5, low_threshold: 5 },
      { name: "شاي", unit: "كغ", pack_label: "كيس", pack_size: 1, low_threshold: 1 },
      { name: "معسل شيشة", unit: "علبة", pack_label: "صندوق", pack_size: 10, low_threshold: 3 },
      { name: "فحم شيشة", unit: "كغ", pack_label: "صندوق", pack_size: 10, low_threshold: 3 },
    ];

    const booting = ref(true);
    const busy = ref(false);
    const refreshing = ref(false);
    const currentUserId = ref(null);
    const isSuperAdmin = ref(false);
    const availableCafes = ref([]);
    const cafe = ref(null);

    const serverToday = ref("");
    const serverDateStr = ref(new Date().toISOString().slice(0, 10));
    const serverEpochMs = ref(Date.now());
    const currentServerMonth = ref(new Date().toISOString().slice(0, 7));

    const tab = ref("home");
    const stockSubTab = ref("items");
    const stockFilter = ref("all");
    const menuSearch = ref("");
    const feedbackNote = ref("");
    const shareCard = ref(null);
    const ownerCassaRef = ref(null);

    const members = ref([]);
    const products = ref([]);
    const stockItems = ref([]);
    const monthShifts = ref([]);
    const unsettledShifts = ref([]);
    const monthInvoices = ref([]);
    const unsettledInvoices = ref([]);
    const fixedExpenses = ref([]);
    const recentSettlements = ref([]);

    const workSettingsForm = reactive({
      sales_entry_mode: "both",
      handover_scope: "shift_allocation",
      coffee_mode: "count",
      coffee_yield_per_kg: 80,
      coffee_stock_item_id: "",
      coffee_base_product_id: "",
    });

    const syncWorkSettingsForm = (cafeObj) => {
      const ws = normalizeCafeWorkSettings(cafeObj);
      workSettingsForm.sales_entry_mode = ws.salesEntryMode;
      workSettingsForm.handover_scope = ws.handoverScope;
      workSettingsForm.coffee_mode = ws.coffeeMode;
      workSettingsForm.coffee_yield_per_kg = ws.coffeeYieldPerKg;
      workSettingsForm.coffee_stock_item_id = ws.coffeeStockItemId;
      workSettingsForm.coffee_base_product_id = ws.coffeeBaseProductId;
    };

    const loginForm = reactive({ email: "", password: "" });
    const toast = reactive({ text: "", type: "" });
    let toastTimer = null;

    const notify = (text, type = "ok") => {
      toast.text = text;
      toast.type = type;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.text = ""; }, 4000);
    };

    const generateTxId = (prefix) => {
      const rnd = (typeof crypto !== "undefined" && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      return `${prefix}_${rnd}`;
    };

    const formatWorkDateAr = (iso) => {
      const parts = String(iso || "").trim().split("-").map(Number);
      if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso || "—";
      const [y, m, d] = parts;
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (Number.isNaN(dt.getTime())) return iso;
      return `${ARABIC_DAYS[dt.getUTCDay()]} ${d} ${ARABIC_MONTHS[m - 1] || m} ${y}`;
    };

    // ==================== النافذة المخصّصة (بدل confirm / prompt) ====================
    const uiDialogInputRef = ref(null);
    const uiDialog = reactive({
      open: false,
      mode: "confirm",
      title: "",
      message: "",
      value: "",
      placeholder: "",
      confirmText: "تأكيد",
      confirmClass: "btn-primary",
      resolve: null,
    });

    const closeUiDialog = (confirmed) => {
      const done = uiDialog.resolve;
      const result = uiDialog.mode === "prompt"
        ? (confirmed ? uiDialog.value.trim() : null)
        : Boolean(confirmed);
      uiDialog.open = false;
      uiDialog.resolve = null;
      if (done) done(result);
    };

    // ==================== إدارة زر الرجوع في الهاتف (History API) ====================
    const navStack = [];

    const pushHistoryGuard = (rearmed = false) => {
      if (!currentUserId.value || !cafe.value) return;
      history.pushState(
        rearmed ? { ccApp: true, guard: true, rearmed: true } : { ccApp: true, guard: true },
        ""
      );
    };

    const ensureBackGuard = () => {
      if (!currentUserId.value || !cafe.value) return;
      const st = history.state;
      if (!st || !st.ccApp || st.sentinel || st.rearmed) {
        history.pushState({ ccApp: true, guard: true }, "");
      }
    };

    const openConfirmDialog = ({ title, message = "", confirmText = "تأكيد", confirmClass = "btn-primary" }) =>
      new Promise((resolve) => {
        if (uiDialog.resolve) closeUiDialog(false);
        uiDialog.open = true;
        uiDialog.mode = "confirm";
        uiDialog.title = title;
        uiDialog.message = message;
        uiDialog.value = "";
        uiDialog.placeholder = "";
        uiDialog.confirmText = confirmText;
        uiDialog.confirmClass = confirmClass;
        uiDialog.resolve = resolve;
        pushHistoryGuard();
      });

    const openPromptDialog = ({ title, message = "", placeholder = "اختياري...", confirmText = "تأكيد", confirmClass = "btn-warn" }) =>
      new Promise((resolve) => {
        if (uiDialog.resolve) closeUiDialog(false);
        uiDialog.open = true;
        uiDialog.mode = "prompt";
        uiDialog.title = title;
        uiDialog.message = message;
        uiDialog.value = "";
        uiDialog.placeholder = placeholder;
        uiDialog.confirmText = confirmText;
        uiDialog.confirmClass = confirmClass;
        uiDialog.resolve = resolve;
        pushHistoryGuard();
        nextTick(() => uiDialogInputRef.value?.focus());
      });

    const formatCafeTitle = (name) => {
      const clean = String(name || "").trim();
      if (!clean) return "مقهى";
      if (clean.startsWith("مقهى") || clean.startsWith("قهوة")) return clean;
      return `مقهى ${clean}`;
    };

    const cafeDisplayTitle = computed(() => formatCafeTitle(cafe.value?.name));

    const formatMonthArabic = (ym) => {
      const [y, m] = String(ym || "").split("-").map(Number);
      if (!y || !m || m < 1 || m > 12) return ym || "";
      return `${ARABIC_MONTHS[m - 1]} ${y}`;
    };

    const currentMonthLabel = computed(() => formatMonthArabic(currentServerMonth.value));

    const formatDateTime = (iso) => {
      if (!iso) return "—";
      try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return formatDate(iso);
        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Tunis",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).formatToParts(d);
        const get = (t) => parts.find((p) => p.type === t)?.value || "";
        return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
      } catch {
        return formatDate(iso);
      }
    };

    const hasFeature = (key) => Boolean(cafe.value?.features?.[key]);
    const subDaysLeft = computed(() => daysRemaining(cafe.value?.subscription_until, serverEpochMs.value));
    const canWrite = computed(() => {
      if (!cafe.value) return false;
      if (isSuperAdmin.value) return true;
      return Boolean(cafe.value.active && subDaysLeft.value > 0);
    });

    const isOwnerOnly = computed(() => cafe.value?.work_pattern === "owner_only");
    const ownerWorksInShift = computed(() =>
      ["owner_only", "owner_with_worker", "worker_owner"].includes(cafe.value?.work_pattern)
    );

    const cassaDraft = reactive({ hasData: false, itemsCount: 0, salesMi: 0 });
    const onCassaDraftChange = (info) => {
      cassaDraft.hasData = Boolean(info?.hasData);
      cassaDraft.itemsCount = Number(info?.itemsCount || 0);
      cassaDraft.salesMi = Number(info?.salesMi || 0);
    };
    const syncCassaDraftPreview = () => {
      if (!cafe.value?.id) {
        return onCassaDraftChange({ hasData: false, itemsCount: 0, salesMi: 0 });
      }
      try {
        const raw = localStorage.getItem("cc_owner_cassa_" + cafe.value.id);
        if (!raw) return onCassaDraftChange({ hasData: false, itemsCount: 0, salesMi: 0 });
        const d = JSON.parse(raw);
        const qtyMap = d?.qtyByProduct || {};
        let salesMi = 0;
        let itemsCount = 0;
        for (const p of products.value) {
          const q = Number(qtyMap[p.id] || 0);
          if (q > 0) {
            itemsCount++;
            salesMi += q * Number(p.price_mi || 0);
          }
        }
        const hasExp = Array.isArray(d?.expenses) && d.expenses.length > 0;
        const hasOpen =
          Object.values(d?.handoverState?.opening || {}).some((v) => String(v || "").trim() !== "") ||
          String(d?.handoverState?.coffeeOpening || "").trim() !== "";
        onCassaDraftChange({ hasData: itemsCount > 0 || hasExp || hasOpen, itemsCount, salesMi });
      } catch {
        onCassaDraftChange({ hasData: false, itemsCount: 0, salesMi: 0 });
      }
    };
    const onCassaSaved = async () => {
      onCassaDraftChange({ hasData: false, itemsCount: 0, salesMi: 0 });
      navStack.length = 0;
      tab.value = "home";
      await refreshAll(false);
    };

    const activeWorkers = computed(() =>
      members.value.filter((m) => m.role === "worker" && m.active)
    );

    const activeProducts = computed(() =>
      products.value.filter((p) => p.active)
    );

    const activeStockItems = computed(() =>
      stockItems.value.filter((st) => st.active)
    );

    const stockSummary = computed(() => {
      const actives = activeStockItems.value;
      const lowCount = actives.filter((st) => st.low_threshold > 0 && st.current_qty <= st.low_threshold).length;
      const totalValueMi = actives.reduce(
        (sum, st) => sum + Math.max(0, Number(st.current_qty || 0)) * Number(st.unit_cost_mi || 0),
        0
      );
      return { count: actives.length, lowCount, totalValueMi };
    });

    const filteredStockItems = computed(() => {
      if (stockFilter.value === "low") {
        return stockItems.value.filter((st) => st.active && st.low_threshold > 0 && st.current_qty <= st.low_threshold);
      }
      return stockItems.value;
    });

    const filteredProducts = computed(() => {
      const q = menuSearch.value.toLowerCase();
      if (!q) return products.value;
      return products.value.filter((p) =>
        [p.name, p.category].some((v) => String(v || "").toLowerCase().includes(q))
      );
    });

    const activeBottomNav = computed(() => {
      if (tab.value === "home" || (tab.value === "cassa" && ownerWorksInShift.value)) return "home";
      if (tab.value === "shifts" || tab.value === "workers" || tab.value === "shift_detail") return "shifts";
      if (tab.value === "stock") return "stock";
      return "cafe";
    });

    const detailShift = reactive({
      shift: null,
      dayShifts: [],
      loading: false,
      sales: [],
      expenses: [],
    });

    const headerInfo = computed(() => {
      const ds = detailShift.shift;
      const map = {
        home: {
          title: cafeDisplayTitle.value,
          sub: `${serverToday.value || "توقيت تونس"}${isSuperAdmin.value ? " • وضع المشرف" : ""}`,
        },
        cassa: {
          title: ownerWorksInShift.value ? "الكاسة" : "كاسة الطوارئ",
          sub: `${cafeDisplayTitle.value} • ${ownerWorksInShift.value ? "وردية المالك" : "تغطية غياب عامل"}`,
        },
        shifts: {
          title: "اليوميات",
          sub: isOwnerOnly.value ? `سجل المبيعات والمصاريف — ${currentMonthLabel.value}` : `اضغط على أي يومية للتفاصيل — ${currentMonthLabel.value}`,
        },
        shift_detail: {
          title: "تفاصيل اليومية",
          sub: ds ? `${ds.work_date}${!isOwnerOnly.value ? ` • ${ds.worker_name_snapshot}` : ""}` : cafeDisplayTitle.value,
        },
        workers: { title: "العمال والتسوية", sub: "أرصدة وتسويات العمال" },
        stock: {
          title: stockSubTab.value === "items" ? "المخزن" : "فواتير الشراء",
          sub: stockSubTab.value === "items" ? "اضغط على أي بضاعة لمفصل تحركاتها" : `مشتريات شهر ${currentMonthLabel.value}`,
        },
        cafe: { title: "أقسام المقهى", sub: cafeDisplayTitle.value },
        archive: { title: "الأرشيف والرسم البياني", sub: `متابعة الأشهر والسنوات — ${cafeDisplayTitle.value}` },
        menu: { title: "السلع والأسعار", sub: `${products.value.length} سلعة` },
        finance: { title: "المصاريف وتفصيل الشهر", sub: currentMonthLabel.value },
        settings: { title: "الإعدادات ومعلومات المقهى", sub: cafeDisplayTitle.value },
      };
      return map[tab.value] || map.home;
    });

    const shiftNetMi = (s) =>
      Number(s.sales_total_mi || 0) - Number(s.expenses_total_mi || 0) - Number(s.wage_mi || 0);

    const shiftTypeLabel = (t) => ({ morning: "صباحي", evening: "مسائي", full: "يوم كامل" }[t] || t);
    const shiftStatusBadge = (st) => ({
      pending: { label: "للمراجعة", cls: "badge-warn" },
      reopened: { label: "مفتوحة للتعديل", cls: "badge-danger" },
      approved: { label: "معتمدة", cls: "badge-ok" },
    }[st] || { label: st, cls: "badge-info" });

    const SHIFT_ORDER = { morning: 1, evening: 2, full: 3 };
    const groupedMonthShifts = computed(() => {
      const map = new Map();
      for (const s of monthShifts.value) {
        const key = s.work_date || "—";
        if (!map.has(key)) {
          map.set(key, {
            work_date: key,
            shifts: [],
            salesMi: 0,
            expensesMi: 0,
            wagesMi: 0,
            netMi: 0,
            pendingCount: 0,
            reopenedCount: 0,
            allSettled: true,
          });
        }
        const g = map.get(key);
        g.shifts.push(s);
        g.salesMi += Number(s.sales_total_mi || 0);
        g.expensesMi += Number(s.expenses_total_mi || 0);
        g.wagesMi += Number(s.wage_mi || 0);
        g.netMi += shiftNetMi(s);
        if (s.status === "pending") g.pendingCount += 1;
        if (s.status === "reopened") g.reopenedCount += 1;
        if (!s.settled) g.allSettled = false;
      }
      const list = Array.from(map.values());
      for (const g of list) {
        g.shifts.sort((a, b) => (SHIFT_ORDER[a.shift_type] || 9) - (SHIFT_ORDER[b.shift_type] || 9));
      }
      return list.sort((a, b) => String(b.work_date).localeCompare(String(a.work_date)));
    });

    const dayShiftTypesLabel = (shifts) =>
      shifts.map((s) => shiftTypeLabel(s.shift_type)).join(" + ");

    const paymentSourceLabel = (src) => {
      if (isOwnerOnly.value && src === "owner_cash") return "نقداً (كاش)";
      return ({
        worker_cash: "كاسة العامل",
        owner_cash: "مال المالك",
        supplier_credit: "كريدي مزوّد",
      }[src] || src);
    };

    const invoiceStatusBadge = (st) => ({
      pending: { label: "للمراجعة", cls: "badge-warn" },
      approved: { label: "معتمدة", cls: "badge-ok" },
      rejected: { label: "مرفوضة", cls: "badge-danger" },
      reversed: { label: "معكوسة", cls: "badge-danger" },
    }[st] || { label: st, cls: "badge-info" });

    const moveTypeLabel = (t, refType) => {
      if (t === "reversal") {
        if (refType === "daily_shift" || refType === "shift") return "عكس يومية";
        if (refType === "stock_invoice" || refType === "invoice") return "عكس فاتورة";
        return "عكس حركة";
      }
      const labels = {
        sale: "بيع (يومية)",
        shift_sale: "بيع (يومية)",
        shift: "بيع (يومية)",
        shift_reopen: "إرجاع يومية",
        reopen: "إرجاع يومية",
        invoice: "شراء (فاتورة)",
        purchase: "شراء (فاتورة)",
        invoice_in: "شراء (فاتورة)",
        stock_invoice: "شراء (فاتورة)",
        invoice_reverse: "عكس فاتورة",
        reverse: "عكس فاتورة",
        inventory_count: "جرد مخزن",
        waste: "تالف / ضياع",
        manual: "تعديل يدوي",
        initial: "رصيد افتتاحي",
      };
      if (labels[t]) return labels[t];
      if (refType === "daily_shift" || refType === "shift") return "حركة يومية";
      if (refType === "stock_invoice" || refType === "invoice") return "فاتورة مخزن";
      return t || "حركة مخزن";
    };

    const stockItemById = (id) => stockItems.value.find((s) => s.id === id) || null;
    const stockItemNameById = (id) => stockItemById(id)?.name || "—";
    const memberNameById = (id) => members.value.find((m) => m.id === id)?.display_name || "عامل";
    const actorNameByUserId = (uid) => {
      if (!uid) return "";
      const m = members.value.find((x) => x.user_id === uid);
      if (m) return m.role === "owner" ? (m.display_name || "المالك") : m.display_name;
      if (uid === currentUserId.value) return isSuperAdmin.value ? "المشرف" : "المالك";
      return "";
    };

    const pendingShifts = computed(() =>
      unsettledShifts.value.filter((s) => s.status === "pending")
    );
    const attentionShifts = computed(() =>
      unsettledShifts.value.filter((s) => s.status === "pending" || s.status === "reopened")
    );
    const pendingInvoices = computed(() =>
      unsettledInvoices.value.filter((i) => i.status === "pending")
    );
    const pendingCount = computed(() => pendingShifts.value.length + pendingInvoices.value.length);

    const dueFixedAlerts = computed(() => {
      const todayMs = Date.parse(`${serverDateStr.value}T00:00:00Z`);
      return fixedExpenses.value.filter((fe) => {
        if (fe.paid_at || !fe.reminder_enabled || !fe.due_date) return false;
        const dueMs = Date.parse(`${fe.due_date}T00:00:00Z`);
        if (!Number.isFinite(dueMs)) return false;
        const diffDays = Math.ceil((dueMs - todayMs) / 86400000);
        return diffDays <= 3;
      });
    });

    const monthStats = computed(() => {
      const approvedShifts = monthShifts.value.filter((s) => s.status === "approved");
      const salesMi = approvedShifts.reduce((a, s) => a + Number(s.sales_total_mi || 0), 0);
      const expensesMi = approvedShifts.reduce((a, s) => a + Number(s.expenses_total_mi || 0), 0);
      const wagesMi = approvedShifts.reduce((a, s) => a + Number(s.wage_mi || 0), 0);

      const approvedInvs = hasFeature("stock")
        ? monthInvoices.value.filter((i) => i.status === "approved")
        : [];
      const invoicesMi = approvedInvs.reduce((a, i) => a + Number(i.total_amount_mi || 0), 0);
      const supplierCreditMi = approvedInvs
        .filter((i) => i.payment_source === "supplier_credit")
        .reduce((a, i) => a + Number(i.total_amount_mi || 0), 0);

      const fixedPaidMi = fixedExpenses.value
        .filter((fe) => Boolean(fe.paid_at))
        .reduce((a, fe) => a + Number(fe.amount_mi || 0), 0);
      const fixedUnpaidMi = fixedExpenses.value
        .filter((fe) => !fe.paid_at)
        .reduce((a, fe) => a + Number(fe.amount_mi || 0), 0);

      const totalExpensesMi = expensesMi + wagesMi + invoicesMi + fixedPaidMi;

      return {
        salesMi,
        expensesMi,
        wagesMi,
        invoicesMi,
        supplierCreditMi,
        fixedPaidMi,
        fixedUnpaidMi,
        totalExpensesMi,
        netMi: salesMi - totalExpensesMi,
      };
    });

    const workerSummary = (w) => {
      const startMs = Date.parse(w.session_started_at || w.created_at || 0);
      const wShifts = unsettledShifts.value.filter(
        (s) => s.worker_member_id === w.id && s.status === "approved" && !s.settled && Date.parse(s.created_at) >= startMs
      );
      const wInvs = unsettledInvoices.value.filter(
        (i) => i.worker_member_id === w.id && i.payment_source === "worker_cash" && i.status === "approved" && !i.settled && Date.parse(i.created_at) >= startMs
      );
      const lastSett = recentSettlements.value.find(
        (st) => st.worker_member_id === w.id && Date.parse(st.created_at) >= startMs
      );
      const shiftsNetMi = wShifts.reduce((a, s) => a + shiftNetMi(s), 0);
      const invsPaidMi = wInvs.reduce((a, i) => a + Number(i.total_amount_mi || 0), 0);
      const prevCarryMi = Number(lastSett?.carry_over_mi || 0);
      return {
        shifts: wShifts,
        invoices: wInvs,
        shiftsCount: wShifts.length,
        invsCount: wInvs.length,
        shiftsNetMi,
        invsPaidMi,
        prevCarryMi,
        grossDueMi: shiftsNetMi - invsPaidMi + prevCarryMi,
      };
    };

    // ==================== الأرشيف والرسم البياني ====================
    const archiveYear = ref(new Date().getFullYear());
    const archiveLoading = ref(false);
    const archiveMetric = ref("net");
    const archiveMonths = ref([]);
    const archiveSelectedMonth = ref("");

    const loadArchiveYear = async (year) => {
      if (!cafe.value) return;
      archiveLoading.value = true;
      try {
        const cid = cafe.value.id;
        const startMk = `${year}-01`;
        const endMk = `${year}-12`;

        const [shRes, invRes, feRes] = await Promise.all([
          supabase
            .from("daily_shifts")
            .select("month_key, sales_total_mi, expenses_total_mi, wage_mi")
            .eq("cafe_id", cid)
            .eq("status", "approved")
            .gte("month_key", startMk)
            .lte("month_key", endMk),
          hasFeature("stock")
            ? supabase
                .from("stock_invoices")
                .select("month_key, total_amount_mi")
                .eq("cafe_id", cid)
                .eq("status", "approved")
                .gte("month_key", startMk)
                .lte("month_key", endMk)
            : Promise.resolve({ data: [], error: null }),
          supabase
            .from("fixed_expenses")
            .select("month_key, amount_mi, paid_at")
            .eq("cafe_id", cid)
            .gte("month_key", startMk)
            .lte("month_key", endMk),
        ]);

        if (shRes.error) throw shRes.error;

        const buckets = [];
        for (let m = 1; m <= 12; m++) {
          const mk = `${year}-${String(m).padStart(2, "0")}`;
          buckets.push({
            monthNum: m,
            monthKey: mk,
            label: `${ARABIC_MONTHS[m - 1]} ${year}`,
            shortName: SHORT_ARABIC_MONTHS[m - 1],
            salesMi: 0,
            dailyExpensesMi: 0,
            wagesMi: 0,
            invoicesMi: 0,
            fixedPaidMi: 0,
            fixedUnpaidMi: 0,
            expensesMi: 0,
            netMi: 0,
            hasData: false,
          });
        }

        const byKey = new Map(buckets.map((b) => [b.monthKey, b]));

        for (const s of shRes.data || []) {
          const b = byKey.get(s.month_key);
          if (!b) continue;
          b.salesMi += Number(s.sales_total_mi || 0);
          b.dailyExpensesMi += Number(s.expenses_total_mi || 0);
          b.wagesMi += Number(s.wage_mi || 0);
          b.hasData = true;
        }

        for (const inv of invRes.data || []) {
          const b = byKey.get(inv.month_key);
          if (!b) continue;
          b.invoicesMi += Number(inv.total_amount_mi || 0);
          b.hasData = true;
        }

        for (const fe of feRes.data || []) {
          const b = byKey.get(fe.month_key);
          if (!b) continue;
          if (fe.paid_at) b.fixedPaidMi += Number(fe.amount_mi || 0);
          else b.fixedUnpaidMi += Number(fe.amount_mi || 0);
          b.hasData = true;
        }

        for (const b of buckets) {
          b.expensesMi = b.dailyExpensesMi + b.wagesMi + b.invoicesMi + b.fixedPaidMi;
          b.netMi = b.salesMi - b.expensesMi;
        }

        archiveMonths.value = buckets;

        const active = buckets.filter((b) => b.hasData);
        if (active.length) {
          archiveSelectedMonth.value = active[active.length - 1].monthKey;
        } else {
          archiveSelectedMonth.value = buckets[0].monthKey;
        }
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        archiveLoading.value = false;
      }
    };

    const navigateTab = (nextTab, nextSub = null) => {
      let targetTab = nextTab || "home";
      if (targetTab === "stock" && !hasFeature("stock")) targetTab = "home";
      if (targetTab === "workers" && isOwnerOnly.value) targetTab = "shifts";
      const targetSub = targetTab === "stock" ? (nextSub || stockSubTab.value) : stockSubTab.value;

      const sameView =
        tab.value === targetTab &&
        (targetTab !== "stock" || stockSubTab.value === targetSub);
      if (sameView) return;

      if (targetTab === "home") {
        navStack.length = 0;
      } else {
        const top = navStack[navStack.length - 1];
        if (top && top.tab === targetTab && (targetTab !== "stock" || top.stockSubTab === targetSub)) {
          navStack.pop();
        } else {
          navStack.push({ tab: tab.value, stockSubTab: stockSubTab.value });
          if (navStack.length > 30) navStack.shift();
        }
      }

      tab.value = targetTab;
      if (targetTab === "stock") stockSubTab.value = targetSub;
      if (targetTab === "settings") syncWorkSettingsForm(cafe.value);
      pushHistoryGuard();
    };

    const openArchive = async () => {
      navigateTab("archive");
      const y = Number(currentServerMonth.value.slice(0, 4)) || new Date().getFullYear();
      archiveYear.value = y;
      await loadArchiveYear(y);
    };

    const changeArchiveYear = async (delta) => {
      archiveYear.value += delta;
      await loadArchiveYear(archiveYear.value);
    };

    const archiveYearTotals = computed(() => {
      let salesMi = 0;
      let expensesMi = 0;
      for (const b of archiveMonths.value) {
        salesMi += b.salesMi;
        expensesMi += b.expensesMi;
      }
      return { salesMi, expensesMi, netMi: salesMi - expensesMi };
    });

    const archiveActiveMonths = computed(() =>
      [...archiveMonths.value].filter((b) => b.hasData).reverse()
    );

    const archiveFocusMonth = computed(() =>
      archiveMonths.value.find((b) => b.monthKey === archiveSelectedMonth.value) || archiveMonths.value[0] || null
    );

    const archiveChart = computed(() => {
      const topPad = 12;
      const chartH = 122;
      const slotW = 348 / 12;
      const barW = 16;

      const vals = archiveMonths.value.map((b) =>
        archiveMetric.value === "sales" ? b.salesMi
          : archiveMetric.value === "expenses" ? b.expensesMi
          : b.netMi
      );

      const maxPos = Math.max(0, ...vals);
      const minNeg = Math.min(0, ...vals);
      const allZero = maxPos === 0 && minNeg === 0;
      const span = allZero ? 1 : (maxPos - minNeg);
      const zeroY = allZero ? (topPad + chartH) : (topPad + (maxPos / span) * chartH);

      const bars = archiveMonths.value.map((b, i) => {
        const val = vals[i] || 0;
        const slotX = 6 + i * slotW;
        const cx = slotX + slotW / 2;
        const x = cx - barW / 2;
        let h = 0;
        let y = zeroY;
        if (val > 0) {
          h = Math.max(4, (val / span) * chartH);
          y = zeroY - h;
        } else if (val < 0) {
          h = Math.max(4, (Math.abs(val) / span) * chartH);
          y = zeroY;
        } else {
          h = 2;
          y = zeroY - 2;
        }

        let color = "#0f766e";
        if (archiveMetric.value === "expenses") color = "#d97706";
        else if (archiveMetric.value === "net" && val < 0) color = "#dc2626";
        else if (!b.hasData) color = "#cbd5e1";

        return {
          monthKey: b.monthKey,
          shortName: b.shortName,
          hasData: b.hasData,
          slotX,
          slotW,
          cx,
          x,
          y,
          w: barW,
          h,
          color,
        };
      });

      return { zeroY, bars };
    });

    const archiveDetail = reactive({
      month: null,
      subTab: "summary",
      loading: false,
      shifts: [],
      invoices: [],
      fixed: [],
    });

    const openArchiveMonthDetail = async (monthObj) => {
      archiveDetail.month = monthObj;
      archiveDetail.subTab = "summary";
      archiveDetail.loading = true;
      archiveDetail.shifts = [];
      archiveDetail.invoices = [];
      archiveDetail.fixed = [];
      pushHistoryGuard();
      try {
        const cid = cafe.value.id;
        const mk = monthObj.monthKey;
        const [msRes, miRes, feRes] = await Promise.all([
          supabase.from("daily_shifts").select("*").eq("cafe_id", cid).eq("month_key", mk).order("work_date", { ascending: false }),
          hasFeature("stock")
            ? supabase.from("stock_invoices").select("*").eq("cafe_id", cid).eq("month_key", mk).order("work_date", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          supabase.from("fixed_expenses").select("*").eq("cafe_id", cid).eq("month_key", mk).order("due_date", { ascending: true }),
        ]);
        archiveDetail.shifts = msRes.error ? [] : (msRes.data || []);
        archiveDetail.invoices = miRes.error ? [] : (miRes.data || []);
        archiveDetail.fixed = feRes.error ? [] : (feRes.data || []);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        archiveDetail.loading = false;
      }
    };

    // --- مشاركة واتساب ---
    const whatsappShareUrl = computed(() => {
      if (!shareCard.value) return "#";
      return `https://wa.me/?text=${encodeURIComponent(shareCard.value.text)}`;
    });
    const openShareCard = (title, lines) => {
      shareCard.value = {
        title,
        text: lines.filter((l) => l !== null && l !== undefined && l !== false).join("\n"),
      };
      pushHistoryGuard();
    };
    const copyShareCard = async () => {
      if (!shareCard.value) return;
      try {
        await navigator.clipboard.writeText(shareCard.value.text);
        notify("تم نسخ الرسالة.");
      } catch {
        notify("انسخ النص يدوياً من المربّع.", "err");
      }
    };

    // --- مفصل تحركات مادة المخزن ---
    const stockDetail = reactive({ item: null, loading: false, moves: [] });

    const stockDetailSummary = computed(() => {
      let inQty = 0;
      let saleQty = 0;
      let wasteQty = 0;
      let otherOutQty = 0;
      for (const mv of stockDetail.moves) {
        const d = Number(mv.qty_delta || 0);
        if (d > 0) {
          inQty += d;
        } else if (d < 0) {
          const absD = Math.abs(d);
          const mt = String(mv.move_type || "");
          const rt = String(mv.ref_type || "");
          if (mt === "waste") {
            wasteQty += absD;
          } else if (mt.includes("sale") || mt === "shift" || rt === "daily_shift" || rt === "shift") {
            saleQty += absD;
          } else {
            otherOutQty += absD;
          }
        }
      }
      return { inQty, saleQty, wasteQty, otherOutQty };
    });

    const loadStockMovements = async (stockItemId) => {
      if (!cafe.value || !stockItemId) return;
      stockDetail.loading = true;
      try {
        const { data, error } = await supabase
          .from("stock_movements")
          .select("id, move_type, qty_delta, qty_after, ref_type, ref_id, note, created_by, created_at")
          .eq("cafe_id", cafe.value.id)
          .eq("stock_item_id", stockItemId)
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) throw error;
        stockDetail.moves = data || [];
      } catch (e) {
        notify(translateError(e), "err");
        stockDetail.moves = [];
      } finally {
        stockDetail.loading = false;
      }
    };

    const openStockDetail = async (st) => {
      stockDetail.item = st;
      stockDetail.moves = [];
      pushHistoryGuard();
      await loadStockMovements(st.id);
    };

    // ==================== صفحة تفاصيل اليومية المستقلة ====================
    const loadShiftDetailLines = async (s) => {
      if (!s) return;
      detailShift.shift = s;
      detailShift.loading = true;
      detailShift.sales = [];
      detailShift.expenses = [];
      try {
        const [sRes, eRes] = await Promise.all([
          supabase.from("shift_sales").select("*").eq("shift_id", s.id),
          supabase.from("shift_expenses").select("*").eq("shift_id", s.id),
        ]);
        detailShift.sales = sRes.data || [];
        detailShift.expenses = eRes.data || [];
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        detailShift.loading = false;
      }
    };

    const collectDayShiftsFor = (s, sourceList = null) => {
      const pool = Array.isArray(sourceList) && sourceList.length
        ? sourceList
        : [...monthShifts.value, ...unsettledShifts.value];
      const byId = new Map();
      for (const item of pool) {
        if (item && item.work_date === s.work_date) byId.set(item.id, item);
      }
      byId.set(s.id, s);
      return Array.from(byId.values()).sort(
        (a, b) => (SHIFT_ORDER[a.shift_type] || 9) - (SHIFT_ORDER[b.shift_type] || 9)
      );
    };

    const openShiftDetail = async (s, sourceList = null) => {
      if (!s) return;
      if (archiveDetail.month) archiveDetail.month = null;
      detailShift.dayShifts = collectDayShiftsFor(s, sourceList);
      navigateTab("shift_detail");
      window.scrollTo({ top: 0, behavior: "instant" });
      await loadShiftDetailLines(s);
    };

    const openDayDetail = async (day) => {
      if (!day?.shifts?.length) return;
      await openShiftDetail(day.shifts[0], day.shifts);
    };

    const selectDetailDayShift = async (ds) => {
      if (!ds || detailShift.shift?.id === ds.id) return;
      await loadShiftDetailLines(ds);
    };

    const refreshDetailShiftIfOpen = async () => {
      if (tab.value !== "shift_detail" || !detailShift.shift?.id || !cafe.value) return;
      try {
        const targetId = detailShift.shift.id;
        const { data: fresh, error } = await supabase
          .from("daily_shifts")
          .select("*")
          .eq("id", targetId)
          .eq("cafe_id", cafe.value.id)
          .maybeSingle();

        if (error || !fresh) {
          detailShift.shift = null;
          detailShift.dayShifts = [];
          if (tab.value === "shift_detail") tab.value = "shifts";
          return;
        }

        const { data: sameDayRows } = await supabase
          .from("daily_shifts")
          .select("*")
          .eq("cafe_id", cafe.value.id)
          .eq("work_date", fresh.work_date);

        detailShift.dayShifts = collectDayShiftsFor(fresh, sameDayRows || []);
        await loadShiftDetailLines(fresh);
      } catch { /* ignore */ }
    };

    // ==================== الجلسة والبيانات ====================
    const clearState = () => {
      currentUserId.value = null;
      isSuperAdmin.value = false;
      availableCafes.value = [];
      cafe.value = null;
      members.value = [];
      products.value = [];
      stockItems.value = [];
      monthShifts.value = [];
      unsettledShifts.value = [];
      monthInvoices.value = [];
      unsettledInvoices.value = [];
      fixedExpenses.value = [];
      recentSettlements.value = [];
      detailShift.shift = null;
      detailShift.dayShifts = [];
      detailShift.sales = [];
      detailShift.expenses = [];
      stockDetail.item = null;
      stockDetail.moves = [];
      archiveDetail.month = null;
      shareCard.value = null;
      navStack.length = 0;
      loginForm.password = "";
      onCassaDraftChange({ hasData: false, itemsCount: 0, salesMi: 0 });
    };

    const checkSession = async (silent = false) => {
      if (!silent) booting.value = true;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) {
          clearState();
          return;
        }
        const { data: rows, error } = await supabase
          .from("cafe_members")
          .select("*")
          .eq("user_id", session.user.id)
          .eq("active", true);
        if (error) throw error;

        const adminOrOwner = (rows || []).filter((r) => r.role === "super_admin" || r.role === "owner");
        if (!adminOrOwner.length) {
          await supabase.auth.signOut();
          clearState();
          notify("هذا الحساب خاص بالعامل ولا يملك صلاحية لوحة المالك.", "err");
          return;
        }

        currentUserId.value = session.user.id;
        isSuperAdmin.value = adminOrOwner.some((r) => r.role === "super_admin");
        loginForm.password = "";

        const t = await getServerTime().catch(() => null);
        if (t?.today) {
          serverDateStr.value = t.today;
          serverToday.value = `${t.today} • ${t.time_hhmm}`;
          currentServerMonth.value = t.today.slice(0, 7);
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        }

        if (isSuperAdmin.value) {
          const { data: allCafes, error: cErr } = await supabase
            .from("cafes")
            .select("*")
            .order("created_at", { ascending: false });
          if (cErr) throw cErr;
          availableCafes.value = allCafes || [];
        } else {
          const ids = adminOrOwner.map((r) => r.cafe_id).filter(Boolean);
          const { data: myCafes, error: cErr } = await supabase
            .from("cafes")
            .select("*")
            .in("id", ids)
            .order("created_at", { ascending: false });
          if (cErr) throw cErr;
          availableCafes.value = myCafes || [];
        }

        const params = new URLSearchParams(window.location.search);
        const urlCafeId = params.get("cafe_id");
        const matched = urlCafeId
          ? availableCafes.value.find((c) => c.id === urlCafeId)
          : (availableCafes.value.length === 1 ? availableCafes.value[0] : null);

        if (matched) {
          await selectCafe(matched.id);
        }
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        if (!silent) booting.value = false;
      }
    };

    const selectCafe = async (cafeId) => {
      const target = availableCafes.value.find((c) => c.id === cafeId);
      if (!target) return;
      cafe.value = target;
      syncWorkSettingsForm(target);
      tab.value = "home";
      navStack.length = 0;
      pushHistoryGuard(true);
      await refreshAll(false);
    };

    const refreshAll = async (showFeedback = false) => {
      if (!cafe.value) return;
      const shouldNotify = showFeedback === true;
      busy.value = true;
      refreshing.value = true;
      try {
        const cid = cafe.value.id;
        const [t, cRes, mRes, pRes, stRes, usRes, uiRes, setRes] = await Promise.all([
          getServerTime().catch(() => null),
          supabase.from("cafes").select("*").eq("id", cid).single(),
          supabase.from("cafe_members").select("*").eq("cafe_id", cid).order("slot", { ascending: true }),
          supabase.from("products").select("*").eq("cafe_id", cid).order("sort_order", { ascending: true }).order("name", { ascending: true }),
          supabase.from("stock_items").select("*").eq("cafe_id", cid).order("sort_order", { ascending: true }).order("name", { ascending: true }),
          supabase.from("daily_shifts").select("*").eq("cafe_id", cid).eq("settled", false).in("status", ["pending", "reopened", "approved"]).order("work_date", { ascending: false }),
          supabase.from("stock_invoices").select("*").eq("cafe_id", cid).eq("settled", false).in("status", ["pending", "approved"]).order("work_date", { ascending: false }),
          supabase.from("worker_settlements").select("*").eq("cafe_id", cid).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(200),
        ]);

        if (t?.today) {
          serverDateStr.value = t.today;
          serverToday.value = `${t.today} • ${t.time_hhmm}`;
          currentServerMonth.value = t.today.slice(0, 7);
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        }
        if (cRes.error) throw cRes.error;
        if (mRes.error) throw mRes.error;
        if (pRes.error) throw pRes.error;

        cafe.value = cRes.data;
        syncWorkSettingsForm(cRes.data);
        members.value = mRes.data || [];
        products.value = pRes.data || [];
        stockItems.value = stRes.error ? [] : (stRes.data || []);
        syncCassaDraftPreview();
        unsettledShifts.value = usRes.error ? [] : (usRes.data || []);
        unsettledInvoices.value = uiRes.error ? [] : (uiRes.data || []);
        recentSettlements.value = setRes.error ? [] : (setRes.data || []);

        if (stockDetail.item) {
          const updated = stockItems.value.find((x) => x.id === stockDetail.item.id);
          stockDetail.item = updated || null;
          if (updated) await loadStockMovements(updated.id);
        }

        await refreshMonthData(false);
        await refreshDetailShiftIfOpen();
        if (tab.value === "archive") {
          await loadArchiveYear(archiveYear.value);
        }
        if (shouldNotify) notify("تم تحديث البيانات بنجاح.");
      } catch (e) {
        notify(translateError(e), "err");
        logAppError({ cafeId: cafe.value?.id, role: isSuperAdmin.value ? "super_admin" : "owner", screen: "refreshAll", message: e?.message || e });
      } finally {
        busy.value = false;
        refreshing.value = false;
      }
    };

    const refreshMonthData = async (manageBusy = true) => {
      if (!cafe.value) return;
      if (manageBusy) busy.value = true;
      try {
        const cid = cafe.value.id;
        const mk = currentServerMonth.value;
        const [msRes, miRes, feRes] = await Promise.all([
          supabase.from("daily_shifts").select("*").eq("cafe_id", cid).eq("month_key", mk).order("work_date", { ascending: false }).order("created_at", { ascending: false }),
          hasFeature("stock")
            ? supabase.from("stock_invoices").select("*").eq("cafe_id", cid).eq("month_key", mk).order("work_date", { ascending: false }).order("invoice_number", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          supabase.from("fixed_expenses").select("*").eq("cafe_id", cid).eq("month_key", mk).order("due_date", { ascending: true }),
        ]);
        if (msRes.error) throw msRes.error;
        monthShifts.value = msRes.data || [];
        monthInvoices.value = miRes.error ? [] : (miRes.data || []);
        fixedExpenses.value = feRes.error ? [] : (feRes.data || []);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        if (manageBusy) busy.value = false;
      }
    };

    const saveWorkSettings = async () => {
      if (!cafe.value || !canWrite.value) return;
      const yieldVal = Math.max(20, Math.min(500, Math.round(Number(workSettingsForm.coffee_yield_per_kg || 80))));
      workSettingsForm.coffee_yield_per_kg = yieldVal;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("update_cafe_work_settings", {
          p_cafe_id: cafe.value.id,
          p_sales_entry_mode: workSettingsForm.sales_entry_mode,
          p_handover_scope: workSettingsForm.handover_scope,
          p_coffee_mode: workSettingsForm.coffee_mode,
          p_coffee_yield_per_kg: yieldVal,
          p_coffee_stock_item_id: workSettingsForm.coffee_stock_item_id || null,
          p_coffee_base_product_id: workSettingsForm.coffee_base_product_id || null,
        });
        if (error) throw error;
        notify("تم حفظ إعدادات طريقة العمل بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const login = async () => {
      busy.value = true;
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: loginForm.email,
          password: loginForm.password,
        });
        if (error) throw error;
        await checkSession(true);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const logout = async () => {
      try { await supabase.auth.signOut(); } finally { clearState(); }
    };

    // ==================== 1. منطق اليوميات ====================
    const shiftModal = reactive({
      open: false,
      client_tx_id: "",
      reopenShiftId: null,
      work_date: "",
      shift_type: "full",
      worker_member_id: "",
      note: "",
      auto_approve: true,
      qtyByProduct: {},
      expenses: [],
      extraProductIds: [],
    });

    const resetShiftTxId = () => { shiftModal.client_tx_id = generateTxId("sh"); };

    const shiftModalProducts = computed(() =>
      products.value.filter((p) => p.active || shiftModal.extraProductIds.includes(p.id))
    );

    const shiftFormTotals = computed(() => {
      let salesMi = 0;
      for (const p of shiftModalProducts.value) {
        const q = Number(shiftModal.qtyByProduct[p.id] || 0);
        if (q > 0) salesMi += q * Number(p.price_mi || 0);
      }
      let expensesMi = 0;
      for (const ex of shiftModal.expenses) {
        expensesMi += inputToMi(ex.amount_mi_text);
      }
      return { salesMi, expensesMi };
    });

    const changeShiftProductQty = (productId, delta) => {
      const cur = Math.round(Number(shiftModal.qtyByProduct[productId] || 0));
      shiftModal.qtyByProduct[productId] = Math.max(0, Math.min(100000, cur + delta));
      resetShiftTxId();
    };

    const addQuickShiftExpense = (label) => {
      shiftModal.expenses.push({ label, amount_mi_text: "", time: "" });
      resetShiftTxId();
    };

    const bumpExpenseAmount = (ex, addMi) => {
      const nextMi = Math.max(0, inputToMi(ex.amount_mi_text) + addMi);
      ex.amount_mi_text = nextMi > 0 ? formatMi(nextMi) : "";
      resetShiftTxId();
    };

    const openShiftModal = async (editShift = null) => {
      shiftModal.client_tx_id = generateTxId("sh");
      shiftModal.qtyByProduct = {};
      shiftModal.expenses = [];
      shiftModal.extraProductIds = [];
      shiftModal.auto_approve = true;

      if (editShift) {
        shiftModal.reopenShiftId = editShift.id;
        shiftModal.work_date = editShift.work_date;
        shiftModal.shift_type = isOwnerOnly.value ? "full" : editShift.shift_type;
        shiftModal.worker_member_id = (isOwnerOnly.value || editShift.is_owner_shift) ? "" : (editShift.worker_member_id || "");
        shiftModal.note = editShift.note || "";
        busy.value = true;
        try {
          const [sRes, eRes] = await Promise.all([
            supabase.from("shift_sales").select("*").eq("shift_id", editShift.id),
            supabase.from("shift_expenses").select("*").eq("shift_id", editShift.id),
          ]);
          for (const ln of sRes.data || []) {
            if (ln.product_id) {
              shiftModal.qtyByProduct[ln.product_id] = Number(ln.qty || 0);
              shiftModal.extraProductIds.push(ln.product_id);
            }
          }
          shiftModal.expenses = (eRes.data || []).map((ex) => ({
            label: ex.label || "",
            amount_mi_text: formatMi(ex.amount_mi),
            time: ex.expense_time || "",
          }));
          shiftModal.open = true;
          pushHistoryGuard();
        } catch (e) {
          notify(translateError(e), "err");
        } finally {
          busy.value = false;
        }
      } else {
        shiftModal.reopenShiftId = null;
        shiftModal.work_date = serverDateStr.value;
        shiftModal.shift_type = isOwnerOnly.value
          ? "full"
          : (cafe.value?.work_pattern === "worker_owner" || cafe.value?.work_pattern === "two_workers" ? "evening" : "full");
        shiftModal.worker_member_id = "";
        shiftModal.note = "";
        shiftModal.open = true;
        pushHistoryGuard();
      }
    };

    const addShiftExpenseRow = () => {
      shiftModal.expenses.push({ label: "", amount_mi_text: "", time: "" });
      resetShiftTxId();
    };
    const removeShiftExpenseRow = (idx) => {
      shiftModal.expenses.splice(idx, 1);
      resetShiftTxId();
    };

    const submitShiftForm = async () => {
      const sales = [];
      for (const p of shiftModalProducts.value) {
        const qty = Math.round(Number(shiftModal.qtyByProduct[p.id] || 0));
        if (qty > 0) sales.push({ product_id: p.id, qty });
      }
      const expenses = [];
      for (const ex of shiftModal.expenses) {
        const amt = inputToMi(ex.amount_mi_text);
        if (amt > 0) expenses.push({ label: ex.label || "مصروف يومي", amount_mi: amt, time: ex.time || "" });
      }
      if (!sales.length && !expenses.length) {
        return notify(translateError("EMPTY_SHIFT"), "err");
      }

      busy.value = true;
      try {
        const { error } = await supabase.rpc("submit_shift", {
          p_client_tx_id: shiftModal.client_tx_id,
          p_work_date: shiftModal.work_date,
          p_shift_type: isOwnerOnly.value ? "full" : shiftModal.shift_type,
          p_sales: sales,
          p_expenses: expenses,
          p_note: shiftModal.note,
          p_session_version: null,
          p_reopen_shift_id: shiftModal.reopenShiftId,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: isOwnerOnly.value ? null : (shiftModal.worker_member_id || null),
          p_auto_approve: isOwnerOnly.value ? true : shiftModal.auto_approve,
        });
        if (error) throw error;
        shiftModal.open = false;
        notify(shiftModal.reopenShiftId ? "تم حفظ تعديل اليومية بنجاح." : "تم حفظ اليومية.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const approveShiftModal = reactive({ shift: null, wage_mi_text: "0" });
    const openApproveShiftModal = (s) => {
      approveShiftModal.shift = s;
      approveShiftModal.wage_mi_text = formatMi(s.wage_mi);
      pushHistoryGuard();
    };
    const confirmApproveShift = async () => {
      if (!approveShiftModal.shift) return;
      busy.value = true;
      try {
        const wageMi = approveShiftModal.shift.is_owner_shift ? 0 : inputToMi(approveShiftModal.wage_mi_text);
        const { error } = await supabase.rpc("approve_shift", {
          p_shift_id: approveShiftModal.shift.id,
          p_wage_mi: wageMi,
        });
        if (error) throw error;
        approveShiftModal.shift = null;
        notify("تم اعتماد اليومية بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const reopenShiftAction = async (s) => {
      const reason = await openPromptDialog({
        title: "إرجاع اليومية للعامل",
        message: `إعادة فتح يومية ${s.work_date} (${s.worker_name_snapshot}) ليعدّلها العامل ويعيد إرسالها:`,
        placeholder: "اكتب سبب الإرجاع (اختياري)...",
        confirmText: "إرجاع للعامل",
        confirmClass: "btn-warn",
      });
      if (reason === null) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("reopen_shift", { p_shift_id: s.id, p_reason: reason });
        if (error) throw error;
        notify("تم إرجاع اليومية للعامل للتعديل.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const deleteShiftAction = async (s) => {
      const isApproved = s.status === "approved";
      const stockNote = isApproved && hasFeature("stock") ? " وسيتم إرجاع المخزون المخصوم تلقائياً." : "";
      let reason = "";

      if (isOwnerOnly.value || s.is_owner_shift) {
        const ok = await openConfirmDialog({
          title: "حذف اليومية",
          message: `تأكيد حذف يومية ${s.work_date} نهائياً؟${stockNote}`,
          confirmText: "حذف نهائي",
          confirmClass: "btn-danger",
        });
        if (!ok) return;
        reason = "حذف من لوحة المالك";
      } else {
        const inputReason = await openPromptDialog({
          title: "إلغاء وحذف اليومية",
          message: `تأكيد حذف يومية ${s.work_date} (${s.worker_name_snapshot}) نهائياً؟ سيصل إشعار للعامل داخل التطبيق.${stockNote}`,
          placeholder: "سبب الإلغاء (اختياري)...",
          confirmText: "حذف نهائي",
          confirmClass: "btn-danger",
        });
        if (inputReason === null) return;
        reason = inputReason;
      }

      busy.value = true;
      try {
        const { error } = await supabase.rpc("delete_shift", { p_shift_id: s.id, p_reason: reason });
        if (error) throw error;
        notify("تم حذف اليومية بنجاح.");
        if (tab.value === "shift_detail" && detailShift.shift?.id === s.id) {
          detailShift.shift = null;
          detailShift.dayShifts = [];
          goBackInApp();
        }
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 2. منطق العمال والتسوية ====================
    const settleModal = reactive({
      worker: null,
      client_tx_id: "",
      shifts: [],
      invoices: [],
      selectedShiftIds: [],
      selectedInvoiceIds: [],
      prevCarryMi: 0,
      paid_mi_text: "0",
      note: "",
    });

    const resetSettleTxId = () => { settleModal.client_tx_id = generateTxId("st"); };

    const settleComputed = computed(() => {
      const shiftsNetMi = settleModal.shifts
        .filter((s) => settleModal.selectedShiftIds.includes(s.id))
        .reduce((a, s) => a + shiftNetMi(s), 0);
      const invsPaidMi = settleModal.invoices
        .filter((i) => settleModal.selectedInvoiceIds.includes(i.id))
        .reduce((a, i) => a + Number(i.total_amount_mi || 0), 0);
      const grossDueMi = shiftsNetMi - invsPaidMi + Number(settleModal.prevCarryMi || 0);
      const absPaidMi = inputToMi(settleModal.paid_mi_text);
      const signedPaidMi = grossDueMi < 0 ? -absPaidMi : absPaidMi;
      const nextCarryMi = grossDueMi - signedPaidMi;
      return { grossDueMi, signedPaidMi, nextCarryMi };
    });

    const onSettleSelectionChange = () => {
      resetSettleTxId();
      settleModal.paid_mi_text = formatMi(Math.abs(settleComputed.value.grossDueMi));
    };

    const openSettleModal = async (w) => {
      busy.value = true;
      try {
        const { data: latestRow } = await supabase
          .from("worker_settlements")
          .select("carry_over_mi")
          .eq("cafe_id", cafe.value.id)
          .eq("worker_member_id", w.id)
          .gte("created_at", w.session_started_at || w.created_at)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle();

        const sum = workerSummary(w);
        settleModal.worker = w;
        settleModal.client_tx_id = generateTxId("st");
        settleModal.shifts = sum.shifts;
        settleModal.invoices = sum.invoices;
        settleModal.selectedShiftIds = sum.shifts.map((s) => s.id);
        settleModal.selectedInvoiceIds = sum.invoices.map((i) => i.id);
        settleModal.prevCarryMi = Number(latestRow?.carry_over_mi ?? sum.prevCarryMi ?? 0);
        settleModal.note = "";
        settleModal.paid_mi_text = formatMi(Math.abs(settleComputed.value.grossDueMi));
        pushHistoryGuard();
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const submitSettleWorker = async () => {
      if (!settleModal.worker) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("settle_worker", {
          p_worker_member_id: settleModal.worker.id,
          p_month_key: currentServerMonth.value,
          p_shift_ids: settleModal.selectedShiftIds,
          p_invoice_ids: settleModal.selectedInvoiceIds,
          p_paid_amount_mi: settleComputed.value.signedPaidMi,
          p_note: settleModal.note,
          p_client_tx_id: settleModal.client_tx_id,
        });
        if (error) throw error;
        settleModal.worker = null;
        notify("تمّت التسوية بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const workerEditModal = reactive({ worker: null, display_name: "", wage_mi_text: "0" });
    const openEditWorkerModal = (w) => {
      workerEditModal.worker = w;
      workerEditModal.display_name = w.display_name || "";
      workerEditModal.wage_mi_text = formatMi(w.default_wage_mi);
      pushHistoryGuard();
    };
    const submitEditWorker = async () => {
      if (!workerEditModal.worker) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("update_worker_wage_name", {
          p_member_id: workerEditModal.worker.id,
          p_display_name: workerEditModal.display_name,
          p_default_wage_mi: inputToMi(workerEditModal.wage_mi_text),
        });
        if (error) throw error;
        workerEditModal.worker = null;
        notify("تم تحديث بيانات العامل.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const pinModal = reactive({ worker: null, pin: "" });
    const openPinModal = (w) => {
      pinModal.worker = w;
      pinModal.pin = generateRandomPin();
      pushHistoryGuard();
    };
    const submitWorkerPin = async () => {
      if (!pinModal.worker) return;
      if (!isStrongPin(pinModal.pin)) return notify(translateError("INVALID_PIN"), "err");
      busy.value = true;
      try {
        const w = pinModal.worker;
        const pin = pinModal.pin;
        await callManageAccounts({
          action: "set_worker_pin",
          cafe_id: cafe.value.id,
          slot: w.slot,
          pin,
        });
        pinModal.worker = null;
        notify("تم تحديث رمز PIN.");
        openShareCard(`رمز PIN الجديد (${w.display_name})`, [
          `بيانات دخول العامل — ${cafeDisplayTitle.value}`,
          `رمز المقهى: ${cafe.value.code}`,
          `المقعد: ${w.slot}`,
          `رمز PIN الجديد: ${pin}`,
        ]);
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const resetModal = reactive({
      worker: null,
      new_name: "",
      new_wage_mi_text: "0",
      new_pin: "",
      force: false,
      canForce: false,
      warning: "",
    });
    const openResetModal = (w) => {
      resetModal.worker = w;
      resetModal.new_name = "";
      resetModal.new_wage_mi_text = formatMi(w.default_wage_mi);
      resetModal.new_pin = w.user_id ? generateRandomPin() : "";
      resetModal.force = false;
      resetModal.canForce = false;
      resetModal.warning = "";
      pushHistoryGuard();
    };
    const submitResetWorker = async () => {
      if (!resetModal.worker) return;
      if (resetModal.worker.user_id && !isStrongPin(resetModal.new_pin)) {
        return notify(translateError("INVALID_PIN"), "err");
      }
      busy.value = true;
      try {
        const w = resetModal.worker;
        const pin = resetModal.new_pin;
        await callManageAccounts({
          action: "reset_worker_slot",
          cafe_id: cafe.value.id,
          slot: w.slot,
          new_name: resetModal.new_name,
          new_wage_mi: inputToMi(resetModal.new_wage_mi_text),
          new_pin: pin || undefined,
          force: resetModal.force,
        });
        resetModal.worker = null;
        notify("تم تصفير المقعد لعامل جديد.");
        if (w.user_id && pin) {
          openShareCard(`بيانات العامل الجديد (${w.slot})`, [
            `مرحباً بك في CassaCafe — ${cafeDisplayTitle.value}`,
            `رمز المقهى: ${cafe.value.code}`,
            `المقعد: ${w.slot}`,
            `رمز PIN: ${pin}`,
          ]);
        }
        await refreshAll(false);
      } catch (e) {
        if (e?.message === "WORKER_HAS_UNSETTLED_ITEMS") {
          resetModal.canForce = false;
          resetModal.force = false;
          resetModal.warning = `يوجد ${e.details?.pending_shifts || 0} يومية و ${e.details?.pending_invoices || 0} فاتورة غير مُسوّاة. سوّها أولاً قبل التصفير.`;
        } else if (e?.message === "WORKER_HAS_CARRY_OVER") {
          resetModal.canForce = true;
          resetModal.warning = `يوجد رصيد مرحّل بقيمة ${formatMi(e.details?.carry_over_mi || 0)} مي بذمّة العامل السابق.`;
        }
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 3. منطق السلع والأسعار ====================
    const productModal = reactive({
      open: false,
      id: null,
      name: "",
      category: "",
      price_mi_text: "",
      sale_unit: "كأس",
      stock_item_id: "",
      stock_deduct_qty: 1,
      customCategoryMode: false,
      customNameMode: false,
    });

    const allProductCategories = computed(() => {
      const base = PRODUCT_CATALOG.map((c) => c.category);
      const custom = [];
      for (const p of products.value) {
        const c = String(p.category || "").trim();
        if (c && c !== "عام" && !base.includes(c) && !custom.includes(c)) {
          custom.push(c);
        }
      }
      return [...base, ...custom];
    });

    const currentCategoryPresets = computed(() => {
      const found = PRODUCT_CATALOG.find((c) => c.category === productModal.category);
      return found ? found.items : [];
    });

    const existingProductNames = computed(() =>
      new Set(products.value.map((p) => String(p.name || "").trim().toLowerCase()))
    );

    const selectProductCategory = (cat) => {
      productModal.category = cat;
      productModal.customCategoryMode = false;
      const found = PRODUCT_CATALOG.find((c) => c.category === cat);
      if (!productModal.id) {
        if (found) {
          productModal.sale_unit = found.defaultUnit;
          productModal.customNameMode = false;
          productModal.name = "";
        } else {
          productModal.customNameMode = true;
        }
      }
    };

    const enableCustomCategory = () => {
      productModal.customCategoryMode = true;
      productModal.category = "";
      if (!productModal.id) productModal.customNameMode = true;
    };

    const selectProductPreset = (preset) => {
      productModal.name = preset.name;
      productModal.customNameMode = false;
      const found = PRODUCT_CATALOG.find((c) => c.category === productModal.category);
      productModal.sale_unit = preset.unit || found?.defaultUnit || "كأس";
    };

    const enableCustomProductName = () => {
      productModal.customNameMode = true;
      productModal.name = "";
    };

    const setQuickPrice = (priceMi) => {
      productModal.price_mi_text = formatMi(priceMi);
    };

    const bumpProductPrice = (deltaMi) => {
      const next = Math.max(0, inputToMi(productModal.price_mi_text) + deltaMi);
      productModal.price_mi_text = next > 0 ? formatMi(next) : "";
    };

    const openProductModal = (p) => {
      productModal.open = true;
      productModal.id = p?.id || null;
      if (p) {
        productModal.name = p.name || "";
        productModal.category = p.category || PRODUCT_CATALOG[0].category;
        productModal.price_mi_text = formatMi(p.price_mi);
        productModal.sale_unit = p.sale_unit || "كأس";
        productModal.stock_item_id = p.stock_item_id || "";
        productModal.stock_deduct_qty = Number(p.stock_deduct_qty || 1);
        productModal.customCategoryMode = !allProductCategories.value.includes(productModal.category);
        productModal.customNameMode = true;
      } else {
        productModal.name = "";
        productModal.category = PRODUCT_CATALOG[0].category;
        productModal.price_mi_text = "";
        productModal.sale_unit = PRODUCT_CATALOG[0].defaultUnit;
        productModal.stock_item_id = "";
        productModal.stock_deduct_qty = 1;
        productModal.customCategoryMode = false;
        productModal.customNameMode = false;
      }
      pushHistoryGuard();
    };

    const saveProduct = async (keepOpen = false) => {
      if (!productModal.name.trim()) return notify("اختر سلعة أو اكتب اسمها.", "err");
      const priceMi = inputToMi(productModal.price_mi_text);
      if (priceMi <= 0) return notify("أدخل سعراً أكبر من صفر.", "err");
      const linkedStock = hasFeature("stock") && productModal.stock_item_id ? productModal.stock_item_id : null;
      const catName = productModal.category.trim() || "عام";
      const payload = {
        name: productModal.name.trim(),
        category: catName,
        price_mi: priceMi,
        sale_unit: productModal.sale_unit.trim() || "وحدة",
        stock_item_id: linkedStock,
        stock_deduct_qty: linkedStock ? Math.max(1, Math.round(Number(productModal.stock_deduct_qty || 1))) : 0,
        updated_at: new Date().toISOString(),
      };
      busy.value = true;
      try {
        const { error } = productModal.id
          ? await supabase.from("products").update(payload).eq("id", productModal.id).eq("cafe_id", cafe.value.id)
          : await supabase.from("products").insert({ ...payload, cafe_id: cafe.value.id, active: true });
        if (error) throw error;

        await refreshAll(false);

        if (keepOpen === true && !productModal.id) {
          notify(`تمت إضافة «${payload.name}» — اختر السلعة التالية.`);
          productModal.name = "";
          productModal.price_mi_text = "";
          productModal.stock_item_id = "";
          productModal.stock_deduct_qty = 1;
          productModal.customCategoryMode = false;
          productModal.category = catName;
          productModal.customNameMode = !PRODUCT_CATALOG.some((c) => c.category === catName);
        } else {
          productModal.open = false;
          notify("تم حفظ السلعة.");
        }
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const toggleProductActive = async (p) => {
      busy.value = true;
      try {
        const { error } = await supabase
          .from("products")
          .update({ active: !p.active, updated_at: new Date().toISOString() })
          .eq("id", p.id)
          .eq("cafe_id", cafe.value.id);
        if (error) throw error;
        p.active = !p.active;
        notify(p.active ? "تم تفعيل السلعة." : "تم إيقاف السلعة.");
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 4. منطق المخزن والاختيار المتعدد والفواتير ====================
    const existingStockNames = computed(() =>
      new Set(stockItems.value.map((s) => String(s.name || "").trim().toLowerCase()))
    );

    const availableStockCatalogPresets = computed(() =>
      STOCK_CATALOG.filter((p) => !existingStockNames.value.has(p.name.trim().toLowerCase()))
    );

    const stockItemModal = reactive({
      open: false,
      id: null,
      mode: "multi",
      selectedPresets: [],
      coffee_yield: 80,
      name: "",
      unit: "قارورة",
      pack_label: "ستيكة",
      pack_size: 12,
      unit_cost_mi_text: "0",
      low_threshold: 5,
      current_qty: 0,
    });

    const toggleStockPreset = (presetName) => {
      if (existingStockNames.value.has(presetName.trim().toLowerCase())) return;
      const idx = stockItemModal.selectedPresets.indexOf(presetName);
      if (idx === -1) stockItemModal.selectedPresets.push(presetName);
      else stockItemModal.selectedPresets.splice(idx, 1);
    };

    const selectAllAvailablePresets = () => {
      stockItemModal.selectedPresets = availableStockCatalogPresets.value.map((p) => p.name);
    };

    const clearSelectedPresets = () => {
      stockItemModal.selectedPresets = [];
    };

    const openStockItemModal = (st) => {
      stockItemModal.open = true;
      stockItemModal.id = st?.id || null;
      stockItemModal.selectedPresets = [];
      stockItemModal.coffee_yield = normalizeCafeWorkSettings(cafe.value).coffeeYieldPerKg || 80;
      stockItemModal.mode = st ? "single" : (availableStockCatalogPresets.value.length ? "multi" : "single");
      stockItemModal.name = st?.name || "";
      stockItemModal.unit = st?.unit || "قارورة";
      stockItemModal.pack_label = st?.pack_label || "ستيكة";
      stockItemModal.pack_size = Number(st?.pack_size || 12);
      stockItemModal.unit_cost_mi_text = st ? formatMi(st.unit_cost_mi) : "";
      stockItemModal.low_threshold = Number(st?.low_threshold || 5);
      stockItemModal.current_qty = Number(st?.current_qty || 0);
      pushHistoryGuard();
    };

    const saveSelectedStockPresets = async () => {
      if (!stockItemModal.selectedPresets.length) return;
      const nowIso = new Date().toISOString();
      const coffeeYield = Math.max(20, Math.min(500, Math.round(Number(stockItemModal.coffee_yield || 80))));
      const rows = STOCK_CATALOG
        .filter(
          (p) =>
            stockItemModal.selectedPresets.includes(p.name) &&
            !existingStockNames.value.has(p.name.trim().toLowerCase())
        )
        .map((p) => {
          const isCoffee = p.name === "بن قهوة";
          const packSize = isCoffee ? coffeeYield : Math.max(1, Math.round(Number(p.pack_size || 1)));
          const lowThreshold = isCoffee ? coffeeYield : Math.max(0, Math.round(Number(p.low_threshold || 0)));
          return {
            cafe_id: cafe.value.id,
            name: p.name,
            unit: p.unit,
            pack_label: p.pack_label,
            pack_size: packSize,
            unit_cost_mi: 0,
            low_threshold: lowThreshold,
            current_qty: 0,
            active: true,
            updated_at: nowIso,
          };
        });

      if (!rows.length) {
        stockItemModal.open = false;
        return;
      }

      busy.value = true;
      try {
        const { error } = await supabase.from("stock_items").insert(rows);
        if (error) throw error;
        stockItemModal.open = false;
        stockItemModal.selectedPresets = [];
        notify(`تمت إضافة ${rows.length} بضائع للمخزن بنجاح.`);
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const saveStockItem = async () => {
      const payload = {
        name: stockItemModal.name,
        unit: stockItemModal.unit || "وحدة",
        pack_label: stockItemModal.pack_label || stockItemModal.unit,
        pack_size: Math.max(1, Math.round(Number(stockItemModal.pack_size || 1))),
        unit_cost_mi: inputToMi(stockItemModal.unit_cost_mi_text),
        low_threshold: Math.max(0, Math.round(Number(stockItemModal.low_threshold || 0))),
        updated_at: new Date().toISOString(),
      };
      busy.value = true;
      try {
        const { error } = stockItemModal.id
          ? await supabase.from("stock_items").update(payload).eq("id", stockItemModal.id).eq("cafe_id", cafe.value.id)
          : await supabase.from("stock_items").insert({
              ...payload,
              cafe_id: cafe.value.id,
              current_qty: Math.max(0, Math.round(Number(stockItemModal.current_qty || 0))),
              active: true,
            });
        if (error) throw error;
        stockItemModal.open = false;
        notify("تم حفظ البضاعة في المخزن.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const toggleStockItemActive = async (st) => {
      busy.value = true;
      try {
        const { error } = await supabase
          .from("stock_items")
          .update({ active: !st.active, updated_at: new Date().toISOString() })
          .eq("id", st.id)
          .eq("cafe_id", cafe.value.id);
        if (error) throw error;
        st.active = !st.active;
        notify(st.active ? "تم تفعيل المادة." : "تم إيقاف المادة.");
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const adjustModal = reactive({ item: null, move_type: "inventory_count", qty_delta: 0, note: "" });
    const openAdjustStockModal = (st, moveType = "inventory_count", defaultDelta = 0) => {
      adjustModal.item = st;
      adjustModal.move_type = moveType;
      adjustModal.qty_delta = defaultDelta;
      adjustModal.note = "";
      pushHistoryGuard();
    };
    const bumpAdjustDelta = (delta) => {
      adjustModal.qty_delta = Math.round(Number(adjustModal.qty_delta || 0)) + delta;
    };
    const submitAdjustStock = async () => {
      if (!adjustModal.item || !adjustModal.qty_delta) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("adjust_stock", {
          p_stock_item_id: adjustModal.item.id,
          p_move_type: adjustModal.move_type,
          p_qty_delta: Math.round(Number(adjustModal.qty_delta)),
          p_note: adjustModal.note,
        });
        if (error) throw error;
        adjustModal.item = null;
        notify("تم تعديل المخزون.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // --- الفاتورة ---
    const invoiceModal = reactive({
      open: false,
      client_tx_id: "",
      work_date: "",
      supplier_name: "",
      payment_source: "owner_cash",
      worker_member_id: "",
      note: "",
      auto_approve: true,
      items: [],
    });

    const invoiceQuickAdd = reactive({
      open: false,
      manual: false,
      name: "",
      unit: "قارورة",
      pack_label: "ستيكة",
      pack_size: 6,
    });

    const recentSuppliers = computed(() => {
      const seen = [];
      for (const inv of [...monthInvoices.value, ...unsettledInvoices.value]) {
        const name = String(inv.supplier_name || "").trim();
        if (name && !seen.includes(name)) seen.push(name);
        if (seen.length >= 6) break;
      }
      return seen;
    });

    const resetInvoiceTxId = () => { invoiceModal.client_tx_id = generateTxId("inv"); };
    const invoiceFormTotalMi = computed(() =>
      invoiceModal.items.reduce((a, ln) => a + inputToMi(ln.line_cost_mi_text), 0)
    );

    const removeInvoiceLine = (idx) => {
      invoiceModal.items.splice(idx, 1);
      resetInvoiceTxId();
    };

    const recalcInvoiceLineCost = (ln) => {
      const st = stockItemById(ln.stock_item_id);
      if (!st || !st.unit_cost_mi) return;
      const units = ln.by_unit ? Number(ln.pack_qty || 0) : Number(ln.pack_qty || 0) * Number(st.pack_size || 1);
      ln.line_cost_mi_text = formatMi(units * Number(st.unit_cost_mi));
    };

    const onInvoiceQtyChange = (ln) => { recalcInvoiceLineCost(ln); resetInvoiceTxId(); };
    const bumpInvoiceQty = (ln, delta) => {
      ln.pack_qty = Math.max(1, Math.round(Number(ln.pack_qty || 1)) + delta);
      onInvoiceQtyChange(ln);
    };

    const quickPickInvoiceItem = (st) => {
      const existing = invoiceModal.items.find((ln) => ln.stock_item_id === st.id);
      if (existing) {
        bumpInvoiceQty(existing, 1);
        return;
      }
      const ln = { stock_item_id: st.id, pack_qty: 1, by_unit: false, line_cost_mi_text: "" };
      invoiceModal.items.push(ln);
      recalcInvoiceLineCost(ln);
      resetInvoiceTxId();
    };

    const createStockItemAndPick = async (spec) => {
      const cleanName = String(spec.name || "").trim();
      if (!cleanName) return;

      const found = stockItems.value.find((s) => String(s.name || "").trim().toLowerCase() === cleanName.toLowerCase());
      if (found) {
        if (!found.active) {
          await supabase.from("stock_items").update({ active: true, updated_at: new Date().toISOString() }).eq("id", found.id).eq("cafe_id", cafe.value.id);
          found.active = true;
        }
        quickPickInvoiceItem(found);
        return;
      }

      busy.value = true;
      try {
        const { data, error } = await supabase
          .from("stock_items")
          .insert({
            cafe_id: cafe.value.id,
            name: cleanName,
            unit: String(spec.unit || "وحدة").trim() || "وحدة",
            pack_label: String(spec.pack_label || spec.unit || "عبوة").trim() || "عبوة",
            pack_size: Math.max(1, Math.round(Number(spec.pack_size || 1))),
            unit_cost_mi: 0,
            low_threshold: Math.max(0, Math.round(Number(spec.low_threshold ?? 5))),
            current_qty: 0,
            active: true,
            updated_at: new Date().toISOString(),
          })
          .select()
          .single();
        if (error) throw error;
        stockItems.value.push(data);
        quickPickInvoiceItem(data);
        notify(`تمت إضافة «${data.name}» للمخزن وللفاتورة.`);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const quickCreateStockAndPick = async (preset) => {
      await createStockItemAndPick(preset);
    };

    const submitManualStockAndPick = async () => {
      if (!invoiceQuickAdd.name.trim()) return;
      await createStockItemAndPick({
        name: invoiceQuickAdd.name,
        unit: invoiceQuickAdd.unit,
        pack_label: invoiceQuickAdd.pack_label,
        pack_size: invoiceQuickAdd.pack_size,
        low_threshold: 5,
      });
      invoiceQuickAdd.name = "";
      invoiceQuickAdd.manual = false;
    };

    const openInvoiceModal = () => {
      invoiceModal.open = true;
      invoiceModal.client_tx_id = generateTxId("inv");
      invoiceModal.work_date = serverDateStr.value;
      invoiceModal.supplier_name = "";
      invoiceModal.payment_source = "owner_cash";
      invoiceModal.worker_member_id = activeWorkers.value[0]?.id || "";
      invoiceModal.note = "";
      invoiceModal.auto_approve = true;
      invoiceModal.items = [];
      invoiceQuickAdd.open = activeStockItems.value.length === 0;
      invoiceQuickAdd.manual = false;
      invoiceQuickAdd.name = "";
      invoiceQuickAdd.unit = "قارورة";
      invoiceQuickAdd.pack_label = "ستيكة";
      invoiceQuickAdd.pack_size = 6;
      pushHistoryGuard();
    };

    const submitInvoiceForm = async () => {
      const items = invoiceModal.items
        .filter((ln) => ln.stock_item_id && Number(ln.pack_qty) > 0)
        .map((ln) => ({
          stock_item_id: ln.stock_item_id,
          pack_qty: Math.round(Number(ln.pack_qty)),
          by_unit: Boolean(ln.by_unit),
          line_cost_mi: inputToMi(ln.line_cost_mi_text),
        }));
      if (!items.length) return notify(translateError("EMPTY_INVOICE"), "err");

      const src = isOwnerOnly.value && invoiceModal.payment_source === "worker_cash"
        ? "owner_cash"
        : invoiceModal.payment_source;

      busy.value = true;
      try {
        const { error } = await supabase.rpc("submit_stock_invoice", {
          p_client_tx_id: invoiceModal.client_tx_id,
          p_work_date: invoiceModal.work_date,
          p_supplier_name: invoiceModal.supplier_name,
          p_payment_source: src,
          p_items: items,
          p_note: invoiceModal.note,
          p_session_version: null,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: (!isOwnerOnly.value && src === "worker_cash") ? (invoiceModal.worker_member_id || null) : null,
          p_auto_approve: isOwnerOnly.value ? true : invoiceModal.auto_approve,
        });
        if (error) throw error;
        invoiceModal.open = false;
        notify(isOwnerOnly.value || invoiceModal.auto_approve ? "تم حفظ الفاتورة وإضافتها للمخزون." : "تم حفظ الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const detailInvoice = reactive({ inv: null, loading: false, items: [] });
    const openInvoiceDetail = async (inv) => {
      detailInvoice.inv = inv;
      detailInvoice.loading = true;
      detailInvoice.items = [];
      pushHistoryGuard();
      try {
        const { data } = await supabase.from("stock_invoice_items").select("*").eq("invoice_id", inv.id);
        detailInvoice.items = data || [];
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        detailInvoice.loading = false;
      }
    };

    const approveInvoiceAction = async (inv) => {
      const ok = await openConfirmDialog({
        title: "اعتماد الفاتورة",
        message: `اعتماد فاتورة #${inv.invoice_number} وإضافة موادها للمخزون؟`,
        confirmText: "اعتماد",
        confirmClass: "btn-primary",
      });
      if (!ok) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("approve_stock_invoice", { p_invoice_id: inv.id });
        if (error) throw error;
        notify("تم اعتماد الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const rejectInvoiceAction = async (inv) => {
      const reason = await openPromptDialog({
        title: "رفض الفاتورة",
        message: `سبب رفض فاتورة #${inv.invoice_number} (اختياري):`,
        placeholder: "اكتب سبب الرفض...",
        confirmText: "رفض الفاتورة",
        confirmClass: "btn-danger",
      });
      if (reason === null) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("reject_stock_invoice", { p_invoice_id: inv.id, p_reason: reason });
        if (error) throw error;
        notify("تم رفض الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const reverseInvoiceAction = async (inv) => {
      const reason = await openPromptDialog({
        title: "عكس الفاتورة",
        message: `سبب عكس فاتورة #${inv.invoice_number} وخصم كمياتها من المخزون:`,
        placeholder: "سبب العكس (اختياري)...",
        confirmText: "عكس الفاتورة",
        confirmClass: "btn-warn",
      });
      if (reason === null) return;
      busy.value = true;
      try {
        const { error } = await supabase.rpc("reverse_stock_invoice", { p_invoice_id: inv.id, p_reason: reason });
        if (error) throw error;
        notify("تم عكس الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 5. المصاريف الثابتة والملاحظات ====================
    const fixedModal = reactive({
      open: false,
      title: "",
      amount_mi_text: "",
      due_date: "",
      reminder_enabled: true,
      is_paid: false,
    });
    const openFixedModal = () => {
      fixedModal.open = true;
      fixedModal.title = "";
      fixedModal.amount_mi_text = "";
      fixedModal.due_date = `${currentServerMonth.value}-01`;
      fixedModal.reminder_enabled = true;
      fixedModal.is_paid = false;
      pushHistoryGuard();
    };
    const saveFixedExpense = async () => {
      const amountMi = inputToMi(fixedModal.amount_mi_text);
      if (amountMi <= 0) return notify("أدخل مبلغاً أكبر من صفر.", "err");
      busy.value = true;
      try {
        const { error } = await supabase.from("fixed_expenses").insert({
          cafe_id: cafe.value.id,
          month_key: currentServerMonth.value,
          title: fixedModal.title,
          amount_mi: amountMi,
          due_date: fixedModal.due_date || null,
          reminder_enabled: fixedModal.reminder_enabled,
          paid_at: fixedModal.is_paid ? new Date().toISOString() : null,
          created_by: currentUserId.value,
        });
        if (error) throw error;
        fixedModal.open = false;
        notify("تم حفظ المصروف الثابت.");
        await refreshMonthData();
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };
    const markFixedPaid = async (fe) => {
      busy.value = true;
      try {
        const { error } = await supabase
          .from("fixed_expenses")
          .update({ paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", fe.id)
          .eq("cafe_id", cafe.value.id);
        if (error) throw error;
        notify("تم تسجيل الدفع.");
        await refreshMonthData(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };
    const markFixedUnpaid = async (fe) => {
      busy.value = true;
      try {
        const { error } = await supabase
          .from("fixed_expenses")
          .update({ paid_at: null, updated_at: new Date().toISOString() })
          .eq("id", fe.id)
          .eq("cafe_id", cafe.value.id);
        if (error) throw error;
        notify("تم إلغاء حالة الدفع.");
        await refreshMonthData(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };
    const deleteFixedExpense = async (fe) => {
      const ok = await openConfirmDialog({
        title: "حذف المصروف",
        message: `حذف مصروف «${fe.title}»؟`,
        confirmText: "حذف",
        confirmClass: "btn-danger",
      });
      if (!ok) return;
      busy.value = true;
      try {
        const { error } = await supabase
          .from("fixed_expenses")
          .delete()
          .eq("id", fe.id)
          .eq("cafe_id", cafe.value.id);
        if (error) throw error;
        notify("تم حذف المصروف.");
        await refreshMonthData(false);
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    const sendFeedback = async () => {
      if (feedbackNote.value.length < 3) return;
      busy.value = true;
      try {
        const { error } = await supabase.from("trial_feedback").insert({
          cafe_id: cafe.value.id,
          user_id: currentUserId.value,
          screen: `owner:${tab.value}`,
          note: feedbackNote.value,
        });
        if (error) throw error;
        feedbackNote.value = "";
        notify("تم إرسال الملاحظة للمشرف العام.");
      } catch (e) {
        notify(translateError(e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== إغلاق النوافذ والرجوع الداخلي ====================
    const closeTopModal = () => {
      if (uiDialog.open) { closeUiDialog(false); return true; }
      if (shareCard.value) { shareCard.value = null; return true; }
      if (tab.value === "cassa" && ownerCassaRef.value?.closeTopModal?.()) return true;
      if (adjustModal.item) { adjustModal.item = null; return true; }
      if (detailInvoice.inv) { detailInvoice.inv = null; return true; }
      if (approveShiftModal.shift) { approveShiftModal.shift = null; return true; }
      if (workerEditModal.worker) { workerEditModal.worker = null; return true; }
      if (pinModal.worker) { pinModal.worker = null; return true; }
      if (resetModal.worker) { resetModal.worker = null; return true; }
      if (stockItemModal.open) { stockItemModal.open = false; return true; }
      if (archiveDetail.month) { archiveDetail.month = null; return true; }
      if (stockDetail.item) { stockDetail.item = null; return true; }
      if (shiftModal.open) { shiftModal.open = false; return true; }
      if (settleModal.worker) { settleModal.worker = null; return true; }
      if (productModal.open) { productModal.open = false; return true; }
      if (invoiceModal.open) { invoiceModal.open = false; return true; }
      if (fixedModal.open) { fixedModal.open = false; return true; }
      return false;
    };

    const goBackInApp = () => {
      if (closeTopModal()) return;

      if (tab.value === "home") {
        navStack.length = 0;
        return;
      }

      while (navStack.length) {
        const prev = navStack.pop();
        let targetTab = prev.tab || "home";
        if (targetTab === "stock" && !hasFeature("stock")) targetTab = "home";
        if (targetTab === "workers" && isOwnerOnly.value) targetTab = "shifts";
        if (targetTab === "shift_detail" && !detailShift.shift) targetTab = "shifts";
        const targetSub = targetTab === "stock" ? (prev.stockSubTab || "items") : stockSubTab.value;

        if (targetTab === tab.value && (targetTab !== "stock" || targetSub === stockSubTab.value)) {
          continue;
        }
        tab.value = targetTab;
        if (targetTab === "stock") stockSubTab.value = targetSub;
        return;
      }

      tab.value = "home";
    };

    const onPopState = (e) => {
      if (!currentUserId.value || !cafe.value) return;
      const st = e.state;
      if (!st || !st.guard) {
        pushHistoryGuard(true);
      }
      goBackInApp();
    };

    onMounted(() => {
      history.replaceState({ ccApp: true, sentinel: true }, "");
      window.addEventListener("popstate", onPopState);
      document.addEventListener("click", ensureBackGuard, { passive: true });
      checkSession(false);
    });

    onUnmounted(() => {
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", ensureBackGuard);
    });

    return {
      QUICK_EXPENSE_LABELS, QUICK_EXPENSE_BUMPS, QUICK_FIXED_LABELS, QUICK_PRICES_MI, QUICK_UNITS, STOCK_CATALOG,
      booting, busy, refreshing, currentUserId, isSuperAdmin, availableCafes, cafe,
      formatCafeTitle, cafeDisplayTitle, formatWorkDateAr,
      serverToday, serverDateStr, currentServerMonth, currentMonthLabel,
      tab, stockSubTab, stockFilter, menuSearch, feedbackNote, shareCard, whatsappShareUrl, ownerCassaRef,
      workSettingsForm, saveWorkSettings,
      navigateTab, goBackInApp, pushHistoryGuard,
      uiDialog, uiDialogInputRef, closeUiDialog,
      products, activeProducts, filteredProducts, stockItems, activeStockItems, filteredStockItems, stockSummary, activeWorkers,
      activeBottomNav, headerInfo,
      monthShifts, groupedMonthShifts, dayShiftTypesLabel,
      attentionShifts, pendingShifts, monthInvoices, pendingInvoices,
      fixedExpenses, dueFixedAlerts, recentSettlements,
      subDaysLeft, canWrite, isOwnerOnly, ownerWorksInShift, cassaDraft, onCassaDraftChange, onCassaSaved,
      pendingCount, monthStats,
      loginForm, toast, notify,
      archiveYear, archiveLoading, archiveMetric, archiveSelectedMonth, archiveYearTotals,
      archiveActiveMonths, archiveFocusMonth, archiveChart, archiveDetail,
      openArchive, changeArchiveYear, openArchiveMonthDetail,
      stockDetail, stockDetailSummary,
      allProductCategories, currentCategoryPresets, existingProductNames,
      selectProductCategory, enableCustomCategory, selectProductPreset, enableCustomProductName, setQuickPrice, bumpProductPrice,
      shiftModal, shiftModalProducts, shiftFormTotals, detailShift, approveShiftModal,
      settleModal, settleComputed, workerEditModal, pinModal, resetModal,
      productModal, stockItemModal, existingStockNames, toggleStockPreset, selectAllAvailablePresets, clearSelectedPresets, saveSelectedStockPresets, adjustModal,
      invoiceModal, invoiceQuickAdd, recentSuppliers, availableStockCatalogPresets, invoiceFormTotalMi, detailInvoice, fixedModal,
      WORK_PATTERNS, FEATURE_LABELS,
      hasFeature, formatMi, inputToMi, formatSpacedIntInput, formatDate, formatDateTime, shiftNetMi, shiftTypeLabel, shiftStatusBadge,
      paymentSourceLabel, invoiceStatusBadge, moveTypeLabel, stockItemById, stockItemNameById, memberNameById, actorNameByUserId, workerSummary, generateRandomPin,
      login, logout, selectCafe, refreshAll, refreshMonthData, copyShareCard,
      openStockDetail,
      changeShiftProductQty, addQuickShiftExpense, bumpExpenseAmount,
      openShiftModal, resetShiftTxId, addShiftExpenseRow, removeShiftExpenseRow, submitShiftForm,
      openDayDetail, openShiftDetail, selectDetailDayShift, openApproveShiftModal, confirmApproveShift, reopenShiftAction, deleteShiftAction,
      openSettleModal, resetSettleTxId, onSettleSelectionChange, submitSettleWorker,
      openEditWorkerModal, submitEditWorker, openPinModal, submitWorkerPin, openResetModal, submitResetWorker,
      openProductModal, saveProduct, toggleProductActive,
      openStockItemModal, saveStockItem, toggleStockItemActive, openAdjustStockModal, bumpAdjustDelta, submitAdjustStock,
      openInvoiceModal, resetInvoiceTxId, removeInvoiceLine, onInvoiceQtyChange, bumpInvoiceQty,
      quickPickInvoiceItem, quickCreateStockAndPick, submitManualStockAndPick,
      submitInvoiceForm, openInvoiceDetail, approveInvoiceAction, rejectInvoiceAction, reverseInvoiceAction,
      openFixedModal, saveFixedExpense, markFixedPaid, markFixedUnpaid, deleteFixedExpense, sendFeedback,
    };
  },
}).mount("#app");
