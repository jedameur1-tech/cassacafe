// =====================================================================
// CassaCafe v1.3.9 — Owner Dashboard Application Module
// - Loads shift-board.js?v=1.3.8 (LTR-isolated numbers & larger inputs)
// - Empty line cost on purchase pick + per-line >0 validation
// - Dynamic Help & Quickstart guide matching all active screens/modes
// - 3 Stock tabs | 4 Expense categories | Weight (kg/g) | Workers due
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
  callManageAccounts,
  getServerTime,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  daysRemaining,
  formatDate,
  translateError,
  logLoginFailure,
  isStrongPin,
  generateRandomPin,
  WORK_PATTERNS,
  FEATURE_LABELS,
} from "./supabase.js?v=1.3.6";
import { isCoffeeBeanStockItem } from "./finance.js?v=1.3.6";
import { ShiftBoard } from "./shift-board.js?v=1.3.8";
import { CafeSetup } from "./cafe-setup.js?v=1.3.6";

const OWNER_EMAIL_KEY = "cc_last_owner_email";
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

function loadSavedOwnerEmail() {
  try { return localStorage.getItem(OWNER_EMAIL_KEY) || ""; } catch { return ""; }
}
function saveOwnerEmail(email) {
  try {
    if (email) localStorage.setItem(OWNER_EMAIL_KEY, String(email).trim());
  } catch { /* ignore */ }
}

function workerPortalUrl() {
  try {
    return new URL("./worker.html", window.location.href).href;
  } catch {
    return "./worker.html";
  }
}

function addDaysIso(isoDate, deltaDays) {
  const parts = String(isoDate || "").trim().split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return isoDate || "";
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  if (Number.isNaN(dt.getTime())) return isoDate || "";
  return dt.toISOString().slice(0, 10);
}

function addMonthsIso(isoDate, months) {
  const parts = String(isoDate || "").trim().split("-").map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return isoDate || "";
  const [y, m, d] = parts;
  const totalMonths = (y * 12 + (m - 1)) + Number(months || 0);
  const nextY = Math.floor(totalMonths / 12);
  const nextM = (totalMonths % 12) + 1;
  const maxDay = new Date(Date.UTC(nextY, nextM, 0)).getUTCDate();
  const clampedD = Math.min(d, maxDay);
  return `${nextY}-${String(nextM).padStart(2, "0")}-${String(clampedD).padStart(2, "0")}`;
}

createApp({
  components: { ShiftBoard, CafeSetup },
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

    const QUICK_EXPENSE_LABELS = ["ثلج", "ماء مصفّى", "حليب", "نعناع", "تنظيف", "غاز", "نقل"];
    const QUICK_EXPENSE_BUMPS = [1000, 2000, 5000, 10000, 20000];
    const EXPENSE_CATEGORIES = [
      {
        id: "consumables",
        label: "استهلاكية وغلة",
        icon: "🍋",
        color: "#b45309",
        bg: "#fffbeb",
        border: "#fcd34d",
        defaultPaid: true,
        presets: [
          "سكر", "حليب", "ليمون / برتقال", "نعناع", "شاي / ماء زهر",
          "شكولين", "ماء مصفّى / ثلج", "Agitateurs / Pailles", "قوبلي (بدون مخزن)", "مواد تنظيف",
        ],
      },
      {
        id: "rent_subs",
        label: "الكراء والاشتراكات",
        icon: "🏠",
        color: "#6d28d9",
        bg: "#f5f3ff",
        border: "#ddd6fe",
        defaultPaid: false,
        presets: ["كراء المقهى", "beIN Sports", "أنترنت / Wi-Fi", "أداءات / بلدية / CNSS"],
      },
      {
        id: "utilities",
        label: "الماء والكهرباء والغاز",
        icon: "⚡",
        color: "#0369a1",
        bg: "#f0f9ff",
        border: "#bae6fd",
        defaultPaid: false,
        presets: ["كهرباء STEG", "ماء SONEDE", "قارورة غاز"],
      },
      {
        id: "maintenance",
        label: "الصيانة والمعدات",
        icon: "🔧",
        color: "#0f766e",
        bg: "#f0fdfa",
        border: "#99f6e4",
        defaultPaid: true,
        presets: [
          "صيانة ماكينة القهوة", "صيانة عامة", "كؤوس بلورية وفناجين",
          "لوازم لعب (رامي / كارطة)", "تجهيزات وكراسي",
        ],
      },
    ];
    const QUICK_FIXED_LABELS = EXPENSE_CATEGORIES.flatMap((c) => c.presets);
    const BEIN_DURATIONS = [
      { months: 1, label: "شهر" },
      { months: 3, label: "3 أشهر" },
      { months: 6, label: "6 أشهر" },
      { months: 12, label: "سنة" },
    ];

    const initialToday = getTunisTodayIso();

    const booting = ref(true);
    const busy = ref(false);
    const refreshing = ref(false);
    const currentUserId = ref(null);
    const isSuperAdmin = ref(false);
    const availableCafes = ref([]);
    const cafe = ref(null);

    const serverToday = ref("");
    const serverDateStr = ref(initialToday);
    const serverEpochMs = ref(Date.now());
    const currentServerMonth = ref(initialToday.slice(0, 7));

    // التبويبات الرئيسية والفرعية
    const tab = ref("home"); // 'home' | 'cassa' | 'accounting' | 'shift_detail' | 'stock' | 'settings'
    const accountingSubTab = ref("shifts"); // 'shifts' | 'fixed' | 'settlements' | 'archive'
    const stockSubTab = ref("items"); // 'items' | 'invoices' | 'inventory'
    const settingsSubTab = ref("catalog"); // 'catalog' | 'workers' | 'cafe'

    const stockFilter = ref("all"); // 'all' | 'low' | 'out'
    const shiftListFilter = ref("all"); // 'all' | 'unsettled'
    const fixedCategoryFilter = ref("all"); // 'all' | 'consumables' | 'rent_subs' | 'utilities' | 'maintenance'
    const feedbackNote = ref("");
    const shareCard = ref(null);
    const ownerCassaRef = ref(null);
    const cafeSetupRef = ref(null);

    const members = ref([]);
    const products = ref([]);
    const stockItems = ref([]);
    const monthShifts = ref([]);
    const unsettledShifts = ref([]);
    const monthInvoices = ref([]);
    const unsettledInvoices = ref([]);
    const creditInvoices = ref([]);
    const monthCreditPayments = ref([]);
    const fixedExpenses = ref([]);
    const dueFixedReminders = ref([]);
    const recentSettlements = ref([]);

    const loginForm = reactive({ email: loadSavedOwnerEmail(), password: "" });
    const toast = reactive({ text: "", type: "" });
    let toastTimer = null;
    let lastRefreshAt = 0;

    const notify = (text, type = "ok") => {
      toast.text = text;
      toast.type = type;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.text = ""; }, 4000);
    };

    const recordOwnerError = (screen, err) =>
      translateError(err, {
        silentLog: false,
        screen,
        cafeId: cafe.value?.id || null,
      });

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
    const visibleFeatureEntries = computed(() =>
      Object.entries(FEATURE_LABELS || {}).filter(([k]) => ["stock", "trial_feedback"].includes(k))
    );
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

    // ==================== المساعدة الذكية حسب الصفحة (Aide) ====================
    const helpModal = reactive({
      open: false,
      view: "current",
      topic: "home",
    });

    const HELP_TOPICS = computed(() => {
      const list = [
        { id: "home", label: "🏠 الرئيسية" },
        { id: "cassa", label: "☕ الكاسة" },
        { id: "accounting", label: "📊 المحاسبة" },
      ];
      if (hasFeature("stock")) {
        list.push({ id: "stock", label: "📦 المخزن" });
      }
      list.push({ id: "settings", label: "⚙️ الإعدادات" });
      return list;
    });

    const QUICKSTART_STEPS = computed(() => {
      const steps = [
        {
          title: "اضبط القهوة والسلع أولاً",
          desc: "من «الإعدادات ← القهوة والسلع»: حدّد دوزة القهوة وثمنها والكوب الورقي، ثم أضف سلع المقهى بوضوح.",
        },
      ];
      if (hasFeature("stock")) {
        steps.push({
          title: "أدخل بضاعة المخزن من «شراء بضاعة»",
          desc: "من «المخزن ← شراء بضاعة» اضغط على المواد المشتراة، أدخل العدد والمبلغ الجملي، فيرتفع الرصيد وتُحسب التكلفة تلقائياً بالمتوسط المرجّح.",
        });
      }
      if (isOwnerOnly.value) {
        steps.push({
          title: "سجّل يومياتك من «الكاسة»",
          desc: "افتح «☕ فتح الكاسة» من الرئيسية لتسجيل بداية الوردية ثم الباقي في النهاية، أو أضف يومية مباشرةً من «المحاسبة ← + يومية».",
        });
      } else {
        steps.push({
          title: "سلّم رمز الدخول للعمال أو افتح الكاسة",
          desc: "من «الإعدادات ← العمال» شارك رابط العامل ورمز المقهى ورقم PIN عبر واتساب، وتابع يومياتهم واعتمادها من «المحاسبة».",
        });
      }
      steps.push({
        title: "تابع المصاريف" + (hasFeature("stock") ? " والجرد" : "") + (!isOwnerOnly.value ? " والتسويات" : ""),
        desc:
          "سجّل الاستهلاكية والفواتير من المربّعات الأربعة في «المحاسبة ← المصاريف»" +
          (hasFeature("stock") ? "، وجرّد رصيدك من «المخزن ← جرد فعلي»" : "") +
          (!isOwnerOnly.value ? "، وسوِّ ذمّة العمال من «التسويات»" : "") +
          ".",
      });
      return steps;
    });

    const currentHelpData = computed(() => {
      const t = helpModal.topic;

      if (t === "home") {
        const items = [
          "<strong>ربح الشهر الحالي:</strong> البطاقة الخضراء تعرض صافي شهرك (إجمالي المبيعات المعتمدة ناقص المصاريف والفواتير المدفوعة فعلياً).",
          "<strong>التنبيهات الفورية:</strong> عند وجود يومية أو فاتورة للمراجعة، أو مصروف اقترب موعده، اضغط على الشريط الأصفر للانتقال إليه مباشرة.",
        ];
        if (!isOwnerOnly.value) {
          items.push("<strong>المبلغ عند العمال:</strong> بطاقة «المبلغ الموجود عند العمال» تعرض ذمّة كل عامل فوراً، والضغط عليها ينقلك مباشرةً إلى التسوية.");
        }
        if (ownerWorksInShift.value) {
          items.push("<strong>فتح الكاسة:</strong> اضغط <strong>«☕ فتح الكاسة»</strong> لتسجيل مبيعاتك ومصاريفك اليومية خطوة بخطوة.");
        }
        return {
          blocks: [
            {
              heading: "🏠 الشاشة الرئيسية",
              highlight: tab.value === "home",
              items,
            },
          ],
          actionTab: ownerWorksInShift.value && canWrite.value ? "cassa" : null,
          actionSub: null,
          actionLabel: "☕ فتح الكاسة الآن ⬅",
        };
      }

      if (t === "cassa") {
        return {
          blocks: [
            {
              heading: "☕ الكاسة (3 خطوات متسلسلة)",
              highlight: tab.value === "cassa",
              items: [
                "<strong>1. البداية (المستلم):</strong> أدخل وزن البنّ <strong>بالغرام</strong> وعدد السلع في بداية الوردية ثم اضغط «حفظ البداية» (تُحفظ محلياً في الهاتف).",
                "<strong>2. الباقي والتزويد:</strong> أي بضاعة تضاف أثناء العمل سجّلها بزر <strong>«+ تزويد»</strong>، وفي نهاية الوردية أدخل ما بقي ليُحسب المباع تلقائياً.",
                "<strong>3. المحاسبة والإغلاق:</strong> سجّل بقية السلع بالعدد (شاي، عصير، شيشة...) والمصاريف اليومية ثم أغلق الكاسة.",
              ],
            },
          ],
          actionTab: tab.value !== "cassa" && canWrite.value ? "cassa" : null,
          actionSub: null,
          actionLabel: "☕ الذهاب إلى الكاسة ⬅",
        };
      }

      if (t === "accounting") {
        const shiftItems = [
          "اضغط على أي يوم لعرض التفاصيل أو اعتماد/تعديل/حذف اليومية، واستعمل زر <strong>«+ يومية»</strong> بالأعلى للإضافة اليدوية.",
        ];
        if (!isOwnerOnly.value) {
          shiftItems.push("استعمل فلتر <strong>«⏳ غير مُسوّاة»</strong> لعرض الأيام التي لم تدخل في تسوية العامل بعد، أو إرجاع يومية للعامل لتعديلها.");
        }

        const fixedItems = [
          "اختر أحد المربّعات الأربعة (<strong>استهلاكية وغلة، كراء واشتراكات، ماء وكهرباء، صيانة ومعدات</strong>) للتسجيل السريع بضغطة واحدة.",
          "<strong>حالة الدفع:</strong> المصروف «مدفوع (نقداً)» يُخصم فوراً من ربح الشهر، أما «كريدي / لاحقاً» فلا يُخصم إلا عند الضغط على <strong>«تم الدفع»</strong>.",
          "يدعم تذكير تجديد <strong>beIN Sports</strong> تلقائياً، ويعرض ملخّص مصاريف الشهر وجملة فواتير المخزن بالكريدي.",
        ];
        if (!isOwnerOnly.value) {
          fixedItems.push("<strong>ملاحظة:</strong> أي مصروف دفعه العامل من كاسته اليومية يُسجّل داخل مصاريف اليومية ليُخصم تلقائياً من ذمّته عند التسوية.");
        }

        return {
          blocks: [
            {
              heading: "📅 1. اليوميات",
              highlight: (tab.value === "accounting" && accountingSubTab.value === "shifts") || tab.value === "shift_detail",
              items: shiftItems,
            },
            {
              heading: "🧾 2. المصاريف والفواتير",
              highlight: tab.value === "accounting" && accountingSubTab.value === "fixed",
              items: fixedItems,
            },
            ...(!isOwnerOnly.value
              ? [
                  {
                    heading: "💰 3. تسويات العمال",
                    highlight: tab.value === "accounting" && accountingSubTab.value === "settlements",
                    items: [
                      "يعرض ذمّة كل عامل والباقي المرحّل مع زر <strong>«تسوية الحساب الآن»</strong> وإرسال كشف التسوية عبر واتساب.",
                    ],
                  },
                ]
              : []),
            {
              heading: "📊 4. الأرشيف والرسوم البيانية",
              highlight: tab.value === "accounting" && accountingSubTab.value === "archive",
              items: [
                "تابع تطوّر المداخيل والمصاريف والربح <strong>يومياً</strong> للشهر الحالي أو <strong>سنوياً</strong> للأشهر المنقضية.",
              ],
            },
          ],
          actionTab: tab.value !== "accounting" ? "accounting" : null,
          actionSub: "shifts",
          actionLabel: "📊 فتح المحاسبة ⬅",
        };
      }

      if (t === "stock") {
        return {
          blocks: [
            {
              heading: "📦 1. الرصيد الحالي",
              highlight: tab.value === "stock" && stockSubTab.value === "items",
              items: [
                "يعرض الكمية الحالية وقيمة البضاعة بالمخزون (وللبنّ يعرض الوزن بالكيلو والغرام وتكلفة الكيلو والقهوة الواحدة).",
                "<strong>التكلفة التلقائية:</strong> تتحدّث تكلفة كل مادة تلقائياً بالمتوسط المرجّح عند كل عملية شراء، وتعود لسعرها السابق عند حذف الفاتورة.",
                "<strong>✏️ تعديل:</strong> لتصحيح الرصيد أو سعر البيع أو التكلفة. <strong>📜 حركة السلعة:</strong> لمتابعة سجل الدخول والخروج.",
              ],
            },
            {
              heading: "🛒 2. شراء بضاعة وكريدي المزوّدين",
              highlight: tab.value === "stock" && stockSubTab.value === "invoices",
              items: [
                "اضغط على المواد المشتراة، حدّد العدد (بالجملة أو المفرد، والبنّ بالكغ فقط) واكتب المبلغ الجملي ثم احفظ.",
                "اسم المزوّد اختياري، وفاتورة <strong>كريدي مزوّد</strong> تزيد المخزون فوراً ولا تُخصم من ربح الشهر إلا عند الضغط على <strong>«💰 خلاص»</strong>.",
              ],
            },
            {
              heading: "📋 3. جرد فعلي (جماعي)",
              highlight: tab.value === "stock" && stockSubTab.value === "inventory",
              items: [
                "أدخل الكمية الفعلية الموجودة في المقهى (مع زر <strong>±</strong> إن كان الرصيد سالباً) واترك ما لم تعدّه فارغاً، ثم اضغط <strong>«اعتماد الجرد الفعلي»</strong>.",
              ],
            },
          ],
          actionTab: tab.value !== "stock" ? "stock" : null,
          actionSub: "invoices",
          actionLabel: "🛒 فتح شراء البضاعة ⬅",
        };
      }

      return {
        blocks: [
          {
            heading: "☕ 1. القهوة والسلع",
            highlight: tab.value === "settings" && settingsSubTab.value === "catalog",
            items: [
              "اضبط دوزة القهوة وثمنها والكوب الورقي، ثم أضف سلع المقهى باختيار نوعها وعبوتها من نافذة واحدة واضحة.",
            ],
          },
          ...(!isOwnerOnly.value
            ? [
                {
                  heading: "👷 2. إدارة العمال",
                  highlight: tab.value === "settings" && settingsSubTab.value === "workers",
                  items: [
                    "تعديل الاسم والأجر، توليد PIN جديد ومشاركته عبر واتساب، أو تصفير المقعد عند قدوم عامل جديد.",
                  ],
                },
              ]
            : []),
          {
            heading: "🛡️ 3. المقهى وسجل الرقابة",
            highlight: tab.value === "settings" && settingsSubTab.value === "cafe",
            items: [
              "مراجعة رمز الدخول وتاريخ الاشتراك و<strong>سجل الحركات والرقابة</strong> وتحديث البيانات.",
            ],
          },
        ],
        actionTab: !(tab.value === "settings" && settingsSubTab.value === "catalog") ? "settings" : null,
        actionSub: "catalog",
        actionLabel: "⚙️ فتح القهوة والسلع ⬅",
      };
    });

    const openHelpModal = () => {
      if (tab.value === "cassa") helpModal.topic = "cassa";
      else if (tab.value === "accounting" || tab.value === "shift_detail") helpModal.topic = "accounting";
      else if (tab.value === "stock" && hasFeature("stock")) helpModal.topic = "stock";
      else if (tab.value === "settings") helpModal.topic = "settings";
      else helpModal.topic = "home";

      helpModal.view = "current";
      helpModal.open = true;
      pushHistoryGuard();
    };

    const selectHelpTopic = (topicId) => {
      helpModal.topic = topicId;
    };

    const goFromHelp = () => {
      const targetTab = currentHelpData.value.actionTab;
      const targetSub = currentHelpData.value.actionSub;
      helpModal.open = false;
      if (targetTab) navigateTab(targetTab, targetSub);
    };

    // ===== معاينة مسوّدة كاسة المالك =====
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
        const hs = d?.handoverState || {};
        const hasExp = Array.isArray(d?.expenses) && d.expenses.length > 0;
        const hasOpen =
          Object.values(hs.opening || {}).some((v) => String(v || "").trim() !== "") ||
          Object.values(hs.closing || {}).some((v) => String(v || "").trim() !== "") ||
          String(hs.coffeeOpening || "").trim() !== "" ||
          String(hs.coffeeClosing || "").trim() !== "" ||
          (Array.isArray(hs.coffeeRefills) && hs.coffeeRefills.length > 0);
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

    const activeStockItems = computed(() =>
      stockItems.value.filter((st) => st.active)
    );

    const stockSummary = computed(() => {
      const actives = activeStockItems.value;
      const outCount = actives.filter((st) => Number(st.current_qty || 0) <= 0).length;
      const lowCount = actives.filter(
        (st) => Number(st.current_qty || 0) > 0 && st.low_threshold > 0 && st.current_qty <= st.low_threshold
      ).length;
      const totalValueMi = actives.reduce(
        (sum, st) => sum + Math.max(0, Number(st.current_qty || 0)) * Number(st.unit_cost_mi || 0),
        0
      );
      return { count: actives.length, lowCount, outCount, totalValueMi };
    });

    const filteredStockItems = computed(() => {
      if (stockFilter.value === "out") {
        return stockItems.value.filter((st) => st.active && Number(st.current_qty || 0) <= 0);
      }
      if (stockFilter.value === "low") {
        return stockItems.value.filter(
          (st) => st.active && Number(st.current_qty || 0) > 0 && st.low_threshold > 0 && st.current_qty <= st.low_threshold
        );
      }
      return stockItems.value;
    });

    const isWeightStockItem = (st) => {
      if (!st) return false;
      const packLbl = String(st.pack_label || "").trim().toLowerCase();
      return (isCoffeeBeanStockItem(st) || ["كغ", "كلغ", "kg"].includes(packLbl)) && Number(st.pack_size || 0) > 1;
    };

    const stockWeightInfo = (st) => {
      const qty = Number(st?.current_qty || 0);
      const packSize = Math.max(1, Number(st?.pack_size || 1));
      const kgNum = qty / packSize;
      return {
        kgText: kgNum.toFixed(2),
        grams: Math.round(kgNum * 1000),
        packLabel: st?.pack_label || "كغ",
      };
    };

    const stockSubQtyLabel = (st) => {
      if (!st) return "";
      const qty = Number(st.current_qty || 0);
      const packSize = Number(st.pack_size || 1);
      const unit = String(st.unit || "").trim();
      const packLbl = String(st.pack_label || "").trim();

      if ((isCoffeeBeanStockItem(st) || unit === "قهوة") && packSize > 1) {
        const kg = (qty / packSize).toFixed(2).replace(/\.00$/, "");
        return `≈ ${kg} كغ (1 كغ = ${packSize} ${unit})`;
      }
      if ((unit === "غرام" || unit === "غ") && Math.abs(qty) >= 100) {
        const kg = (qty / 1000).toFixed(2).replace(/\.00$/, "");
        return `≈ ${kg} كغ`;
      }
      if (packSize > 1 && packLbl && packLbl !== unit) {
        const absQty = Math.abs(qty);
        if (absQty >= packSize) {
          const packs = Math.floor(absQty / packSize);
          const rem = absQty % packSize;
          const sign = qty < 0 ? "-" : "";
          return rem > 0
            ? `${sign}${packs} ${packLbl} و ${rem} ${unit}`
            : `${sign}${packs} ${packLbl}`;
        }
      }
      return "";
    };

    const activeBottomNav = computed(() => {
      if (tab.value === "home" || (tab.value === "cassa" && ownerWorksInShift.value)) return "home";
      if (tab.value === "accounting" || tab.value === "shift_detail") return "accounting";
      if (tab.value === "stock") return "stock";
      return "settings";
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
      if (tab.value === "home") {
        return {
          title: cafeDisplayTitle.value,
          sub: `${serverToday.value || "توقيت تونس"}${isSuperAdmin.value ? " • وضع المشرف" : ""}`,
        };
      }
      if (tab.value === "cassa") {
        return {
          title: ownerWorksInShift.value ? "الكاسة" : "كاسة الطوارئ",
          sub: `${cafeDisplayTitle.value} • ${ownerWorksInShift.value ? "وردية المالك" : "تغطية غياب عامل"}`,
        };
      }
      if (tab.value === "shift_detail") {
        return {
          title: "تفاصيل اليومية",
          sub: ds ? `${ds.work_date}${!isOwnerOnly.value ? ` • ${ds.worker_name_snapshot}` : ""}` : cafeDisplayTitle.value,
        };
      }
      if (tab.value === "accounting") {
        const subMap = {
          shifts: { title: "المحاسبة — اليوميات", sub: `يوميات شهر ${currentMonthLabel.value}` },
          fixed: { title: "المحاسبة — المصاريف", sub: `استهلاكية، فواتير، ومصاريف ${currentMonthLabel.value}` },
          settlements: { title: "المحاسبة — التسويات", sub: "ذمّة وتسوية حسابات العمال" },
          archive: { title: "المحاسبة — الأرشيف", sub: "الرسوم البيانية والأشهر المنقضية" },
        };
        return subMap[accountingSubTab.value] || subMap.shifts;
      }
      if (tab.value === "stock") {
        if (stockSubTab.value === "invoices") {
          return { title: "المخزن — شراء بضاعة", sub: `مشتريات وفواتير ${currentMonthLabel.value}` };
        }
        if (stockSubTab.value === "inventory") {
          return { title: "المخزن — جرد فعلي", sub: "أدخل الموجود فعلياً في المقهى" };
        }
        return { title: "المخزن — الرصيد الحالي", sub: "الكميات وتعديل الأسعار وحركة السلع" };
      }
      const setMap = {
        catalog: { title: "الإعدادات — القهوة والسلع", sub: "ضبط الدوزة والأسعار ومواد المخزن" },
        workers: { title: "الإعدادات — العمال", sub: "الأسماء، الأجور، PIN، وتصفير المقعد" },
        cafe: { title: "الإعدادات — المقهى", sub: cafeDisplayTitle.value },
      };
      return setMap[settingsSubTab.value] || setMap.catalog;
    });

    const shiftNetMi = (s) =>
      Number(s.sales_total_mi || 0) - Number(s.expenses_total_mi || 0) - Number(s.wage_mi || 0);

    const shiftTypeLabel = (t) => {
      if (cafe.value?.work_pattern === "worker_owner") {
        return ({ morning: "نصف يوم", evening: "نصف يوم", half: "نصف يوم", full: "يوم كامل" }[t] || t);
      }
      return ({ morning: "صباحي", evening: "مسائي", full: "يوم كامل" }[t] || t);
    };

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

    const filteredGroupedMonthShifts = computed(() => {
      if (isOwnerOnly.value || shiftListFilter.value !== "unsettled") {
        return groupedMonthShifts.value;
      }
      return groupedMonthShifts.value.filter((day) => !day.allSettled);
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
      reversed: { label: "محذوفة", cls: "badge-danger" },
    }[st] || { label: st, cls: "badge-info" });

    // ==================== دوال كريدي المزوّدين ====================
    const invoiceRemainingMi = (inv) => {
      if (!inv || inv.payment_source !== "supplier_credit") return 0;
      return Math.max(0, Number(inv.total_amount_mi || 0) - Number(inv.paid_amount_mi || 0));
    };

    const isUnpaidCreditInvoice = (inv) =>
      Boolean(
        inv &&
        inv.status === "approved" &&
        inv.payment_source === "supplier_credit" &&
        invoiceRemainingMi(inv) > 0
      );

    const invoiceCreditBadge = (inv) => {
      if (!inv || inv.payment_source !== "supplier_credit") return { label: "معتمدة", cls: "badge-ok" };
      const paid = Number(inv.paid_amount_mi || 0);
      const rem = invoiceRemainingMi(inv);
      if (rem <= 0) return { label: "كريدي خالص", cls: "badge-ok" };
      if (paid > 0) return { label: "خالص جزئياً", cls: "badge-warn" };
      return { label: "كريدي غير خالص", cls: "badge-danger" };
    };

    const unpaidCreditInvoices = computed(() =>
      creditInvoices.value.filter((inv) => isUnpaidCreditInvoice(inv))
    );

    const totalUnpaidCreditMi = computed(() =>
      unpaidCreditInvoices.value.reduce((sum, inv) => sum + invoiceRemainingMi(inv), 0)
    );

    const olderUnpaidCreditInvoices = computed(() =>
      unpaidCreditInvoices.value.filter((inv) => inv.month_key !== currentServerMonth.value)
    );

    const visibleMonthInvoices = computed(() =>
      monthInvoices.value.filter((inv) => inv.status !== "reversed")
    );

    const moveTypeLabel = (t, refType) => {
      if (t === "reversal") {
        if (refType === "daily_shift" || refType === "shift") return "حذف يومية";
        if (refType === "stock_invoice" || refType === "invoice") return "حذف فاتورة";
        return "إلغاء حركة";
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
        invoice_reverse: "حذف فاتورة",
        reverse: "حذف فاتورة",
        inventory_count: "جرد فعلي",
        waste: "تالف / ضياع",
        manual: "تعديل الكمية",
        initial: "رصيد افتتاحي",
      };
      if (labels[t]) return labels[t];
      if (refType === "daily_shift" || refType === "shift") return "حركة يومية";
      if (refType === "stock_invoice" || refType === "invoice") return "فاتورة مخزن";
      return t || "حركة مخزن";
    };

    const stockItemById = (id) => stockItems.value.find((s) => s.id === id) || null;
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
      const byId = new Map();
      for (const fe of [...fixedExpenses.value, ...dueFixedReminders.value]) {
        if (!fe || fe.paid_at || !fe.reminder_enabled || !fe.due_date) continue;
        const dueMs = Date.parse(`${fe.due_date}T00:00:00Z`);
        if (!Number.isFinite(dueMs)) continue;
        const diffDays = Math.ceil((dueMs - todayMs) / 86400000);
        if (diffDays <= 3) byId.set(fe.id, fe);
      }
      return Array.from(byId.values()).sort((a, b) =>
        String(a.due_date || "").localeCompare(String(b.due_date || ""))
      );
    });

    const monthStats = computed(() => {
      const approvedShifts = monthShifts.value.filter((s) => s.status === "approved");
      const salesMi = approvedShifts.reduce((a, s) => a + Number(s.sales_total_mi || 0), 0);
      const expensesMi = approvedShifts.reduce((a, s) => a + Number(s.expenses_total_mi || 0), 0);
      const wagesMi = approvedShifts.reduce((a, s) => a + Number(s.wage_mi || 0), 0);

      const approvedCashInvsMi = hasFeature("stock")
        ? monthInvoices.value
            .filter((i) => i.status === "approved" && i.payment_source !== "supplier_credit")
            .reduce((a, i) => a + Number(i.total_amount_mi || 0), 0)
        : 0;

      const creditPaymentsInMonthMi = hasFeature("stock")
        ? monthCreditPayments.value.reduce((a, pm) => a + Number(pm.amount_mi || 0), 0)
        : 0;

      const invoicesPaidMi = approvedCashInvsMi + creditPaymentsInMonthMi;

      const fixedPaidMi = fixedExpenses.value
        .filter((fe) => Boolean(fe.paid_at))
        .reduce((a, fe) => a + Number(fe.amount_mi || 0), 0);
      const fixedUnpaidMi = fixedExpenses.value
        .filter((fe) => !fe.paid_at)
        .reduce((a, fe) => a + Number(fe.amount_mi || 0), 0);

      const totalExpensesMi = expensesMi + wagesMi + invoicesPaidMi + fixedPaidMi;

      return {
        salesMi,
        expensesMi,
        wagesMi,
        invoicesPaidMi,
        creditPaymentsInMonthMi,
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

    const workersDueList = computed(() => {
      if (isOwnerOnly.value || !activeWorkers.value.length) return [];
      return activeWorkers.value.map((w) => {
        const sum = workerSummary(w);
        return {
          id: w.id,
          name: w.display_name,
          grossDueMi: sum.grossDueMi,
          shiftsCount: sum.shiftsCount,
        };
      });
    });

    // ==================== الأرشيف: يومي + سنوي ====================
    const archiveView = ref("daily");
    const dailyChartMetric = ref("net");
    const dailySelectedDate = ref("");

    const dailyMonthDays = computed(() => {
      const [y, m] = String(currentServerMonth.value || "").split("-").map(Number);
      const daysInMonth = (y && m) ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
      const byDate = new Map();

      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${y || 2026}-${String(m || 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        byDate.set(iso, {
          dayNum: d,
          work_date: iso,
          salesMi: 0,
          expensesMi: 0,
          wagesMi: 0,
          netMi: 0,
          shifts: [],
          hasData: false,
        });
      }

      for (const s of monthShifts.value) {
        const bucket = byDate.get(s.work_date);
        if (!bucket) continue;
        bucket.shifts.push(s);
        if (s.status === "approved") {
          bucket.salesMi += Number(s.sales_total_mi || 0);
          bucket.expensesMi += Number(s.expenses_total_mi || 0);
          bucket.wagesMi += Number(s.wage_mi || 0);
          bucket.netMi += shiftNetMi(s);
          bucket.hasData = true;
        }
      }

      const list = Array.from(byDate.values());
      for (const b of list) {
        b.shifts.sort((a, bShift) => (SHIFT_ORDER[a.shift_type] || 9) - (SHIFT_ORDER[bShift.shift_type] || 9));
      }
      return list;
    });

    const syncDefaultDailySelection = () => {
      const days = dailyMonthDays.value;
      if (!days.length) {
        dailySelectedDate.value = "";
        return;
      }
      if (days.some((d) => d.work_date === dailySelectedDate.value)) return;
      const active = days.filter((d) => d.hasData || d.shifts.length > 0);
      if (active.length) {
        dailySelectedDate.value = active[active.length - 1].work_date;
      } else if (days.some((d) => d.work_date === serverDateStr.value)) {
        dailySelectedDate.value = serverDateStr.value;
      } else {
        dailySelectedDate.value = days[0].work_date;
      }
    };

    const dailyFocusDay = computed(() =>
      dailyMonthDays.value.find((d) => d.work_date === dailySelectedDate.value) || dailyMonthDays.value[0] || null
    );

    const dailyChart = computed(() => {
      const days = dailyMonthDays.value;
      const count = Math.max(1, days.length);
      const topPad = 12;
      const chartH = 122;
      const slotW = 348 / count;
      const barW = Math.max(5, Math.min(12, Math.floor(slotW - 3.2)));

      const vals = days.map((d) =>
        dailyChartMetric.value === "sales" ? d.salesMi
          : dailyChartMetric.value === "expenses" ? (d.expensesMi + d.wagesMi)
          : d.netMi
      );

      const maxPos = Math.max(0, ...vals);
      const minNeg = Math.min(0, ...vals);
      const allZero = maxPos === 0 && minNeg === 0;
      const span = allZero ? 1 : (maxPos - minNeg);
      const zeroY = allZero ? (topPad + chartH) : (topPad + (maxPos / span) * chartH);

      let activeDaysCount = 0;
      const bars = days.map((d, i) => {
        if (d.hasData) activeDaysCount += 1;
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
        if (dailyChartMetric.value === "expenses") color = "#d97706";
        else if (dailyChartMetric.value === "net" && val < 0) color = "#dc2626";
        else if (!d.hasData) color = "#cbd5e1";

        const showLabel =
          d.dayNum === 1 ||
          d.dayNum === 5 ||
          d.dayNum === 10 ||
          d.dayNum === 15 ||
          d.dayNum === 20 ||
          d.dayNum === 25 ||
          d.dayNum === count;

        return {
          work_date: d.work_date,
          dayNum: d.dayNum,
          hasData: d.hasData,
          showLabel,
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

      return { zeroY, bars, activeDaysCount };
    });

    const archiveYear = ref(Number(initialToday.slice(0, 4)) || new Date().getFullYear());
    const archiveLoadedYear = ref(null);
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

        const [shRes, invRes, scpRes, feRes] = await Promise.all([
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
                .select("month_key, total_amount_mi, payment_source")
                .eq("cafe_id", cid)
                .eq("status", "approved")
                .gte("month_key", startMk)
                .lte("month_key", endMk)
            : Promise.resolve({ data: [], error: null }),
          hasFeature("stock")
            ? supabase
                .from("supplier_credit_payments")
                .select("month_key, amount_mi")
                .eq("cafe_id", cid)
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
          if (inv.payment_source !== "supplier_credit") {
            b.invoicesMi += Number(inv.total_amount_mi || 0);
          }
          b.hasData = true;
        }

        for (const pm of scpRes.data || []) {
          const b = byKey.get(pm.month_key);
          if (!b) continue;
          b.invoicesMi += Number(pm.amount_mi || 0);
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
        archiveLoadedYear.value = year;

        const active = buckets.filter((b) => b.hasData);
        archiveSelectedMonth.value = active.length ? active[active.length - 1].monthKey : buckets[0].monthKey;
      } catch (e) {
        notify(recordOwnerError("owner:loadArchiveYear", e), "err");
      } finally {
        archiveLoading.value = false;
      }
    };

    const openYearlyArchiveView = async () => {
      archiveView.value = "yearly";
      const curY = Number(currentServerMonth.value.slice(0, 4)) || new Date().getFullYear();
      if (!archiveLoadedYear.value) {
        archiveYear.value = curY;
      }
      if (archiveLoadedYear.value !== archiveYear.value || !archiveMonths.value.length) {
        await loadArchiveYear(archiveYear.value);
      }
    };

    const changeArchiveYear = async (delta) => {
      if (archiveLoading.value) return;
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
      if (!cafe.value || !monthObj || archiveDetail.loading) return;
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
        archiveDetail.invoices = miRes.error ? [] : (miRes.data || []).filter((i) => i.status !== "reversed");
        archiveDetail.fixed = feRes.error ? [] : (feRes.data || []);
      } catch (e) {
        notify(recordOwnerError("owner:archiveMonthDetail", e), "err");
      } finally {
        archiveDetail.loading = false;
      }
    };

    // ==================== التنقل بين الأبواب الأربعة ====================
    const currentSubForTab = (t) => {
      if (t === "accounting") return accountingSubTab.value;
      if (t === "stock") return stockSubTab.value;
      if (t === "settings") return settingsSubTab.value;
      return "";
    };

    const navigateTab = (nextTab, nextSub = null) => {
      let targetTab = nextTab || "home";
      if (targetTab === "stock" && !hasFeature("stock")) targetTab = "home";

      let targetSub = nextSub || currentSubForTab(targetTab);
      if (targetTab === "accounting") {
        if (!["shifts", "fixed", "settlements", "archive"].includes(targetSub)) targetSub = "shifts";
        if (targetSub === "settlements" && isOwnerOnly.value) targetSub = "shifts";
      } else if (targetTab === "stock") {
        if (!["items", "invoices", "inventory"].includes(targetSub)) targetSub = "items";
      } else if (targetTab === "settings") {
        if (!["catalog", "workers", "cafe"].includes(targetSub)) targetSub = "catalog";
        if (targetSub === "workers" && isOwnerOnly.value) targetSub = "catalog";
      } else {
        targetSub = "";
      }

      const sameView = tab.value === targetTab && currentSubForTab(targetTab) === targetSub;
      if (sameView) return;

      if (targetTab === "home") {
        navStack.length = 0;
      } else {
        const top = navStack[navStack.length - 1];
        if (top && top.tab === targetTab && top.sub === targetSub) {
          navStack.pop();
        } else {
          navStack.push({ tab: tab.value, sub: currentSubForTab(tab.value) });
          if (navStack.length > 30) navStack.shift();
        }
      }

      tab.value = targetTab;
      if (targetTab === "accounting") {
        accountingSubTab.value = targetSub;
        if (targetSub === "archive") {
          syncDefaultDailySelection();
          if (archiveView.value === "yearly" && !archiveMonths.value.length) {
            openYearlyArchiveView();
          }
        }
      } else if (targetTab === "stock") {
        stockSubTab.value = targetSub;
        if (targetSub === "invoices") {
          if (!invoiceForm.work_date) invoiceForm.work_date = serverDateStr.value;
          if (!invoiceForm.worker_member_id && activeWorkers.value.length) {
            invoiceForm.worker_member_id = activeWorkers.value[0].id;
          }
        } else if (targetSub === "inventory") {
          loadLastInventorySummary();
        }
      } else if (targetTab === "settings") {
        settingsSubTab.value = targetSub;
      }
      pushHistoryGuard();
    };

    // --- مشاركة واتساب (بيانات العامل + كشف التسوية) ---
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
    const shareSettlementCard = (st) => {
      if (!st) return;
      const workerName = st.worker_name || memberNameById(st.worker_member_id);
      openShareCard(`كشف تسوية — ${workerName}`, [
        `كشف تسوية الحساب — ${cafeDisplayTitle.value}`,
        `العامل: ${workerName}`,
        `التاريخ: ${formatDate(st.created_at || serverDateStr.value)}`,
        `عدد اليوميات: ${st.days_count || 0}`,
        `المستحق: ${formatMi(st.gross_due_mi)} مي`,
        `المدفوع: ${formatMi(st.paid_amount_mi)} مي`,
        `الباقي المرحّل: ${formatMi(st.carry_over_mi)} مي`,
        st.note ? `ملاحظة: ${st.note}` : false,
      ]);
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

    // ==================== نافذة تعديل مادة المخزن + سجل حركتها ====================
    const editStockModal = reactive({
      item: null,
      qtyText: "",
      salePriceText: "",
      unitCostText: "",
      packCostText: "",
      linkedProduct: null,
      sellMode: "none", // 'single' | 'multi' | 'none'
      note: "",
    });

    const editStockPackInfo = computed(() => {
      const st = editStockModal.item;
      if (!st) return { hasPack: false, packSize: 1, packLabel: "" };
      const packSize = Math.max(1, Number(st.pack_size || 1));
      const hasPack = packSize > 1;
      const lbl = String(st.pack_label || "").trim();
      const packLabel = lbl && lbl !== st.unit ? lbl : "العبوة";
      return { hasPack, packSize, packLabel };
    });

    const openEditStockModal = (st) => {
      if (!st || !canWrite.value) return;
      const curQty = Math.round(Number(st.current_qty || 0));
      const unitCost = Math.max(0, Math.round(Number(st.unit_cost_mi || 0)));
      const packSize = Math.max(1, Number(st.pack_size || 1));

      const linkedProds = products.value.filter(
        (p) => p.active && p.stock_item_id === st.id && Number(p.stock_deduct_qty || 0) > 0
      );

      editStockModal.item = st;
      editStockModal.qtyText = formatSpacedIntInput(String(curQty), { allowNegative: true });
      editStockModal.unitCostText = formatSpacedIntInput(String(unitCost));
      editStockModal.packCostText = packSize > 1 && unitCost > 0
        ? formatSpacedIntInput(String(unitCost * packSize))
        : "";
      editStockModal.note = "";

      if (linkedProds.length === 1) {
        editStockModal.sellMode = "single";
        editStockModal.linkedProduct = linkedProds[0];
        editStockModal.salePriceText = formatSpacedIntInput(String(linkedProds[0].price_mi || 0));
      } else if (linkedProds.length > 1) {
        editStockModal.sellMode = "multi";
        editStockModal.linkedProduct = null;
        editStockModal.salePriceText = "";
      } else {
        editStockModal.sellMode = "none";
        editStockModal.linkedProduct = null;
        editStockModal.salePriceText = "";
      }
      pushHistoryGuard();
    };

    const onEditStockQtyInput = (rawVal) => {
      editStockModal.qtyText = formatSpacedIntInput(rawVal, { allowNegative: true });
    };

    const toggleEditStockSign = () => {
      const cur = String(editStockModal.qtyText ?? "").trim();
      if (cur.startsWith("-")) {
        editStockModal.qtyText = cur.slice(1);
      } else if (cur === "" || cur === "0") {
        editStockModal.qtyText = "-";
      } else {
        editStockModal.qtyText = `-${cur}`;
      }
    };

    const onEditStockUnitCostInput = (rawVal) => {
      editStockModal.unitCostText = formatSpacedIntInput(rawVal);
      if (editStockPackInfo.value.hasPack) {
        const unitMi = inputToMi(editStockModal.unitCostText);
        const packMi = unitMi * editStockPackInfo.value.packSize;
        editStockModal.packCostText = packMi > 0 ? formatSpacedIntInput(String(packMi)) : "";
      }
    };

    const onEditStockPackCostInput = (rawVal) => {
      editStockModal.packCostText = formatSpacedIntInput(rawVal);
      if (editStockPackInfo.value.hasPack) {
        const packMi = inputToMi(editStockModal.packCostText);
        const unitMi = packMi > 0 ? Math.round(packMi / editStockPackInfo.value.packSize) : 0;
        editStockModal.unitCostText = formatSpacedIntInput(String(unitMi));
      }
    };

    const submitEditStockModal = async () => {
      const st = editStockModal.item;
      if (!st || !canWrite.value || busy.value) return;

      const rawQty = String(editStockModal.qtyText ?? "").trim();
      if (rawQty === "" || rawQty === "-") {
        return notify("أدخل الكمية الحالية بالمخزون.", "err");
      }

      const newQty = inputToMi(rawQty, { allowNegative: true });
      const oldQty = Math.round(Number(st.current_qty || 0));
      const delta = newQty - oldQty;

      const newCostMi = inputToMi(editStockModal.unitCostText);
      const oldCostMi = Math.round(Number(st.unit_cost_mi || 0));

      let newPriceMi = 0;
      let oldPriceMi = 0;
      if (editStockModal.sellMode === "single" && editStockModal.linkedProduct) {
        newPriceMi = inputToMi(editStockModal.salePriceText);
        oldPriceMi = Math.round(Number(editStockModal.linkedProduct.price_mi || 0));
        if (newPriceMi <= 0) {
          return notify("سعر البيع للوحدة يجب أن يكون أكبر من صفر.", "err");
        }
      }

      const qtyChanged = delta !== 0;
      const costChanged = newCostMi !== oldCostMi;
      const priceChanged = editStockModal.sellMode === "single" && newPriceMi !== oldPriceMi;

      if (!qtyChanged && !costChanged && !priceChanged) {
        editStockModal.item = null;
        return;
      }

      busy.value = true;
      try {
        const cid = cafe.value.id;
        const nowIso = new Date().toISOString();

        if (qtyChanged) {
          await callRpc("adjust_stock", {
            p_stock_item_id: st.id,
            p_move_type: "manual",
            p_qty_delta: Math.round(delta),
            p_note: editStockModal.note || "تعديل الكمية من المخزن",
          });
        }

        if (costChanged) {
          const { error: costErr } = await supabase
            .from("stock_items")
            .update({ unit_cost_mi: newCostMi, updated_at: nowIso })
            .eq("id", st.id)
            .eq("cafe_id", cid);
          if (costErr) throw costErr;
        }

        if (priceChanged && editStockModal.linkedProduct) {
          const { error: priceErr } = await supabase
            .from("products")
            .update({ price_mi: newPriceMi, updated_at: nowIso })
            .eq("id", editStockModal.linkedProduct.id)
            .eq("cafe_id", cid);
          if (priceErr) throw priceErr;
        }

        editStockModal.item = null;
        notify("تم حفظ التعديل بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:editStock", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const stockMovesModal = reactive({
      item: null,
      loading: false,
      moves: [],
    });

    const loadStockMovements = async (stockItemId) => {
      if (!cafe.value || !stockItemId) return;
      stockMovesModal.loading = true;
      try {
        const { data, error } = await supabase
          .from("stock_movements")
          .select("id, move_type, qty_delta, qty_after, ref_type, ref_id, note, created_by, created_at")
          .eq("cafe_id", cafe.value.id)
          .eq("stock_item_id", stockItemId)
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) throw error;
        stockMovesModal.moves = data || [];
      } catch (e) {
        notify(recordOwnerError("owner:loadStockMoves", e), "err");
        stockMovesModal.moves = [];
      } finally {
        stockMovesModal.loading = false;
      }
    };

    const openStockMovesModal = async (st) => {
      if (!st) return;
      stockMovesModal.item = st;
      stockMovesModal.moves = [];
      pushHistoryGuard();
      await loadStockMovements(st.id);
    };

    // ==================== الجرد الفعلي الجماعي (تبويب 3 في المخزن) ====================
    const inventoryCounts = reactive({});
    const inventoryNote = ref("");
    const lastInventory = reactive({
      loading: false,
      at: "",
      items: [],
    });

    const loadLastInventorySummary = async () => {
      if (!cafe.value || !hasFeature("stock")) return;
      lastInventory.loading = true;
      try {
        const { data, error } = await supabase
          .from("stock_movements")
          .select("id, stock_item_id, qty_delta, qty_after, note, created_at")
          .eq("cafe_id", cafe.value.id)
          .eq("move_type", "inventory_count")
          .order("created_at", { ascending: false })
          .limit(30);
        if (error) throw error;
        const rows = data || [];
        if (!rows.length) {
          lastInventory.at = "";
          lastInventory.items = [];
          return;
        }
        const latestMs = Date.parse(rows[0].created_at);
        const sessionRows = rows.filter((r) => Math.abs(latestMs - Date.parse(r.created_at)) <= 90000);
        lastInventory.at = rows[0].created_at;
        lastInventory.items = sessionRows.map((r) => {
          const st = stockItemById(r.stock_item_id);
          const delta = Number(r.qty_delta || 0);
          const after = Number(r.qty_after || 0);
          return {
            id: r.id,
            name: st?.name || "مادة",
            unit: st?.unit || "",
            beforeQty: after - delta,
            afterQty: after,
            delta,
          };
        });
      } catch {
        /* ignore */
      } finally {
        lastInventory.loading = false;
      }
    };

    const onInventoryQtyInput = (stockId, rawVal) => {
      inventoryCounts[stockId] = formatSpacedIntInput(rawVal, { allowNegative: true });
    };

    const toggleInventorySign = (stockId) => {
      const cur = String(inventoryCounts[stockId] ?? "").trim();
      if (cur.startsWith("-")) {
        inventoryCounts[stockId] = cur.slice(1);
      } else if (cur === "" || cur === "0") {
        inventoryCounts[stockId] = "-";
      } else {
        inventoryCounts[stockId] = `-${cur}`;
      }
    };

    const inventoryRowStatus = (st) => {
      const raw = String(inventoryCounts[st.id] ?? "").trim();
      if (raw === "" || raw === "-") {
        return { entered: false, changed: false, actualQty: Math.round(Number(st.current_qty || 0)), delta: 0 };
      }
      const actualQty = inputToMi(raw, { allowNegative: true });
      const curQty = Math.round(Number(st.current_qty || 0));
      const delta = actualQty - curQty;
      return { entered: true, changed: delta !== 0, actualQty, delta };
    };

    const inventoryChanges = computed(() => {
      const list = [];
      for (const st of activeStockItems.value) {
        const info = inventoryRowStatus(st);
        if (info.entered && info.changed) {
          list.push({
            stockItem: st,
            oldQty: Math.round(Number(st.current_qty || 0)),
            newQty: info.actualQty,
            delta: info.delta,
          });
        }
      }
      return list;
    });

    const clearInventoryCounts = () => {
      for (const k of Object.keys(inventoryCounts)) {
        delete inventoryCounts[k];
      }
      inventoryNote.value = "";
    };

    const submitBulkInventory = async () => {
      if (!canWrite.value || busy.value) return;
      const changes = inventoryChanges.value;
      if (!changes.length) {
        return notify("أدخل الكمية الفعلية لسلعة واحدة على الأقل (مختلفة عن الرصيد الحالي).", "err");
      }

      const ok = await openConfirmDialog({
        title: "اعتماد الجرد الفعلي",
        message: `تأكيد تعديل رصيد ${changes.length} سلعة حسب الجرد الفعلي وتسجيل الفوارق؟`,
        confirmText: `اعتماد (${changes.length} سلعة)`,
        confirmClass: "btn-primary",
      });
      if (!ok) return;

      busy.value = true;
      let doneCount = 0;
      try {
        const noteText = String(inventoryNote.value || "").trim() || "جرد فعلي للمخزون";
        for (const ch of changes) {
          await callRpc("adjust_stock", {
            p_stock_item_id: ch.stockItem.id,
            p_move_type: "inventory_count",
            p_qty_delta: Math.round(ch.delta),
            p_note: noteText,
          });
          delete inventoryCounts[ch.stockItem.id];
          doneCount++;
        }
        inventoryNote.value = "";
        notify(`تم اعتماد الجرد الفعلي وتحديث ${doneCount} سلعة بنجاح.`);
        await refreshAll(false);
        await loadLastInventorySummary();
      } catch (e) {
        if (doneCount > 0) {
          await refreshAll(false);
          await loadLastInventorySummary();
        }
        notify(recordOwnerError("owner:bulkInventory", e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== صفحة تفاصيل اليومية المستقلة ====================
    const loadShiftDetailLines = async (s) => {
      if (!s || !cafe.value) return;
      detailShift.shift = s;
      detailShift.loading = true;
      detailShift.sales = [];
      detailShift.expenses = [];
      try {
        const cid = cafe.value.id;
        const [sRes, eRes] = await Promise.all([
          supabase.from("shift_sales").select("*").eq("shift_id", s.id).eq("cafe_id", cid),
          supabase.from("shift_expenses").select("*").eq("shift_id", s.id).eq("cafe_id", cid),
        ]);
        if (sRes.error) throw sRes.error;
        if (eRes.error) throw eRes.error;
        detailShift.sales = sRes.data || [];
        detailShift.expenses = eRes.data || [];
      } catch (e) {
        notify(recordOwnerError("owner:shiftDetailLines", e), "err");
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
          if (tab.value === "shift_detail") {
            tab.value = "accounting";
            accountingSubTab.value = "shifts";
          }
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

    // ==================== سجل الحركات والرقابة (Audit Log) ====================
    const auditModal = reactive({ open: false, loading: false, logs: [] });

    const AUDIT_ACTION_LABELS = {
      insert: "إضافة",
      create: "إنشاء",
      update: "تعديل",
      delete: "حذف",
      submit_shift: "تسجيل يومية",
      approve_shift: "اعتماد يومية",
      reopen_shift: "إرجاع يومية للتعديل",
      delete_shift: "حذف يومية",
      settle_worker: "تسوية حساب عامل",
      submit_stock_invoice: "تسجيل فاتورة شراء",
      approve_stock_invoice: "اعتماد فاتورة شراء",
      reject_stock_invoice: "رفض فاتورة شراء",
      reverse_stock_invoice: "حذف فاتورة شراء",
      pay_supplier_credit: "خلاص كريدي مزوّد",
      pay_supplier_credit_invoice: "خلاص كريدي مزوّد",
      adjust_stock: "تعديل مخزون",
      update_worker_wage_name: "تعديل بيانات عامل",
      reset_worker_slot: "تصفير مقعد عامل",
      set_worker_pin: "تغيير رمز PIN عامل",
    };

    const AUDIT_ENTITY_LABELS = {
      daily_shift: "يومية",
      daily_shifts: "يومية",
      stock_invoice: "فاتورة شراء",
      stock_invoices: "فاتورة شراء",
      stock_item: "مادة مخزن",
      stock_items: "مادة مخزن",
      stock_movement: "حركة مخزن",
      stock_movements: "حركة مخزن",
      worker_settlement: "تسوية عامل",
      worker_settlements: "تسوية عامل",
      cafe_member: "حساب عامل",
      cafe_members: "حساب عامل",
      fixed_expense: "مصروف",
      fixed_expenses: "مصروف",
      product: "سلعة",
      products: "سلعة",
      cafe: "إعدادات المقهى",
      cafes: "إعدادات المقهى",
      supplier_credit_payment: "دفعة كريدي مزوّد",
      supplier_credit_payments: "دفعة كريدي مزوّد",
    };

    const formatAuditSummary = (row) => {
      const after = row.after_data && typeof row.after_data === "object" ? row.after_data : {};
      const before = row.before_data && typeof row.before_data === "object" ? row.before_data : {};
      const d = Object.keys(after).length ? after : before;

      if (typeof d.summary === "string" && d.summary.trim()) {
        return d.summary.trim();
      }

      const actKey = String(row.action || "").trim().toLowerCase();
      const entKey = String(row.entity_type || "").trim().toLowerCase();
      const actLbl = AUDIT_ACTION_LABELS[actKey] || row.action || "عملية";
      const entLbl = AUDIT_ENTITY_LABELS[entKey] || "";

      const parts = [actLbl];
      if (entLbl && !actLbl.includes(entLbl)) parts.push(entLbl);

      const details = [];
      if (d.invoice_number) details.push(`#${d.invoice_number}`);
      if (d.supplier_name) details.push(d.supplier_name);
      if (d.work_date) details.push(d.work_date);
      if (d.display_name || d.worker_name_snapshot || d.name || d.title) {
        details.push(d.display_name || d.worker_name_snapshot || d.name || d.title);
      }
      const amt = d.amount_mi ?? d.paid_amount_mi ?? d.total_amount_mi ?? d.sales_total_mi;
      if (amt !== undefined && amt !== null && Number(amt) !== 0) {
        details.push(`${formatMi(amt)} مي`);
      }
      if (d.qty_delta !== undefined && d.qty_delta !== null && Number(d.qty_delta) !== 0) {
        const qd = Number(d.qty_delta);
        details.push(`الفرق ${qd > 0 ? `+${qd}` : qd}`);
      }
      if (d.reason) details.push(`(${d.reason})`);

      return details.length ? `${parts.join(" ")} — ${details.join(" • ")}` : parts.join(" ");
    };

    const loadAuditLogs = async () => {
      if (!cafe.value || auditModal.loading) return;
      auditModal.loading = true;
      try {
        const { data, error } = await supabase
          .from("audit_logs")
          .select("id, actor_id, action, entity_type, entity_id, before_data, after_data, created_at")
          .eq("cafe_id", cafe.value.id)
          .order("created_at", { ascending: false })
          .limit(80);
        if (error) throw error;
        auditModal.logs = (data || []).map((row) => ({
          id: row.id,
          created_at: row.created_at,
          actor_name:
            actorNameByUserId(row.actor_id) ||
            row.after_data?.actor_name ||
            row.before_data?.actor_name ||
            "النظام",
          summary: formatAuditSummary(row),
        }));
      } catch (e) {
        notify(recordOwnerError("owner:auditLogs", e), "err");
      } finally {
        auditModal.loading = false;
      }
    };

    const openAuditLogModal = async () => {
      auditModal.open = true;
      pushHistoryGuard();
      await loadAuditLogs();
    };

    // ==================== 1. منطق اليوميات ====================
    const shiftModal = reactive({
      open: false,
      client_tx_id: "",
      reopenShiftId: null,
      original_shift_type: null,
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
      if (!canWrite.value || busy.value) return;
      shiftModal.client_tx_id = generateTxId("sh");
      shiftModal.qtyByProduct = {};
      shiftModal.expenses = [];
      shiftModal.extraProductIds = [];
      shiftModal.auto_approve = true;

      if (editShift) {
        shiftModal.reopenShiftId = editShift.id;
        shiftModal.original_shift_type = editShift.shift_type;
        shiftModal.work_date = editShift.work_date;
        if (isOwnerOnly.value) {
          shiftModal.shift_type = "full";
        } else if (cafe.value?.work_pattern === "worker_owner" && (editShift.shift_type === "morning" || editShift.shift_type === "evening")) {
          shiftModal.shift_type = "half";
        } else {
          shiftModal.shift_type = editShift.shift_type;
        }
        shiftModal.worker_member_id = (isOwnerOnly.value || editShift.is_owner_shift) ? "" : (editShift.worker_member_id || "");
        shiftModal.note = editShift.note || "";
        busy.value = true;
        try {
          const cid = cafe.value.id;
          const [sRes, eRes] = await Promise.all([
            supabase.from("shift_sales").select("*").eq("shift_id", editShift.id).eq("cafe_id", cid),
            supabase.from("shift_expenses").select("*").eq("shift_id", editShift.id).eq("cafe_id", cid),
          ]);
          if (sRes.error) throw sRes.error;
          if (eRes.error) throw eRes.error;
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
          notify(recordOwnerError("owner:openShiftModal", e), "err");
        } finally {
          busy.value = false;
        }
      } else {
        shiftModal.reopenShiftId = null;
        shiftModal.original_shift_type = null;
        shiftModal.work_date = serverDateStr.value;
        if (isOwnerOnly.value) {
          shiftModal.shift_type = "full";
        } else if (cafe.value?.work_pattern === "worker_owner") {
          shiftModal.shift_type = "half";
        } else if (cafe.value?.work_pattern === "two_workers") {
          shiftModal.shift_type = "evening";
        } else {
          shiftModal.shift_type = "full";
        }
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

    const resolveModalShiftType = () => {
      if (isOwnerOnly.value) return "full";
      if (cafe.value?.work_pattern === "worker_owner") {
        if (shiftModal.shift_type === "full") return "full";
        if (shiftModal.reopenShiftId && (shiftModal.original_shift_type === "morning" || shiftModal.original_shift_type === "evening")) {
          return shiftModal.original_shift_type;
        }
        const taken = monthShifts.value
          .filter((s) => s.work_date === shiftModal.work_date)
          .map((s) => s.shift_type);
        return !taken.includes("morning") ? "morning" : "evening";
      }
      if (cafe.value?.work_pattern === "two_workers") {
        return shiftModal.shift_type;
      }
      return "full";
    };

    const submitShiftForm = async () => {
      if (!canWrite.value || busy.value) return;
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
        await callRpc("submit_shift", {
          p_client_tx_id: shiftModal.client_tx_id,
          p_work_date: shiftModal.work_date,
          p_shift_type: resolveModalShiftType(),
          p_sales: sales,
          p_expenses: expenses,
          p_note: shiftModal.note,
          p_session_version: null,
          p_reopen_shift_id: shiftModal.reopenShiftId,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: isOwnerOnly.value ? null : (shiftModal.worker_member_id || null),
          p_auto_approve: isOwnerOnly.value ? true : shiftModal.auto_approve,
        });
        shiftModal.open = false;
        notify(shiftModal.reopenShiftId ? "تم حفظ تعديل اليومية بنجاح." : "تم حفظ اليومية.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:submitShift", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const approveShiftModal = reactive({ shift: null, wage_mi_text: "0" });
    const openApproveShiftModal = (s) => {
      if (!canWrite.value || !s) return;
      approveShiftModal.shift = s;
      approveShiftModal.wage_mi_text = formatMi(s.wage_mi);
      pushHistoryGuard();
    };
    const confirmApproveShift = async () => {
      if (!approveShiftModal.shift || !canWrite.value || busy.value) return;
      busy.value = true;
      try {
        const wageMi = approveShiftModal.shift.is_owner_shift ? 0 : inputToMi(approveShiftModal.wage_mi_text);
        await callRpc("approve_shift", {
          p_shift_id: approveShiftModal.shift.id,
          p_wage_mi: wageMi,
        });
        approveShiftModal.shift = null;
        notify("تم اعتماد اليومية بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:approveShift", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const reopenShiftAction = async (s) => {
      if (!canWrite.value || busy.value || !s) return;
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
        await callRpc("reopen_shift", { p_shift_id: s.id, p_reason: reason });
        notify("تم إرجاع اليومية للعامل للتعديل.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:reopenShift", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const deleteShiftAction = async (s) => {
      if (!canWrite.value || busy.value || !s) return;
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
        await callRpc("delete_shift", { p_shift_id: s.id, p_reason: reason });
        notify("تم حذف اليومية بنجاح.");
        if (tab.value === "shift_detail" && detailShift.shift?.id === s.id) {
          detailShift.shift = null;
          detailShift.dayShifts = [];
          goBackInApp();
        }
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:deleteShift", e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 2. التسويات وإدارة العمال ====================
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
      if (!canWrite.value || busy.value || !w) return;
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
        notify(recordOwnerError("owner:openSettle", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const submitSettleWorker = async () => {
      const w = settleModal.worker;
      if (!w || !canWrite.value || busy.value) return;
      const snapDaysCount = settleModal.selectedShiftIds.length;
      const snapGross = settleComputed.value.grossDueMi;
      const snapPaid = settleComputed.value.signedPaidMi;
      const snapCarry = settleComputed.value.nextCarryMi;
      const snapNote = settleModal.note;

      busy.value = true;
      try {
        await callRpc("settle_worker", {
          p_worker_member_id: w.id,
          p_month_key: currentServerMonth.value,
          p_shift_ids: settleModal.selectedShiftIds,
          p_invoice_ids: settleModal.selectedInvoiceIds,
          p_paid_amount_mi: snapPaid,
          p_note: snapNote,
          p_client_tx_id: settleModal.client_tx_id,
        });
        settleModal.worker = null;
        notify("تمّت التسوية بنجاح.");
        shareSettlementCard({
          worker_name: w.display_name,
          created_at: new Date().toISOString(),
          days_count: snapDaysCount,
          gross_due_mi: snapGross,
          paid_amount_mi: snapPaid,
          carry_over_mi: snapCarry,
          note: snapNote,
        });
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:settleWorker", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const workerEditModal = reactive({ worker: null, display_name: "", wage_mi_text: "0" });
    const openEditWorkerModal = (w) => {
      if (!canWrite.value || !w) return;
      workerEditModal.worker = w;
      workerEditModal.display_name = w.display_name || "";
      workerEditModal.wage_mi_text = formatMi(w.default_wage_mi);
      pushHistoryGuard();
    };
    const submitEditWorker = async () => {
      if (!workerEditModal.worker || !canWrite.value || busy.value) return;
      busy.value = true;
      try {
        await callRpc("update_worker_wage_name", {
          p_member_id: workerEditModal.worker.id,
          p_display_name: workerEditModal.display_name,
          p_default_wage_mi: inputToMi(workerEditModal.wage_mi_text),
        });
        workerEditModal.worker = null;
        notify("تم تحديث بيانات العامل.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:editWorker", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const pinModal = reactive({ worker: null, pin: "" });
    const openPinModal = (w) => {
      if (!canWrite.value || !w) return;
      pinModal.worker = w;
      pinModal.pin = generateRandomPin();
      pushHistoryGuard();
    };
    const submitWorkerPin = async () => {
      if (!pinModal.worker || !canWrite.value || busy.value) return;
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
        openShareCard(`بيانات دخول العامل (${w.display_name})`, [
          `مرحباً بك في فضاء العامل — ${cafeDisplayTitle.value}`,
          `رابط الدخول المباشر: ${workerPortalUrl()}`,
          `رمز المقهى: ${cafe.value.code}`,
          `المقعد: ${w.slot}`,
          `رمز PIN الجديد: ${pin}`,
        ]);
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:setWorkerPin", e), "err");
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
      if (!canWrite.value || !w) return;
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
      if (!resetModal.worker || !canWrite.value || busy.value) return;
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
          openShareCard(`رسالة ترحيب العامل الجديد (${w.slot})`, [
            `مرحباً بك في فضاء العامل — ${cafeDisplayTitle.value}`,
            `رابط الدخول المباشر: ${workerPortalUrl()}`,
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
        notify(recordOwnerError("owner:resetWorker", e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 3. شراء بضاعة (مدمج في الصفحة) وخلاص الكريدي ====================
    const invoiceForm = reactive({
      client_tx_id: generateTxId("inv"),
      work_date: initialToday,
      supplier_name: "",
      payment_source: "owner_cash",
      worker_member_id: "",
      note: "",
      auto_approve: true,
      items: [],
    });

    const recentSuppliers = computed(() => {
      const seen = [];
      for (const inv of [...monthInvoices.value, ...unsettledInvoices.value, ...creditInvoices.value]) {
        const name = String(inv.supplier_name || "").trim();
        if (name && name !== "مزوّد عام" && !seen.includes(name)) seen.push(name);
        if (seen.length >= 6) break;
      }
      return seen;
    });

    const resetInvoiceTxId = () => { invoiceForm.client_tx_id = generateTxId("inv"); };

    const resetInvoiceForm = () => {
      invoiceForm.client_tx_id = generateTxId("inv");
      invoiceForm.work_date = serverDateStr.value;
      invoiceForm.supplier_name = "";
      invoiceForm.payment_source = "owner_cash";
      invoiceForm.worker_member_id = activeWorkers.value[0]?.id || "";
      invoiceForm.note = "";
      invoiceForm.auto_approve = true;
      invoiceForm.items = [];
    };

    const isCoffeePackOnly = (st) => {
      if (!st) return false;
      const unit = String(st.unit || "").trim();
      return (isCoffeeBeanStockItem(st) || unit === "قهوة") && Number(st.pack_size || 1) > 1;
    };

    const invoiceLineInfo = (ln) => {
      const st = stockItemById(ln.stock_item_id);
      const packSize = Math.max(1, Number(st?.pack_size || 1));
      const qty = Math.max(0, Math.round(Number(ln.pack_qty || 0)));
      const unitLabel = String(st?.unit || "وحدة").trim();
      const rawPack = String(st?.pack_label || "").trim();
      const packLabel = rawPack && rawPack !== unitLabel ? rawPack : "عبوة";
      const coffeeOnly = isCoffeePackOnly(st);
      const hasPackChoice = !coffeeOnly && packSize > 1;
      const isSingle = hasPackChoice && Boolean(ln.by_unit);
      const totalUnits = isSingle ? qty : qty * packSize;
      return {
        name: st?.name || "مادة",
        unitLabel,
        packLabel,
        packSize,
        qty,
        coffeeOnly,
        hasPackChoice,
        isSingle,
        totalUnits,
      };
    };

    const invoiceFormTotalMi = computed(() =>
      invoiceForm.items.reduce((a, ln) => a + inputToMi(ln.line_cost_mi_text), 0)
    );

    const removeInvoiceLine = (idx) => {
      invoiceForm.items.splice(idx, 1);
      resetInvoiceTxId();
    };

    const onInvoiceQtyChange = () => { resetInvoiceTxId(); };
    const bumpInvoiceQty = (ln, delta) => {
      ln.pack_qty = Math.max(1, Math.round(Number(ln.pack_qty || 1)) + delta);
      resetInvoiceTxId();
    };

    const quickPickInvoiceItem = (st) => {
      const existing = invoiceForm.items.find((ln) => ln.stock_item_id === st.id);
      if (existing) {
        bumpInvoiceQty(existing, 1);
        return;
      }
      invoiceForm.items.push({ stock_item_id: st.id, pack_qty: 1, by_unit: false, line_cost_mi_text: "" });
      resetInvoiceTxId();
    };

    const invoiceDraftLineByStockId = (stockId) =>
      invoiceForm.items.find((ln) => ln.stock_item_id === stockId) || null;

    const submitInvoiceForm = async () => {
      if (!canWrite.value || busy.value) return;
      const items = invoiceForm.items
        .filter((ln) => ln.stock_item_id && Number(ln.pack_qty) > 0)
        .map((ln) => {
          const st = stockItemById(ln.stock_item_id);
          return {
            stock_item_id: ln.stock_item_id,
            pack_qty: Math.round(Number(ln.pack_qty)),
            by_unit: isCoffeePackOnly(st) ? false : Boolean(ln.by_unit),
            line_cost_mi: inputToMi(ln.line_cost_mi_text),
          };
        });
      if (!items.length) return notify(translateError("EMPTY_INVOICE"), "err");
      if (items.some((it) => it.line_cost_mi <= 0)) {
        return notify("أدخل مبلغاً أكبر من صفر لكل مادة في الفاتورة.", "err");
      }

      const src = isOwnerOnly.value && invoiceForm.payment_source === "worker_cash"
        ? "owner_cash"
        : invoiceForm.payment_source;

      busy.value = true;
      try {
        await callRpc("submit_stock_invoice", {
          p_client_tx_id: invoiceForm.client_tx_id,
          p_work_date: invoiceForm.work_date || serverDateStr.value,
          p_supplier_name: String(invoiceForm.supplier_name || "").trim() || "مزوّد عام",
          p_payment_source: src,
          p_items: items,
          p_note: invoiceForm.note,
          p_session_version: null,
          p_cafe_id: cafe.value.id,
          p_worker_member_id: (!isOwnerOnly.value && src === "worker_cash") ? (invoiceForm.worker_member_id || null) : null,
          p_auto_approve: isOwnerOnly.value ? true : invoiceForm.auto_approve,
        });
        const wasAuto = isOwnerOnly.value || invoiceForm.auto_approve;
        resetInvoiceForm();
        notify(wasAuto ? "تم حفظ المشتريات وإضافتها للمخزون." : "تم حفظ الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:submitInvoice", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const detailInvoice = reactive({ inv: null, loading: false, items: [], payments: [] });
    const openInvoiceDetail = async (inv, pushGuard = true) => {
      if (!inv || !cafe.value) return;
      detailInvoice.inv = inv;
      detailInvoice.loading = true;
      detailInvoice.items = [];
      detailInvoice.payments = [];
      if (pushGuard) pushHistoryGuard();
      try {
        const cid = cafe.value.id;
        const [itemsRes, paysRes] = await Promise.all([
          supabase.from("stock_invoice_items").select("*").eq("invoice_id", inv.id).eq("cafe_id", cid),
          inv.payment_source === "supplier_credit"
            ? supabase
                .from("supplier_credit_payments")
                .select("*")
                .eq("invoice_id", inv.id)
                .eq("cafe_id", cid)
                .order("created_at", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (itemsRes.error) throw itemsRes.error;
        detailInvoice.items = itemsRes.data || [];
        detailInvoice.payments = paysRes.error ? [] : (paysRes.data || []);
      } catch (e) {
        notify(recordOwnerError("owner:invoiceDetail", e), "err");
      } finally {
        detailInvoice.loading = false;
      }
    };

    const payCreditModal = reactive({
      inv: null,
      amount_mi_text: "",
      month_key: "",
      note: "",
    });

    const openPayCreditModal = (inv) => {
      if (!canWrite.value || !isUnpaidCreditInvoice(inv)) return;
      payCreditModal.inv = inv;
      payCreditModal.amount_mi_text = formatMi(invoiceRemainingMi(inv));
      payCreditModal.month_key = currentServerMonth.value;
      payCreditModal.note = "";
      pushHistoryGuard();
    };

    const submitPayCredit = async () => {
      if (!payCreditModal.inv || !canWrite.value || busy.value) return;
      const amountMi = inputToMi(payCreditModal.amount_mi_text);
      const remaining = invoiceRemainingMi(payCreditModal.inv);
      if (amountMi <= 0) return notify("أدخل مبلغاً أكبر من صفر.", "err");
      if (amountMi > remaining) {
        return notify(`المبلغ يتجاوز الباقي للخلاص (${formatMi(remaining)} مي).`, "err");
      }

      busy.value = true;
      try {
        const paidInvId = payCreditModal.inv.id;
        await callRpc("pay_supplier_credit_invoice", {
          p_invoice_id: paidInvId,
          p_amount_mi: amountMi,
          p_month_key: payCreditModal.month_key || currentServerMonth.value,
          p_paid_date: serverDateStr.value,
          p_note: payCreditModal.note,
        });
        payCreditModal.inv = null;
        notify(amountMi === remaining ? "تم خلاص الفاتورة بالكامل واحتسابها في المصاريف." : "تم تسجيل دفعة الخلاص بنجاح.");
        await refreshAll(false);
        if (detailInvoice.inv && detailInvoice.inv.id === paidInvId) {
          const freshInv =
            monthInvoices.value.find((x) => x.id === paidInvId) ||
            creditInvoices.value.find((x) => x.id === paidInvId) ||
            null;
          if (freshInv) await openInvoiceDetail(freshInv, false);
          else detailInvoice.inv = null;
        }
      } catch (e) {
        notify(recordOwnerError("owner:payCredit", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const approveInvoiceAction = async (inv) => {
      if (!canWrite.value || busy.value || !inv) return;
      const ok = await openConfirmDialog({
        title: "اعتماد الفاتورة",
        message: `اعتماد فاتورة #${inv.invoice_number} وإضافة موادها للمخزون؟`,
        confirmText: "اعتماد",
        confirmClass: "btn-primary",
      });
      if (!ok) return;
      busy.value = true;
      try {
        await callRpc("approve_stock_invoice", { p_invoice_id: inv.id });
        notify("تم اعتماد الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:approveInvoice", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const rejectInvoiceAction = async (inv) => {
      if (!canWrite.value || busy.value || !inv) return;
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
        await callRpc("reject_stock_invoice", { p_invoice_id: inv.id, p_reason: reason });
        notify("تم رفض الفاتورة.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:rejectInvoice", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const deleteInvoiceAction = async (inv) => {
      if (!canWrite.value || busy.value || !inv) return;
      const ok = await openConfirmDialog({
        title: "حذف الفاتورة",
        message: `تأكيد حذف فاتورة #${inv.invoice_number} (${inv.supplier_name}) وإرجاع كمياتها من المخزون نهائياً؟`,
        confirmText: "حذف الفاتورة",
        confirmClass: "btn-danger",
      });
      if (!ok) return;
      busy.value = true;
      try {
        await callRpc("reverse_stock_invoice", {
          p_invoice_id: inv.id,
          p_reason: "حذف من لوحة المالك",
        });
        if (detailInvoice.inv?.id === inv.id) detailInvoice.inv = null;
        notify("تم حذف الفاتورة وإرجاع المخزون بنجاح.");
        await refreshAll(false);
      } catch (e) {
        notify(recordOwnerError("owner:deleteInvoice", e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== 4. المصاريف والفواتير (+ منطق beIN Sports) ====================
    const resolveExpenseCategory = (fe) => {
      const raw = String(fe?.category || "").trim();
      if (["consumables", "rent_subs", "utilities", "maintenance"].includes(raw)) return raw;
      const t = String(fe?.title || "").toLowerCase();
      if (t.includes("كهرباء") || t.includes("steg") || t.includes("sonede") || t.includes("غاز") || t.startsWith("ماء")) {
        return "utilities";
      }
      if (t.includes("صيانة") || t.includes("ماكينة") || t.includes("معدات") || t.includes("كؤوس") || t.includes("رامي") || t.includes("كراسي")) {
        return "maintenance";
      }
      if (
        t.includes("سكر") || t.includes("حليب") || t.includes("ليمون") || t.includes("برتقال") ||
        t.includes("نعناع") || t.includes("agitateur") || t.includes("paille") ||
        t.includes("تنظيف") || t.includes("جافال") || t.includes("شكولين") || t.includes("ثلج")
      ) {
        return "consumables";
      }
      return "rent_subs";
    };

    const expenseCategoryMeta = (fe) => {
      const id = resolveExpenseCategory(fe);
      return EXPENSE_CATEGORIES.find((c) => c.id === id) || EXPENSE_CATEGORIES[1];
    };

    const expenseCategoryStats = computed(() =>
      EXPENSE_CATEGORIES.map((cat) => {
        const rows = fixedExpenses.value.filter((fe) => resolveExpenseCategory(fe) === cat.id);
        const paidMi = rows.filter((r) => Boolean(r.paid_at)).reduce((s, r) => s + Number(r.amount_mi || 0), 0);
        const unpaidMi = rows.filter((r) => !r.paid_at).reduce((s, r) => s + Number(r.amount_mi || 0), 0);
        return { ...cat, count: rows.length, paidMi, unpaidMi, totalMi: paidMi + unpaidMi };
      })
    );

    const filteredFixedExpenses = computed(() => {
      if (fixedCategoryFilter.value === "all") return fixedExpenses.value;
      return fixedExpenses.value.filter((fe) => resolveExpenseCategory(fe) === fixedCategoryFilter.value);
    });

    const fixedModal = reactive({
      open: false,
      category: "consumables",
      title: "",
      amount_mi_text: "",
      due_date: "",
      duration_months: 3,
      reminder_enabled: false,
      is_paid: true,
    });

    const currentFixedCategoryObj = computed(
      () => EXPENSE_CATEGORIES.find((c) => c.id === fixedModal.category) || EXPENSE_CATEGORIES[0]
    );

    const isBeinFixedTitle = computed(() => {
      const t = String(fixedModal.title || "").trim().toLowerCase();
      return t.includes("bein") || t.includes("بين سبور") || t.includes("بينسبور");
    });

    const beinNextDueDate = computed(() =>
      addMonthsIso(fixedModal.due_date || serverDateStr.value, fixedModal.duration_months || 3)
    );

    const selectQuickFixedLabel = (ft) => {
      fixedModal.title = ft;
      if (ft === "beIN Sports") {
        fixedModal.category = "rent_subs";
        fixedModal.duration_months = 3;
        fixedModal.due_date = serverDateStr.value;
        fixedModal.reminder_enabled = true;
        fixedModal.is_paid = true;
      }
    };

    const openFixedModal = (catId = null) => {
      if (!canWrite.value) return;
      const targetId = typeof catId === "string" && EXPENSE_CATEGORIES.some((c) => c.id === catId)
        ? catId
        : (fixedCategoryFilter.value !== "all" ? fixedCategoryFilter.value : "consumables");
      const catObj = EXPENSE_CATEGORIES.find((c) => c.id === targetId) || EXPENSE_CATEGORIES[0];

      fixedModal.open = true;
      fixedModal.category = catObj.id;
      fixedModal.title = "";
      fixedModal.amount_mi_text = "";
      fixedModal.due_date = serverDateStr.value;
      fixedModal.duration_months = 3;
      fixedModal.is_paid = Boolean(catObj.defaultPaid);
      fixedModal.reminder_enabled = !catObj.defaultPaid;
      pushHistoryGuard();
    };

    const saveFixedExpense = async () => {
      if (!canWrite.value || busy.value) return;
      const amountMi = inputToMi(fixedModal.amount_mi_text);
      if (amountMi <= 0) return notify("أدخل مبلغاً أكبر من صفر.", "err");
      busy.value = true;
      try {
        const expDate = fixedModal.due_date || serverDateStr.value;
        const expMonthKey = expDate.slice(0, 7) || currentServerMonth.value;

        if (isBeinFixedTitle.value) {
          const durObj = BEIN_DURATIONS.find((d) => d.months === Number(fixedModal.duration_months)) || BEIN_DURATIONS[1];
          const baseTitle = String(fixedModal.title || "beIN Sports").trim();
          const currentTitle = baseTitle.includes(durObj.label) ? baseTitle : `${baseTitle} (${durObj.label})`;

          const rowsToInsert = [
            {
              cafe_id: cafe.value.id,
              month_key: expMonthKey,
              category: "rent_subs",
              title: currentTitle,
              amount_mi: amountMi,
              due_date: expDate,
              reminder_enabled: fixedModal.is_paid ? false : Boolean(fixedModal.reminder_enabled),
              paid_at: fixedModal.is_paid ? new Date().toISOString() : null,
              created_by: currentUserId.value,
            },
          ];

          if (fixedModal.reminder_enabled) {
            const nextDue = addMonthsIso(expDate, durObj.months);
            rowsToInsert.push({
              cafe_id: cafe.value.id,
              month_key: nextDue.slice(0, 7),
              category: "rent_subs",
              title: `تجديد beIN Sports (${durObj.label})`,
              amount_mi: amountMi,
              due_date: nextDue,
              reminder_enabled: true,
              paid_at: null,
              created_by: currentUserId.value,
            });
          }

          const { error } = await supabase.from("fixed_expenses").insert(rowsToInsert);
          if (error) throw error;
          fixedModal.open = false;
          notify(
            fixedModal.reminder_enabled
              ? `تم حفظ اشتراك beIN Sports وتفعيل التذكير ليوم ${beinNextDueDate.value}.`
              : "تم حفظ اشتراك beIN Sports."
          );
          await refreshMonthData(false);
          return;
        }

        const { error } = await supabase.from("fixed_expenses").insert({
          cafe_id: cafe.value.id,
          month_key: expMonthKey,
          category: fixedModal.category || "consumables",
          title: fixedModal.title,
          amount_mi: amountMi,
          due_date: expDate,
          reminder_enabled: fixedModal.is_paid ? false : Boolean(fixedModal.reminder_enabled),
          paid_at: fixedModal.is_paid ? new Date().toISOString() : null,
          created_by: currentUserId.value,
        });
        if (error) throw error;
        fixedModal.open = false;
        notify("تم حفظ المصروف بنجاح.");
        await refreshMonthData(false);
      } catch (e) {
        notify(recordOwnerError("owner:saveFixedExpense", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const markFixedPaid = async (fe) => {
      if (!canWrite.value || busy.value || !fe) return;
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
        notify(recordOwnerError("owner:markFixedPaid", e), "err");
      } finally {
        busy.value = false;
      }
    };
    const markFixedUnpaid = async (fe) => {
      if (!canWrite.value || busy.value || !fe) return;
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
        notify(recordOwnerError("owner:markFixedUnpaid", e), "err");
      } finally {
        busy.value = false;
      }
    };
    const deleteFixedExpense = async (fe) => {
      if (!canWrite.value || busy.value || !fe) return;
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
        notify(recordOwnerError("owner:deleteFixedExpense", e), "err");
      } finally {
        busy.value = false;
      }
    };

    const sendFeedback = async () => {
      if (feedbackNote.value.length < 3 || !canWrite.value || busy.value) return;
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
        notify(recordOwnerError("owner:sendFeedback", e), "err");
      } finally {
        busy.value = false;
      }
    };

    // ==================== الجلسة والبيانات ====================
    const clearState = () => {
      if (uiDialog.resolve) closeUiDialog(false);
      currentUserId.value = null;
      isSuperAdmin.value = false;
      availableCafes.value = [];
      cafe.value = null;
      tab.value = "home";
      accountingSubTab.value = "shifts";
      stockSubTab.value = "items";
      settingsSubTab.value = "catalog";
      stockFilter.value = "all";
      shiftListFilter.value = "all";
      fixedCategoryFilter.value = "all";
      feedbackNote.value = "";
      members.value = [];
      products.value = [];
      stockItems.value = [];
      monthShifts.value = [];
      unsettledShifts.value = [];
      monthInvoices.value = [];
      unsettledInvoices.value = [];
      creditInvoices.value = [];
      monthCreditPayments.value = [];
      fixedExpenses.value = [];
      dueFixedReminders.value = [];
      recentSettlements.value = [];
      detailShift.shift = null;
      detailShift.dayShifts = [];
      detailShift.sales = [];
      detailShift.expenses = [];
      editStockModal.item = null;
      stockMovesModal.item = null;
      stockMovesModal.moves = [];
      clearInventoryCounts();
      lastInventory.at = "";
      lastInventory.items = [];
      resetInvoiceForm();
      archiveDetail.month = null;
      archiveMonths.value = [];
      archiveLoadedYear.value = null;
      shiftModal.open = false;
      approveShiftModal.shift = null;
      settleModal.worker = null;
      workerEditModal.worker = null;
      pinModal.worker = null;
      resetModal.worker = null;
      fixedModal.open = false;
      payCreditModal.inv = null;
      detailInvoice.inv = null;
      auditModal.open = false;
      auditModal.logs = [];
      helpModal.open = false;
      shareCard.value = null;
      lastRefreshAt = 0;
      navStack.length = 0;
      loginForm.email = loadSavedOwnerEmail();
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

        const ownerRows = (rows || []).filter((r) => r.role === "owner" && r.cafe_id);
        const superAdminRow = (rows || []).some((r) => r.role === "super_admin");

        if (!ownerRows.length) {
          if (superAdminRow) {
            clearState();
            notify("حساب المشرف العام مخصّص لتجهيز المقاهي والصيانة فقط — افتح لوحة المشرف العام.", "err");
            return;
          }
          const triedEmail = session.user.email || "";
          await supabase.auth.signOut();
          clearState();
          logLoginFailure({
            role: "owner",
            identifier: triedEmail || "حساب عامل",
            email: triedEmail,
            reason: "محاولة دخول بحساب عامل في لوحة المالك",
          });
          notify("هذا الحساب خاص بالعامل ولا يملك صلاحية لوحة المالك.", "err");
          return;
        }

        currentUserId.value = session.user.id;
        isSuperAdmin.value = superAdminRow;
        if (session.user.email) saveOwnerEmail(session.user.email);
        loginForm.password = "";

        const t = await getServerTime().catch(() => null);
        if (t?.today) {
          serverDateStr.value = t.today;
          serverToday.value = `${t.today} • ${t.time_hhmm}`;
          currentServerMonth.value = t.today.slice(0, 7);
          archiveYear.value = Number(t.today.slice(0, 4)) || new Date().getFullYear();
          if (t.epoch_ms) serverEpochMs.value = Number(t.epoch_ms);
        }

        const ids = ownerRows.map((r) => r.cafe_id);
        const { data: myCafes, error: cErr } = await supabase
          .from("cafes")
          .select("*")
          .in("id", ids)
          .order("created_at", { ascending: false });
        if (cErr) throw cErr;
        availableCafes.value = myCafes || [];

        const params = new URLSearchParams(window.location.search);
        const urlCafeId = params.get("cafe_id");
        const matched = urlCafeId
          ? availableCafes.value.find((c) => c.id === urlCafeId)
          : (availableCafes.value.length === 1 ? availableCafes.value[0] : null);

        if (matched) {
          await selectCafe(matched.id);
        }
      } catch (e) {
        notify(recordOwnerError("owner:checkSession", e), "err");
      } finally {
        if (!silent) booting.value = false;
      }
    };

    const selectCafe = async (cafeId) => {
      const target = availableCafes.value.find((c) => c.id === cafeId);
      if (!target) return;
      cafe.value = target;
      tab.value = "home";
      accountingSubTab.value = "shifts";
      stockSubTab.value = "items";
      settingsSubTab.value = "catalog";
      stockFilter.value = "all";
      shiftListFilter.value = "all";
      fixedCategoryFilter.value = "all";
      archiveView.value = "daily";
      archiveMonths.value = [];
      archiveLoadedYear.value = null;
      dailySelectedDate.value = "";
      detailShift.shift = null;
      detailShift.dayShifts = [];
      editStockModal.item = null;
      stockMovesModal.item = null;
      stockMovesModal.moves = [];
      clearInventoryCounts();
      lastInventory.at = "";
      lastInventory.items = [];
      resetInvoiceForm();
      detailInvoice.inv = null;
      archiveDetail.month = null;
      navStack.length = 0;
      pushHistoryGuard(true);
      await refreshAll(false);
    };

    const refreshAll = async (showFeedback = false) => {
      if (!cafe.value || refreshing.value) return;
      const shouldNotify = showFeedback === true;
      if (!navigator.onLine) {
        if (shouldNotify) notify("لا يوجد اتصال بالإنترنت حالياً.", "err");
        return;
      }
      refreshing.value = true;
      try {
        const cid = cafe.value.id;
        const [t, cRes, mRes, pRes, stRes, usRes, uiRes, credRes, setRes] = await Promise.all([
          getServerTime().catch(() => null),
          supabase.from("cafes").select("*").eq("id", cid).single(),
          supabase.from("cafe_members").select("*").eq("cafe_id", cid).order("slot", { ascending: true }),
          supabase.from("products").select("*").eq("cafe_id", cid).order("sort_order", { ascending: true }).order("name", { ascending: true }),
          supabase.from("stock_items").select("*").eq("cafe_id", cid).order("sort_order", { ascending: true }).order("name", { ascending: true }),
          supabase.from("daily_shifts").select("*").eq("cafe_id", cid).eq("settled", false).in("status", ["pending", "reopened", "approved"]).order("work_date", { ascending: false }),
          supabase.from("stock_invoices").select("*").eq("cafe_id", cid).eq("settled", false).in("status", ["pending", "approved"]).order("work_date", { ascending: false }),
          supabase.from("stock_invoices").select("*").eq("cafe_id", cid).eq("status", "approved").eq("payment_source", "supplier_credit").order("work_date", { ascending: false }).limit(500),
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
        members.value = mRes.data || [];
        products.value = pRes.data || [];
        stockItems.value = stRes.error ? [] : (stRes.data || []);
        syncCassaDraftPreview();
        unsettledShifts.value = usRes.error ? [] : (usRes.data || []);
        unsettledInvoices.value = uiRes.error ? [] : (uiRes.data || []);
        creditInvoices.value = credRes.error ? [] : (credRes.data || []);
        recentSettlements.value = setRes.error ? [] : (setRes.data || []);

        if (!invoiceForm.items.length) {
          invoiceForm.work_date = serverDateStr.value;
        }
        if (!invoiceForm.worker_member_id && activeWorkers.value.length) {
          invoiceForm.worker_member_id = activeWorkers.value[0].id;
        }

        if (stockMovesModal.item) {
          const updated = stockItems.value.find((x) => x.id === stockMovesModal.item.id);
          stockMovesModal.item = updated || null;
          if (updated) await loadStockMovements(updated.id);
        }

        await refreshMonthData(false);
        await refreshDetailShiftIfOpen();
        if (tab.value === "stock" && stockSubTab.value === "inventory") {
          await loadLastInventorySummary();
        }
        if (tab.value === "accounting" && accountingSubTab.value === "archive" && archiveView.value === "yearly") {
          await loadArchiveYear(archiveYear.value);
        }
        lastRefreshAt = Date.now();
        if (shouldNotify) notify("تم تحديث البيانات بنجاح.");
      } catch (e) {
        notify(recordOwnerError("owner:refreshAll", e), "err");
      } finally {
        refreshing.value = false;
      }
    };

    const refreshMonthData = async (manageBusy = true) => {
      if (!cafe.value) return;
      if (manageBusy) busy.value = true;
      try {
        const cid = cafe.value.id;
        const mk = currentServerMonth.value;
        const alertLimitDate = addDaysIso(serverDateStr.value, 3);
        const [msRes, miRes, scpRes, feRes, dueRes] = await Promise.all([
          supabase.from("daily_shifts").select("*").eq("cafe_id", cid).eq("month_key", mk).order("work_date", { ascending: false }).order("created_at", { ascending: false }),
          hasFeature("stock")
            ? supabase.from("stock_invoices").select("*").eq("cafe_id", cid).eq("month_key", mk).order("work_date", { ascending: false }).order("invoice_number", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          hasFeature("stock")
            ? supabase.from("supplier_credit_payments").select("*").eq("cafe_id", cid).eq("month_key", mk).order("created_at", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          supabase.from("fixed_expenses").select("*").eq("cafe_id", cid).eq("month_key", mk).order("due_date", { ascending: false }),
          supabase
            .from("fixed_expenses")
            .select("*")
            .eq("cafe_id", cid)
            .eq("reminder_enabled", true)
            .is("paid_at", null)
            .lte("due_date", alertLimitDate)
            .order("due_date", { ascending: true }),
        ]);
        if (msRes.error) throw msRes.error;
        monthShifts.value = msRes.data || [];
        monthInvoices.value = miRes.error ? [] : (miRes.data || []);
        monthCreditPayments.value = scpRes.error ? [] : (scpRes.data || []);
        fixedExpenses.value = feRes.error ? [] : (feRes.data || []);
        dueFixedReminders.value = dueRes.error ? [] : (dueRes.data || []);
        syncDefaultDailySelection();
      } catch (e) {
        notify(recordOwnerError("owner:refreshMonthData", e), "err");
      } finally {
        if (manageBusy) busy.value = false;
      }
    };

    const login = async () => {
      if (busy.value) return;
      busy.value = true;
      const email = String(loginForm.email || "").trim().toLowerCase();
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password: loginForm.password,
        });
        if (error) throw error;
        saveOwnerEmail(email);
        await checkSession(true);
      } catch (e) {
        logLoginFailure({
          role: "owner",
          identifier: email || "بريد فارغ",
          email,
          reason: e?.message || "Invalid login credentials",
        });
        notify(translateError(e, { silentLog: true }), "err");
      } finally {
        busy.value = false;
      }
    };

    const logout = async () => {
      if (busy.value) return;
      const ok = await openConfirmDialog({
        title: "تسجيل الخروج",
        message: "هل تريد الخروج من لوحة المالك الآن؟",
        confirmText: "نعم، خروج",
        confirmClass: "btn-danger",
      });
      if (!ok) return;
      busy.value = true;
      try {
        await supabase.auth.signOut();
      } finally {
        clearState();
        busy.value = false;
      }
    };

    // ==================== إغلاق النوافذ والرجوع الداخلي ====================
    const closeTopModal = () => {
      if (uiDialog.open) { closeUiDialog(false); return true; }
      if (helpModal.open) { helpModal.open = false; return true; }
      if (shareCard.value) { shareCard.value = null; return true; }
      if (tab.value === "cassa" && ownerCassaRef.value?.closeTopModal?.()) return true;
      if (tab.value === "settings" && settingsSubTab.value === "catalog" && cafeSetupRef.value?.closeTopModal?.()) return true;
      if (auditModal.open) { auditModal.open = false; return true; }
      if (payCreditModal.inv) { payCreditModal.inv = null; return true; }
      if (detailInvoice.inv) { detailInvoice.inv = null; return true; }
      if (approveShiftModal.shift) { approveShiftModal.shift = null; return true; }
      if (workerEditModal.worker) { workerEditModal.worker = null; return true; }
      if (pinModal.worker) { pinModal.worker = null; return true; }
      if (resetModal.worker) { resetModal.worker = null; return true; }
      if (archiveDetail.month) { archiveDetail.month = null; return true; }
      if (editStockModal.item) { editStockModal.item = null; return true; }
      if (stockMovesModal.item) { stockMovesModal.item = null; return true; }
      if (shiftModal.open) { shiftModal.open = false; return true; }
      if (settleModal.worker) { settleModal.worker = null; return true; }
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
        let targetSub = prev.sub || "";

        if (targetTab === "stock" && !hasFeature("stock")) {
          targetTab = "home";
          targetSub = "";
        }
        if (targetTab === "shift_detail" && !detailShift.shift) {
          targetTab = "accounting";
          targetSub = "shifts";
        }
        if (targetTab === "accounting" && targetSub === "settlements" && isOwnerOnly.value) {
          targetSub = "shifts";
        }
        if (targetTab === "settings" && targetSub === "workers" && isOwnerOnly.value) {
          targetSub = "catalog";
        }

        if (targetTab === tab.value && targetSub === currentSubForTab(targetTab)) {
          continue;
        }
        tab.value = targetTab;
        if (targetTab === "accounting") accountingSubTab.value = targetSub || "shifts";
        if (targetTab === "stock") stockSubTab.value = targetSub || "items";
        if (targetTab === "settings") settingsSubTab.value = targetSub || "catalog";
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

    const maybeAutoRefresh = () => {
      if (!cafe.value || !navigator.onLine || refreshing.value) return;
      const elapsed = Date.now() - lastRefreshAt;
      if (elapsed >= AUTO_REFRESH_INTERVAL_MS || serverDateStr.value !== getTunisTodayIso()) {
        refreshAll(false);
      }
    };

    const onVisChange = () => {
      if (!document.hidden) maybeAutoRefresh();
    };
    const onOnline = () => maybeAutoRefresh();

    onMounted(() => {
      history.replaceState({ ccApp: true, sentinel: true }, "");
      window.addEventListener("popstate", onPopState);
      document.addEventListener("click", ensureBackGuard, { passive: true });
      document.addEventListener("visibilitychange", onVisChange);
      window.addEventListener("online", onOnline);
      checkSession(false);
    });

    onUnmounted(() => {
      clearTimeout(toastTimer);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", ensureBackGuard);
      document.removeEventListener("visibilitychange", onVisChange);
      window.removeEventListener("online", onOnline);
    });

    return {
      QUICK_EXPENSE_LABELS, QUICK_EXPENSE_BUMPS, QUICK_FIXED_LABELS, EXPENSE_CATEGORIES, BEIN_DURATIONS,
      booting, busy, refreshing, currentUserId, isSuperAdmin, availableCafes, cafe,
      formatCafeTitle, cafeDisplayTitle, formatWorkDateAr, formatMonthArabic,
      serverToday, serverDateStr, currentServerMonth, currentMonthLabel,
      tab, accountingSubTab, stockSubTab, settingsSubTab, stockFilter, shiftListFilter, fixedCategoryFilter,
      feedbackNote, shareCard, whatsappShareUrl, ownerCassaRef, cafeSetupRef,
      navigateTab, goBackInApp, pushHistoryGuard,
      helpModal, HELP_TOPICS, QUICKSTART_STEPS, currentHelpData, openHelpModal, selectHelpTopic, goFromHelp,
      uiDialog, uiDialogInputRef, closeUiDialog,
      products, stockItems, activeStockItems, filteredStockItems, stockSummary, stockSubQtyLabel,
      isWeightStockItem, stockWeightInfo, activeWorkers, workersDueList,
      activeBottomNav, headerInfo,
      monthShifts, groupedMonthShifts, filteredGroupedMonthShifts, dayShiftTypesLabel,
      attentionShifts, pendingShifts, monthInvoices, visibleMonthInvoices, pendingInvoices,
      unpaidCreditInvoices, olderUnpaidCreditInvoices, totalUnpaidCreditMi,
      fixedExpenses, filteredFixedExpenses, expenseCategoryStats, expenseCategoryMeta, currentFixedCategoryObj,
      dueFixedAlerts, recentSettlements,
      subDaysLeft, canWrite, isOwnerOnly, ownerWorksInShift, cassaDraft, onCassaDraftChange, onCassaSaved,
      pendingCount, monthStats,
      loginForm, toast, notify,
      archiveView, dailyChartMetric, dailySelectedDate, dailyFocusDay, dailyChart,
      archiveYear, archiveLoading, archiveMetric, archiveSelectedMonth, archiveYearTotals,
      archiveActiveMonths, archiveFocusMonth, archiveChart, archiveDetail,
      openYearlyArchiveView, changeArchiveYear, openArchiveMonthDetail,
      editStockModal, editStockPackInfo, openEditStockModal,
      onEditStockQtyInput, toggleEditStockSign, onEditStockUnitCostInput, onEditStockPackCostInput, submitEditStockModal,
      stockMovesModal, openStockMovesModal,
      inventoryCounts, inventoryNote, lastInventory, loadLastInventorySummary,
      onInventoryQtyInput, toggleInventorySign, inventoryRowStatus, inventoryChanges, clearInventoryCounts, submitBulkInventory,
      shiftModal, shiftModalProducts, shiftFormTotals, detailShift, approveShiftModal,
      settleModal, settleComputed, workerEditModal, pinModal, resetModal,
      invoiceForm, recentSuppliers, invoiceFormTotalMi, detailInvoice, payCreditModal,
      isCoffeePackOnly, invoiceLineInfo, invoiceDraftLineByStockId,
      fixedModal, isBeinFixedTitle, beinNextDueDate, selectQuickFixedLabel,
      auditModal, loadAuditLogs, openAuditLogModal,
      WORK_PATTERNS, FEATURE_LABELS, visibleFeatureEntries,
      hasFeature, formatMi, inputToMi, formatSpacedIntInput, formatDate, formatDateTime,
      shiftNetMi, shiftTypeLabel, shiftStatusBadge,
      paymentSourceLabel, invoiceStatusBadge, invoiceRemainingMi, isUnpaidCreditInvoice, invoiceCreditBadge,
      moveTypeLabel, stockItemById, memberNameById, actorNameByUserId,
      workerSummary, generateRandomPin,
      login, logout, selectCafe, refreshAll, refreshMonthData, shareSettlementCard, copyShareCard,
      changeShiftProductQty, addQuickShiftExpense, bumpExpenseAmount,
      openShiftModal, resetShiftTxId, addShiftExpenseRow, removeShiftExpenseRow, submitShiftForm,
      openDayDetail, openShiftDetail, selectDetailDayShift, openApproveShiftModal, confirmApproveShift, reopenShiftAction, deleteShiftAction,
      openSettleModal, resetSettleTxId, onSettleSelectionChange, submitSettleWorker,
      openEditWorkerModal, submitEditWorker, openPinModal, submitWorkerPin, openResetModal, submitResetWorker,
      resetInvoiceTxId, resetInvoiceForm, removeInvoiceLine, onInvoiceQtyChange, bumpInvoiceQty,
      quickPickInvoiceItem, submitInvoiceForm, openInvoiceDetail, openPayCreditModal, submitPayCredit,
      approveInvoiceAction, rejectInvoiceAction, deleteInvoiceAction,
      openFixedModal, saveFixedExpense, markFixedPaid, markFixedUnpaid, deleteFixedExpense, sendFeedback,
    };
  },
}).mount("#app");
