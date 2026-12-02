// =====================================================================
// CassaCafe v1.3.6 — Unified Cafe Setup Component (Owner + Super Admin)
// 2 Clear Tabs:
//   1) ☕ القهوة (Dosage, Unified/Split Pricing, Paper Cup)
//   2) 📋 سلع المقهى (Unified catalog + 2-question modal + Unit/Pack/Bottle)
// - Hides stock balances when opened by super_admin
// - Disables gobelet stock item when paper cup is turned off
// - Deterministic stock_deduct_qty check (replaces fragile timestamp diff)
// - Protects standalone coffee products & prevents hidden catalog entries
// - Duplicate name validation (add/edit + split coffee types)
// - Protects unsaved coffee edits from background refreshes (coffeeDirty)
// - Double-tap guards (busy) + unified error tracking (_logged guard)
// =====================================================================

import {
  ref,
  reactive,
  computed,
  watch,
  onMounted,
} from "https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.esm-browser.prod.js";
import {
  supabase,
  callRpc,
  formatMi,
  inputToMi,
  formatSpacedIntInput,
  translateError,
  logAppError,
} from "./supabase.js?v=1.3.6";
import {
  normalizeCafeWorkSettings,
  isCoffeeBeanStockItem,
  isGobeletItem,
  isLikelyCoffeeProduct,
} from "./finance.js?v=1.3.6";

const COFFEE_PRESET_TYPES = [
  { name: "إكسبراس", price_mi: 1600 },
  { name: "كابوسان", price_mi: 1800 },
  { name: "ديريكت", price_mi: 2000 },
  { name: "قهوة حليب", price_mi: 1800 },
  { name: "قهوة عربي", price_mi: 1500 },
];

// اقتراحات سريعة موحّدة (سطر أفقي واحد قابل للتمرير)
const QUICK_ITEM_PRESETS = [
  { name: "ماء 0.5 لتر", isSellable: true, inStock: true, countMode: "pack", unit: "قارورة", packLabel: "ستيكة", packSize: 12, price_mi: 800, category: "ماء ومشروبات باردة", lowThreshold: 12 },
  { name: "ماء 1 لتر", isSellable: true, inStock: true, countMode: "pack", unit: "قارورة", packLabel: "ستيكة", packSize: 6, price_mi: 1000, category: "ماء ومشروبات باردة", lowThreshold: 6 },
  { name: "ماء 1.5 لتر", isSellable: true, inStock: true, countMode: "pack", unit: "قارورة", packLabel: "ستيكة", packSize: 6, price_mi: 1500, category: "ماء ومشروبات باردة", lowThreshold: 6 },
  { name: "ماء غازي", isSellable: true, inStock: true, countMode: "pack", unit: "قارورة", packLabel: "ستيكة", packSize: 6, price_mi: 1500, category: "ماء ومشروبات باردة", lowThreshold: 6 },
  { name: "كوكا كولا", isSellable: true, inStock: true, countMode: "pack", unit: "قارورة", packLabel: "ستيكة", packSize: 12, price_mi: 2000, category: "ماء ومشروبات باردة", lowThreshold: 12 },
  { name: "قازوز Canette", isSellable: true, inStock: true, countMode: "pack", unit: "علبة", packLabel: "صندوق", packSize: 24, price_mi: 2000, category: "ماء ومشروبات باردة", lowThreshold: 12 },
  { name: "بوقة", isSellable: true, inStock: true, countMode: "pack", unit: "قارورة", packLabel: "ستيكة", packSize: 12, price_mi: 1800, category: "ماء ومشروبات باردة", lowThreshold: 12 },
  { name: "ليموناضة حاضرة (1.5 ل)", isSellable: true, inStock: true, countMode: "bottle", unit: "كأس", packLabel: "قارورة", packSize: 6, price_mi: 2000, category: "ماء ومشروبات باردة", lowThreshold: 6 },
  { name: "ليموناضة حاضرة (2 ل)", isSellable: true, inStock: true, countMode: "bottle", unit: "كأس", packLabel: "قارورة", packSize: 8, price_mi: 2000, category: "ماء ومشروبات باردة", lowThreshold: 8 },
  { name: "عصير معلب", isSellable: true, inStock: true, countMode: "pack", unit: "علبة", packLabel: "صندوق", packSize: 12, price_mi: 1500, category: "ماء ومشروبات باردة", lowThreshold: 12 },
  { name: "كرواسون", isSellable: true, inStock: true, countMode: "unit", unit: "قطعة", packLabel: "قطعة", packSize: 1, price_mi: 1500, category: "حلويات ومأكولات", lowThreshold: 5 },
  { name: "كايك", isSellable: true, inStock: true, countMode: "pack", unit: "قطعة", packLabel: "علبة", packSize: 12, price_mi: 1000, category: "حلويات ومأكولات", lowThreshold: 6 },
  { name: "عصير برتقال / غلة", isSellable: true, inStock: false, countMode: "unit", unit: "كأس", packLabel: "كأس", packSize: 1, price_mi: 2500, category: "ماء ومشروبات باردة", lowThreshold: 0 },
  { name: "شاي أخضر", isSellable: true, inStock: false, countMode: "unit", unit: "كأس", packLabel: "كأس", packSize: 1, price_mi: 1000, category: "قهوة ومشروبات ساخنة", lowThreshold: 0 },
  { name: "شاي أحمر", isSellable: true, inStock: false, countMode: "unit", unit: "كأس", packLabel: "كأس", packSize: 1, price_mi: 1000, category: "قهوة ومشروبات ساخنة", lowThreshold: 0 },
  { name: "شاي باللوز", isSellable: true, inStock: false, countMode: "unit", unit: "كأس", packLabel: "كأس", packSize: 1, price_mi: 2500, category: "قهوة ومشروبات ساخنة", lowThreshold: 0 },
  { name: "شيشة تفاح", isSellable: true, inStock: false, countMode: "unit", unit: "رأس", packLabel: "رأس", packSize: 1, price_mi: 4000, category: "شيشة", lowThreshold: 0 },
  { name: "رامي", isSellable: true, inStock: false, countMode: "unit", unit: "طرح", packLabel: "طرح", packSize: 1, price_mi: 2000, category: "ألعاب وخدمات", lowThreshold: 0 },
  { name: "برتقال / غلة (كغ)", isSellable: false, inStock: true, countMode: "unit", unit: "كغ", packLabel: "كغ", packSize: 1, price_mi: 0, category: "مواد استهلاك", lowThreshold: 5 },
  { name: "حليب", isSellable: false, inStock: true, countMode: "pack", unit: "لتر", packLabel: "صندوق", packSize: 6, price_mi: 0, category: "مواد استهلاك", lowThreshold: 6 },
  { name: "سكر", isSellable: false, inStock: true, countMode: "unit", unit: "كغ", packLabel: "كغ", packSize: 1, price_mi: 0, category: "مواد استهلاك", lowThreshold: 5 },
  { name: "شاي خام", isSellable: false, inStock: true, countMode: "unit", unit: "كغ", packLabel: "كغ", packSize: 1, price_mi: 0, category: "مواد استهلاك", lowThreshold: 1 },
  { name: "فحم شيشة", isSellable: false, inStock: true, countMode: "pack", unit: "كغ", packLabel: "صندوق", packSize: 10, price_mi: 0, category: "مواد استهلاك", lowThreshold: 3 },
  { name: "معسّل شيشة", isSellable: false, inStock: true, countMode: "pack", unit: "علبة", packLabel: "صندوق", packSize: 10, price_mi: 0, category: "مواد استهلاك", lowThreshold: 3 },
];

const QUICK_PRICES_MI = [1000, 1500, 2000, 2500, 3000];
const QUICK_PACK_SIZES = [6, 12, 24];
const QUICK_BOTTLE_CUPS = [
  { cups: 6, label: "6 كؤوس (1.5 ل)" },
  { cups: 8, label: "8 كؤوس (2 ل)" },
];

function injectCafeSetupStyles() {
  if (typeof document === "undefined" || document.getElementById("cc-cafe-setup-css")) return;
  const style = document.createElement("style");
  style.id = "cc-cafe-setup-css";
  style.textContent = `
    .cc-setup-tabs-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 12px;
    }
    .cc-setup-tab {
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 12px;
      padding: 10px 8px;
      text-align: center;
      font-family: inherit;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      touch-action: manipulation;
    }
    .cc-setup-tab.active {
      border-color: var(--primary);
      background: var(--primary-soft);
      color: var(--primary-dark);
    }
    .cc-setup-tab strong { font-size: 0.88rem; display: block; line-height: 1.25; }
    .cc-setup-tab small { font-size: 0.72rem; color: var(--muted); display: block; }
    .cc-setup-tab.active small { color: var(--primary-dark); font-weight: 700; }

    .cc-setup-row {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 10px;
      margin-bottom: 8px;
    }
    .cc-setup-row.inactive { opacity: 0.56; }

    .cc-preset-strip {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 4px;
      margin-bottom: 2px;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .cc-preset-strip::-webkit-scrollbar { display: none; }
    .cc-preset-strip .cc-chip {
      flex-shrink: 0;
      white-space: nowrap;
      padding: 5px 10px;
      font-size: 0.78rem;
    }

    .cc-q-box {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 10px;
      margin-bottom: 10px;
    }
    .cc-q-label {
      display: block;
      font-size: 0.84rem;
      font-weight: 800;
      color: var(--text);
      margin-bottom: 7px;
    }
    .cc-q-hint {
      font-size: 0.73rem;
      color: var(--muted);
      margin-top: 6px;
      line-height: 1.45;
    }
    .cc-chip:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
  `;
  document.head.appendChild(style);
}

export const CafeSetup = {
  name: "CafeSetup",
  props: {
    cafe: { type: Object, required: true },
    products: { type: Array, default: () => [] },
    stockItems: { type: Array, default: () => [] },
    canWrite: { type: Boolean, default: true },
    role: { type: String, default: "owner" }, // 'owner' | 'super_admin'
  },
  emits: ["saved", "notify", "modal-open"],
  setup(props, { emit, expose }) {
    injectCafeSetupStyles();

    const busy = ref(false);
    const hasStock = computed(() => Boolean(props.cafe?.features?.stock));
    const activeSection = ref(hasStock.value ? "coffee" : "catalog");
    const catalogFilter = ref("all");
    const coffeeDirty = ref(false);

    // تسجيل الأخطاء بشكل موحّد مع منع الازدواجية عبر _logged
    const recordSetupError = (screen, err) => {
      const alreadyLogged = Boolean(err && typeof err === "object" && err._logged);
      if (!alreadyLogged) {
        const msg = String(typeof err === "string" ? err : err?.message || err || "Unknown error");
        logAppError({
          cafeId: props.cafe?.id || null,
          role: props.role || "owner",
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

    const markCoffeeDirty = () => {
      coffeeDirty.value = true;
    };

    // ==================== 1. البنّ والقهوة والكوب الورقي ====================
    const coffeeForm = reactive({
      yieldPerKg: 80,
      pricingMode: "weight_unified",
      unifiedPriceText: "1 600",
      coffeeTypes: [],
      baseIndex: 0,
      gobeletEnabled: false,
      gobeletPriceText: "200",
      gobeletPackSize: 50,
    });

    const gramsPerCup = computed(() => {
      const y = Math.max(20, Math.min(500, Number(coffeeForm.yieldPerKg || 80)));
      return (1000 / y).toFixed(1);
    });

    const findBeanStock = () => {
      const ws = normalizeCafeWorkSettings(props.cafe);
      if (ws.coffeeStockItemId) {
        const byId = props.stockItems.find((st) => st.id === ws.coffeeStockItemId);
        if (byId) return byId;
      }
      return (
        props.stockItems.find((st) => st.active && isCoffeeBeanStockItem(st)) ||
        props.stockItems.find((st) => isCoffeeBeanStockItem(st)) ||
        null
      );
    };

    const syncCoffeeFromProps = () => {
      if (!props.cafe) return;
      const ws = normalizeCafeWorkSettings(props.cafe);
      const beanStock = findBeanStock();
      const beanId = beanStock?.id || "";

      coffeeForm.yieldPerKg = ws.coffeeYieldPerKg || 80;
      coffeeForm.pricingMode = ws.coffeeMode === "weight_split" ? "weight_split" : "weight_unified";

      const unifiedProd =
        props.products.find((p) => p.id === ws.coffeeBaseProductId && p.active) ||
        props.products.find((p) => String(p.name || "").trim() === "قهوة") ||
        props.products.find((p) => p.active && ((beanId && p.stock_item_id === beanId) || (!p.stock_item_id && isLikelyCoffeeProduct(p, beanId)))) ||
        null;
      coffeeForm.unifiedPriceText = unifiedProd && Number(unifiedProd.price_mi) > 0
        ? formatMi(unifiedProd.price_mi)
        : "1 600";

      const isManagedCoffeeType = (p) => {
        if (!p || isGobeletItem(p)) return false;
        if (String(p.name || "").trim() === "قهوة") return false;
        if (beanId && p.stock_item_id === beanId) return true;
        return !p.stock_item_id && isLikelyCoffeeProduct(p, beanId);
      };

      let candidates = props.products.filter((p) => p.active && isManagedCoffeeType(p));
      if (!candidates.length) {
        candidates = props.products.filter((p) => isManagedCoffeeType(p));
      }

      if (candidates.length) {
        coffeeForm.coffeeTypes = candidates.map((p) => ({
          id: p.id,
          name: p.name,
          priceText: formatMi(p.price_mi || 0),
        }));
        let idx = coffeeForm.coffeeTypes.findIndex((t) => t.id === ws.coffeeBaseProductId);
        if (idx === -1) {
          idx = coffeeForm.coffeeTypes.findIndex((t) => {
            const n = String(t.name || "").toLowerCase();
            return n.includes("إكسبراس") || n.includes("اكسبراس") || n.includes("express");
          });
        }
        coffeeForm.baseIndex = idx >= 0 ? idx : 0;
      } else {
        coffeeForm.coffeeTypes = [
          { id: null, name: "إكسبراس", priceText: "1 600" },
          { id: null, name: "كابوسان", priceText: "1 800" },
          { id: null, name: "ديريكت", priceText: "2 000" },
        ];
        coffeeForm.baseIndex = 0;
      }

      const gobProd = props.products.find((p) => isGobeletItem(p)) || null;
      const gobStock = props.stockItems.find((st) => isGobeletItem(st)) || null;
      coffeeForm.gobeletEnabled = Boolean(gobProd && gobProd.active);
      coffeeForm.gobeletPriceText = gobProd && Number(gobProd.price_mi) > 0
        ? formatMi(gobProd.price_mi)
        : "200";
      coffeeForm.gobeletPackSize = gobStock && Number(gobStock.pack_size) > 0
        ? Number(gobStock.pack_size)
        : 50;

      coffeeDirty.value = false;
    };

    const addPresetCoffeeType = (preset) => {
      const exists = coffeeForm.coffeeTypes.some(
        (t) => String(t.name || "").trim().toLowerCase() === preset.name.toLowerCase()
      );
      if (exists) return;
      coffeeForm.coffeeTypes.push({
        id: null,
        name: preset.name,
        priceText: formatMi(preset.price_mi),
      });
      markCoffeeDirty();
    };

    const addBlankCoffeeType = () => {
      coffeeForm.coffeeTypes.push({ id: null, name: "", priceText: "" });
      markCoffeeDirty();
    };

    const removeCoffeeType = (idx) => {
      if (coffeeForm.coffeeTypes.length <= 1) return;
      coffeeForm.coffeeTypes.splice(idx, 1);
      if (coffeeForm.baseIndex >= coffeeForm.coffeeTypes.length) {
        coffeeForm.baseIndex = 0;
      } else if (idx < coffeeForm.baseIndex) {
        coffeeForm.baseIndex -= 1;
      }
      markCoffeeDirty();
    };

    const saveCoffeeSettings = async () => {
      if (!props.cafe?.id || !props.canWrite || busy.value) return;

      const yieldVal = Math.max(20, Math.min(500, Math.round(Number(coffeeForm.yieldPerKg || 80))));
      coffeeForm.yieldPerKg = yieldVal;

      const unifiedPriceMi = inputToMi(coffeeForm.unifiedPriceText);
      if (coffeeForm.pricingMode === "weight_unified" && unifiedPriceMi <= 0) {
        return emit("notify", { text: "أدخل ثمن القهوة الموحّد بالمليم.", type: "err" });
      }

      const cleanedTypes = coffeeForm.coffeeTypes
        .map((t, idx) => ({
          id: t.id || null,
          name: String(t.name || "").trim(),
          priceMi: inputToMi(t.priceText),
          isBase: idx === coffeeForm.baseIndex,
        }))
        .filter((t) => t.name.length > 0);

      if (coffeeForm.pricingMode === "weight_split") {
        if (!cleanedTypes.length) {
          return emit("notify", { text: "أضف نوع قهوة واحد على الأقل.", type: "err" });
        }
        const seenNames = new Set();
        for (const t of cleanedTypes) {
          const lower = t.name.toLowerCase();
          if (seenNames.has(lower)) {
            return emit("notify", { text: `نوع القهوة «${t.name}» مكرّر — احذف التكرار أولاً.`, type: "err" });
          }
          seenNames.add(lower);
          if (t.priceMi <= 0) {
            return emit("notify", { text: `أدخل ثمناً صحيحاً لـ «${t.name}».`, type: "err" });
          }
        }
        if (!cleanedTypes.some((t) => t.isBase)) {
          cleanedTypes[0].isBase = true;
        }
      }

      const gobeletPriceMi = inputToMi(coffeeForm.gobeletPriceText);
      const gobeletPackSize = Math.max(1, Math.min(10000, Math.round(Number(coffeeForm.gobeletPackSize || 50))));
      if (coffeeForm.gobeletEnabled && gobeletPriceMi <= 0) {
        return emit("notify", { text: "أدخل ثمن الكوب الورقي بالمليم.", type: "err" });
      }

      busy.value = true;
      const cid = props.cafe.id;
      const nowIso = new Date().toISOString();

      try {
        let beanStock = findBeanStock();
        if (beanStock) {
          const { error: bUpdErr } = await supabase
            .from("stock_items")
            .update({
              unit: "قهوة",
              pack_label: "كغ",
              pack_size: yieldVal,
              low_threshold: yieldVal,
              active: true,
              updated_at: nowIso,
            })
            .eq("id", beanStock.id)
            .eq("cafe_id", cid);
          if (bUpdErr) throw bUpdErr;
        } else {
          const { data: createdBean, error: bInsErr } = await supabase
            .from("stock_items")
            .insert({
              cafe_id: cid,
              name: "بن قهوة",
              unit: "قهوة",
              pack_label: "كغ",
              pack_size: yieldVal,
              unit_cost_mi: 0,
              low_threshold: yieldVal,
              current_qty: 0,
              active: true,
              updated_at: nowIso,
            })
            .select()
            .single();
          if (bInsErr) throw bInsErr;
          beanStock = createdBean;
        }

        let baseProductId = null;
        const keptProductIds = new Set();

        if (coffeeForm.pricingMode === "weight_unified") {
          const existingUnified =
            props.products.find((p) => String(p.name || "").trim() === "قهوة") || null;

          if (existingUnified) {
            const { error: uErr } = await supabase
              .from("products")
              .update({
                name: "قهوة",
                category: existingUnified.category || "قهوة ومشروبات ساخنة",
                price_mi: unifiedPriceMi,
                sale_unit: "كأس",
                stock_item_id: beanStock.id,
                stock_deduct_qty: 1,
                active: true,
                updated_at: nowIso,
              })
              .eq("id", existingUnified.id)
              .eq("cafe_id", cid);
            if (uErr) throw uErr;
            baseProductId = existingUnified.id;
          } else {
            const { data: newUnified, error: insErr } = await supabase
              .from("products")
              .insert({
                cafe_id: cid,
                name: "قهوة",
                category: "قهوة ومشروبات ساخنة",
                price_mi: unifiedPriceMi,
                sale_unit: "كأس",
                stock_item_id: beanStock.id,
                stock_deduct_qty: 1,
                active: true,
                updated_at: nowIso,
              })
              .select()
              .single();
            if (insErr) throw insErr;
            baseProductId = newUnified.id;
          }
          keptProductIds.add(baseProductId);
        } else {
          for (const row of cleanedTypes) {
            let existing = row.id
              ? props.products.find((p) => p.id === row.id) || null
              : null;
            if (!existing) {
              existing = props.products.find(
                (p) =>
                  !keptProductIds.has(p.id) &&
                  String(p.name || "").trim().toLowerCase() === row.name.toLowerCase()
              ) || null;
            }

            let savedId = null;
            if (existing) {
              const { error: uErr } = await supabase
                .from("products")
                .update({
                  name: row.name,
                  price_mi: row.priceMi,
                  sale_unit: existing.sale_unit || "كأس",
                  stock_item_id: beanStock.id,
                  stock_deduct_qty: 1,
                  active: true,
                  updated_at: nowIso,
                })
                .eq("id", existing.id)
                .eq("cafe_id", cid);
              if (uErr) throw uErr;
              savedId = existing.id;
            } else {
              const { data: newProd, error: insErr } = await supabase
                .from("products")
                .insert({
                  cafe_id: cid,
                  name: row.name,
                  category: "قهوة ومشروبات ساخنة",
                  price_mi: row.priceMi,
                  sale_unit: "كأس",
                  stock_item_id: beanStock.id,
                  stock_deduct_qty: 1,
                  active: true,
                  updated_at: nowIso,
                })
                .select()
                .single();
              if (insErr) throw insErr;
              savedId = newProd.id;
            }

            keptProductIds.add(savedId);
            if (row.isBase) baseProductId = savedId;
          }
        }

        // قصر التعطيل التلقائي على السلع المربوطة فعلياً بمادة البنّ أو المسمّاة «قهوة» لحماية السلع المستقلة
        const toDeactivate = props.products.filter(
          (p) =>
            p.active &&
            !keptProductIds.has(p.id) &&
            !isGobeletItem(p) &&
            (p.stock_item_id === beanStock.id || String(p.name || "").trim() === "قهوة")
        );
        for (const oldP of toDeactivate) {
          const { error: dErr } = await supabase
            .from("products")
            .update({ active: false, updated_at: nowIso })
            .eq("id", oldP.id)
            .eq("cafe_id", cid);
          if (dErr) throw dErr;
        }

        let gobStock = props.stockItems.find((st) => isGobeletItem(st)) || null;
        const gobProd = props.products.find((p) => isGobeletItem(p)) || null;

        if (coffeeForm.gobeletEnabled) {
          if (gobStock) {
            const { error: gsErr } = await supabase
              .from("stock_items")
              .update({
                unit: "كأس",
                pack_label: "رولو",
                pack_size: gobeletPackSize,
                active: true,
                updated_at: nowIso,
              })
              .eq("id", gobStock.id)
              .eq("cafe_id", cid);
            if (gsErr) throw gsErr;
          } else {
            const { data: newGobStock, error: gsInsErr } = await supabase
              .from("stock_items")
              .insert({
                cafe_id: cid,
                name: "قوبلي (كأس ورقي)",
                unit: "كأس",
                pack_label: "رولو",
                pack_size: gobeletPackSize,
                unit_cost_mi: 0,
                low_threshold: gobeletPackSize,
                current_qty: 0,
                active: true,
                updated_at: nowIso,
              })
              .select()
              .single();
            if (gsInsErr) throw gsInsErr;
            gobStock = newGobStock;
          }

          if (gobProd) {
            const { error: gpErr } = await supabase
              .from("products")
              .update({
                price_mi: gobeletPriceMi,
                sale_unit: "كأس",
                stock_item_id: gobStock.id,
                stock_deduct_qty: 1,
                active: true,
                updated_at: nowIso,
              })
              .eq("id", gobProd.id)
              .eq("cafe_id", cid);
            if (gpErr) throw gpErr;
          } else {
            const { error: gpInsErr } = await supabase
              .from("products")
              .insert({
                cafe_id: cid,
                name: "قوبلي (كأس ورقي)",
                category: "قهوة ومشروبات ساخنة",
                price_mi: gobeletPriceMi,
                sale_unit: "كأس",
                stock_item_id: gobStock.id,
                stock_deduct_qty: 1,
                active: true,
                updated_at: nowIso,
              });
            if (gpInsErr) throw gpInsErr;
          }
        } else {
          // إيقاف السلعة وصف المخزن معاً حتى لا يبقى القوبلي ظاهراً في الجرد والفواتير
          if (gobProd && gobProd.active) {
            const { error: gpOffErr } = await supabase
              .from("products")
              .update({ active: false, updated_at: nowIso })
              .eq("id", gobProd.id)
              .eq("cafe_id", cid);
            if (gpOffErr) throw gpOffErr;
          }
          if (gobStock && gobStock.active) {
            const { error: gsOffErr } = await supabase
              .from("stock_items")
              .update({ active: false, updated_at: nowIso })
              .eq("id", gobStock.id)
              .eq("cafe_id", cid);
            if (gsOffErr) throw gsOffErr;
          }
        }

        await callRpc("update_cafe_work_settings", {
          p_cafe_id: cid,
          p_sales_entry_mode: "shift_count",
          p_handover_scope: "shift_allocation",
          p_coffee_mode: coffeeForm.pricingMode,
          p_coffee_yield_per_kg: yieldVal,
          p_coffee_stock_item_id: beanStock.id,
          p_coffee_base_product_id: baseProductId,
        });

        coffeeDirty.value = false;
        emit("notify", { text: "تم حفظ إعدادات القهوة بنجاح.", type: "ok" });
        emit("saved");
      } catch (e) {
        emit("notify", { text: recordSetupError("cafe-setup:saveCoffee", e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    // ==================== 2. قائمة سلع المقهى الموحّدة ====================
    const stockById = computed(() => new Map(props.stockItems.map((st) => [st.id, st])));
    const beanStockId = computed(() => findBeanStock()?.id || "");

    const isCoffeeSectionProduct = (p) => {
      if (!hasStock.value || !p) return false;
      if (isGobeletItem(p)) return true;
      if (beanStockId.value && p.stock_item_id === beanStockId.value) return true;
      if (String(p.name || "").trim() === "قهوة") return true;
      return !p.stock_item_id && isLikelyCoffeeProduct(p, beanStockId.value);
    };

    const catalogRows = computed(() => {
      const rows = [];

      const directList = props.products.filter((p) => {
        if (isCoffeeSectionProduct(p)) return false;
        if (hasStock.value && p.stock_item_id && stockById.value.has(p.stock_item_id)) return false;
        return true;
      });
      const directNames = new Set(
        directList.map((p) => String(p.name || "").trim().toLowerCase())
      );

      if (hasStock.value) {
        for (const st of props.stockItems) {
          if (st.id === beanStockId.value || isCoffeeBeanStockItem(st) || isGobeletItem(st)) continue;
          const lower = String(st.name || "").trim().toLowerCase();
          if (!st.active && directNames.has(lower)) continue;

          // تمييز حتمي عبر stock_deduct_qty > 0 بدلاً من فارق التوقيت
          const activeProd = props.products.find(
            (p) => p.active && p.stock_item_id === st.id && Number(p.stock_deduct_qty || 0) > 0
          ) || null;
          const pausedLinkedProd = !activeProd && !st.active
            ? props.products.find(
                (p) => !p.active && p.stock_item_id === st.id && Number(p.stock_deduct_qty || 0) > 0
              ) || null
            : null;
          const anyProd = activeProd || pausedLinkedProd || props.products.find((p) => p.stock_item_id === st.id) || null;
          const isSellStock = Boolean(activeProd || pausedLinkedProd);

          rows.push({
            key: `st_${st.id}`,
            kind: isSellStock ? "sell_stock" : "stock_only",
            name: st.name,
            active: Boolean(st.active),
            stockItem: st,
            product: anyProd,
            priceMi: isSellStock ? Number((activeProd || pausedLinkedProd)?.price_mi || 0) : 0,
            unit: st.unit || "قطعة",
            packLabel: st.pack_label || st.unit || "ستيكة",
            packSize: Number(st.pack_size || 1),
            currentQty: Number(st.current_qty || 0),
          });
        }
      }

      for (const p of directList) {
        rows.push({
          key: `pr_${p.id}`,
          kind: "sell_only",
          name: p.name,
          active: Boolean(p.active),
          stockItem: null,
          product: p,
          priceMi: Number(p.price_mi || 0),
          unit: p.sale_unit || "وحدة",
          packLabel: "",
          packSize: 1,
          currentQty: 0,
        });
      }

      const order = { sell_stock: 1, sell_only: 2, stock_only: 3 };
      return rows.sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        if (order[a.kind] !== order[b.kind]) return order[a.kind] - order[b.kind];
        return String(a.name || "").localeCompare(String(b.name || ""), "ar");
      });
    });

    const catalogCounts = computed(() => {
      let sellStock = 0;
      let sellOnly = 0;
      let stockOnly = 0;
      for (const r of catalogRows.value) {
        if (r.kind === "sell_stock") sellStock++;
        else if (r.kind === "sell_only") sellOnly++;
        else stockOnly++;
      }
      return { all: catalogRows.value.length, sellStock, sellOnly, stockOnly };
    });

    const filteredCatalogRows = computed(() => {
      if (catalogFilter.value === "all") return catalogRows.value;
      return catalogRows.value.filter((r) => r.kind === catalogFilter.value);
    });

    const existingNames = computed(() =>
      new Set(catalogRows.value.map((r) => String(r.name || "").trim().toLowerCase()))
    );

    // ==================== نافذة إضافة / تعديل سلعة (سؤالان فقط) ====================
    const itemModal = reactive({
      open: false,
      stockId: null,
      productId: null,
      name: "",
      isSellable: true, // 1. هل تبيعها للزبون؟
      inStock: true,    // 2. هل تدخل المخزن (البداية والباقي)؟
      countMode: "unit", // 'unit' | 'pack' | 'bottle'
      priceText: "",
      packSize: 12,
      unit: "قطعة",
      packLabel: "ستيكة",
      category: "ماء ومشروبات باردة",
      lowThreshold: 5,
      isEdit: false,
    });

    const modalNeedsStock = computed(
      () => hasStock.value && (!itemModal.isSellable || itemModal.inStock)
    );

    const openAddModal = () => {
      if (!props.canWrite) return;
      itemModal.open = true;
      itemModal.isEdit = false;
      itemModal.stockId = null;
      itemModal.productId = null;
      itemModal.name = "";
      itemModal.isSellable = true;
      itemModal.inStock = hasStock.value;
      itemModal.countMode = "unit";
      itemModal.priceText = "";
      itemModal.packSize = 12;
      itemModal.unit = "قطعة";
      itemModal.packLabel = "ستيكة";
      itemModal.category = "ماء ومشروبات باردة";
      itemModal.lowThreshold = 5;
      emit("modal-open");
    };

    const openEditRow = (row) => {
      if (!props.canWrite || !row) return;
      itemModal.open = true;
      itemModal.isEdit = true;
      itemModal.stockId = row.stockItem?.id || null;
      itemModal.productId = row.product?.id || null;
      itemModal.name = row.name || "";
      itemModal.isSellable = row.kind !== "stock_only";
      itemModal.inStock = row.kind !== "sell_only";

      if (row.packSize > 1 && row.packLabel === "قارورة" && row.unit === "كأس") {
        itemModal.countMode = "bottle";
      } else if (row.packSize > 1) {
        itemModal.countMode = "pack";
      } else {
        itemModal.countMode = "unit";
      }

      itemModal.priceText = row.priceMi > 0 ? formatMi(row.priceMi) : "";
      itemModal.packSize = row.packSize > 1 ? row.packSize : 12;
      itemModal.unit = row.unit || "قطعة";
      itemModal.packLabel = row.packLabel && row.packLabel !== row.unit ? row.packLabel : "ستيكة";
      itemModal.category = row.product?.category || (row.kind === "stock_only" ? "مواد استهلاك" : "ماء ومشروبات باردة");
      itemModal.lowThreshold = Number(row.stockItem?.low_threshold ?? 5);
      emit("modal-open");
    };

    const pickQuickPreset = (pr) => {
      if (existingNames.value.has(pr.name.trim().toLowerCase())) return;
      itemModal.name = pr.name;
      itemModal.isSellable = hasStock.value ? Boolean(pr.isSellable) : true;
      itemModal.inStock = hasStock.value ? Boolean(pr.inStock) : false;
      itemModal.countMode = pr.countMode || (pr.packSize > 1 ? "pack" : "unit");
      itemModal.packSize = pr.packSize > 1 ? pr.packSize : 12;
      itemModal.unit = pr.unit || "قطعة";
      itemModal.packLabel = pr.packLabel || "ستيكة";
      itemModal.category = pr.category || "ماء ومشروبات باردة";
      itemModal.lowThreshold = pr.lowThreshold ?? 5;
      itemModal.priceText = itemModal.isSellable && pr.price_mi ? formatMi(pr.price_mi) : "";
    };

    const setSellable = (val) => {
      itemModal.isSellable = Boolean(val);
      if (!itemModal.isSellable) {
        itemModal.inStock = true;
        itemModal.category = "مواد استهلاك";
        if (itemModal.countMode === "bottle") {
          itemModal.countMode = "unit";
        }
        if (itemModal.unit === "قطعة" || itemModal.unit === "كأس") {
          itemModal.unit = "كغ";
        }
      } else {
        if (itemModal.category === "مواد استهلاك") {
          itemModal.category = itemModal.inStock ? "ماء ومشروبات باردة" : "قهوة ومشروبات ساخنة";
        }
        if (itemModal.unit === "كغ") {
          itemModal.unit = "قطعة";
        }
      }
    };

    const setCountMode = (mode) => {
      itemModal.countMode = mode;
      if (mode === "bottle") {
        itemModal.unit = "كأس";
        itemModal.packLabel = "قارورة";
        if (![6, 8].includes(Number(itemModal.packSize))) {
          itemModal.packSize = 6;
        }
      } else if (mode === "pack") {
        if (itemModal.packLabel === "قارورة" && itemModal.unit === "كأس") {
          itemModal.unit = "قارورة";
          itemModal.packLabel = "ستيكة";
        }
        if (Number(itemModal.packSize || 0) <= 1) {
          itemModal.packSize = 12;
        }
      } else {
        if (itemModal.packLabel === "قارورة" && itemModal.unit === "كأس") {
          itemModal.unit = itemModal.isSellable ? "قطعة" : "كغ";
        }
      }
    };

    const bumpModalPrice = (delta) => {
      const next = Math.max(0, inputToMi(itemModal.priceText) + delta);
      itemModal.priceText = next > 0 ? formatMi(next) : "";
    };

    const saveItemModal = async (keepOpen = false) => {
      if (!props.cafe?.id || !props.canWrite || busy.value) return;
      const cleanName = String(itemModal.name || "").trim();
      if (!cleanName) return emit("notify", { text: "اكتب اسم السلعة أولاً.", type: "err" });

      const cid = props.cafe.id;
      const nowIso = new Date().toISOString();
      const lowerName = cleanName.toLowerCase();

      // توجيه البنّ والقهوة والقوبلي لتبويب القهوة حتى لا تختفي السلعة بعد حفظها
      if (
        hasStock.value &&
        (
          isGobeletItem({ name: cleanName }) ||
          isCoffeeBeanStockItem({ name: cleanName }) ||
          isLikelyCoffeeProduct({ name: cleanName })
        )
      ) {
        return emit("notify", {
          text: "إعدادات البنّ والقهوة والكوب الورقي تُضبط من تبويب «1. ☕ القهوة».",
          type: "err",
        });
      }

      // فحص تكرار الاسم في الإضافة والتعديل
      const isDuplicate = catalogRows.value.some((r) => {
        if (String(r.name || "").trim().toLowerCase() !== lowerName) return false;
        if (itemModal.isEdit) {
          if (itemModal.stockId && r.stockItem?.id === itemModal.stockId) return false;
          if (itemModal.productId && r.product?.id === itemModal.productId) return false;
        }
        return true;
      });
      if (isDuplicate) {
        return emit("notify", { text: "هذه السلعة موجودة بالفعل في القائمة.", type: "err" });
      }

      const willSell = hasStock.value ? Boolean(itemModal.isSellable) : true;
      const willTrackStock = hasStock.value && (!willSell || Boolean(itemModal.inStock));

      const priceMi = willSell ? inputToMi(itemModal.priceText) : 0;
      if (willSell && priceMi <= 0) {
        return emit("notify", { text: "أدخل ثمن البيع بالمليم أكبر من صفر.", type: "err" });
      }

      let unitClean = String(itemModal.unit || (willSell ? "قطعة" : "كغ")).trim() || "قطعة";
      let packSizeNum = 1;
      let packLabelClean = unitClean;

      if (willTrackStock && itemModal.countMode === "bottle") {
        unitClean = "كأس";
        packLabelClean = "قارورة";
        packSizeNum = Math.max(2, Math.min(1000, Math.round(Number(itemModal.packSize || 6))));
      } else if (willTrackStock && itemModal.countMode === "pack") {
        packSizeNum = Math.max(2, Math.min(100000, Math.round(Number(itemModal.packSize || 12))));
        packLabelClean = itemModal.packLabel && itemModal.packLabel !== unitClean ? itemModal.packLabel : "ستيكة";
      }

      const lowThreshNum = itemModal.isEdit
        ? Math.max(0, Math.round(Number(itemModal.lowThreshold || 0)))
        : (packSizeNum > 1 ? packSizeNum : Math.max(0, Math.round(Number(itemModal.lowThreshold || 5))));

      busy.value = true;
      try {
        let finalStockId = null;

        if (willTrackStock) {
          let targetStockId = itemModal.stockId;
          if (!targetStockId) {
            const reusable = props.stockItems.find(
              (st) =>
                !isCoffeeBeanStockItem(st) &&
                !isGobeletItem(st) &&
                String(st.name || "").trim().toLowerCase() === lowerName
            );
            if (reusable) targetStockId = reusable.id;
          }

          if (targetStockId) {
            const { error: stErr } = await supabase
              .from("stock_items")
              .update({
                name: cleanName,
                unit: unitClean,
                pack_label: packLabelClean,
                pack_size: packSizeNum,
                low_threshold: lowThreshNum,
                active: true,
                updated_at: nowIso,
              })
              .eq("id", targetStockId)
              .eq("cafe_id", cid);
            if (stErr) throw stErr;
            finalStockId = targetStockId;
          } else {
            const { data: newStock, error: stInsErr } = await supabase
              .from("stock_items")
              .insert({
                cafe_id: cid,
                name: cleanName,
                unit: unitClean,
                pack_label: packLabelClean,
                pack_size: packSizeNum,
                unit_cost_mi: 0,
                low_threshold: lowThreshNum,
                current_qty: 0,
                active: true,
                updated_at: nowIso,
              })
              .select()
              .single();
            if (stInsErr) throw stInsErr;
            finalStockId = newStock.id;
          }
        } else if (itemModal.stockId) {
          // توحيد الاسم مع الإيقاف حتى لا يبقى صف مخزن موقوف باسم قديم ظاهراً في القائمة
          const { error: stOffErr } = await supabase
            .from("stock_items")
            .update({ name: cleanName, active: false, updated_at: nowIso })
            .eq("id", itemModal.stockId)
            .eq("cafe_id", cid);
          if (stOffErr) throw stOffErr;
        }

        let targetProduct = itemModal.productId
          ? props.products.find((p) => p.id === itemModal.productId) || null
          : null;
        if (!targetProduct && finalStockId) {
          targetProduct = props.products.find((p) => p.stock_item_id === finalStockId) || null;
        }
        if (!targetProduct) {
          targetProduct = props.products.find(
            (p) =>
              !isCoffeeSectionProduct(p) &&
              String(p.name || "").trim().toLowerCase() === lowerName
          ) || null;
        }

        if (willSell) {
          const prodPayload = {
            name: cleanName,
            category: itemModal.category || (willTrackStock ? "ماء ومشروبات باردة" : "قهوة ومشروبات ساخنة"),
            price_mi: priceMi,
            sale_unit: unitClean,
            stock_item_id: finalStockId,
            stock_deduct_qty: finalStockId ? 1 : 0,
            active: true,
            updated_at: nowIso,
          };
          if (targetProduct) {
            const { error: pErr } = await supabase
              .from("products")
              .update(prodPayload)
              .eq("id", targetProduct.id)
              .eq("cafe_id", cid);
            if (pErr) throw pErr;
          } else {
            const { error: pInsErr } = await supabase
              .from("products")
              .insert({ ...prodPayload, cafe_id: cid });
            if (pInsErr) throw pInsErr;
          }
        } else if (targetProduct) {
          // ضبط stock_deduct_qty = 0 صراحةً للتمييز الحتمي بين «للمخزن فقط» و«موقوفة مؤقتاً»
          const { error: pOffErr } = await supabase
            .from("products")
            .update({
              stock_item_id: finalStockId,
              stock_deduct_qty: 0,
              active: false,
              updated_at: nowIso,
            })
            .eq("id", targetProduct.id)
            .eq("cafe_id", cid);
          if (pOffErr) throw pOffErr;
        }

        if (keepOpen === true && !itemModal.isEdit) {
          emit("notify", { text: `تمت إضافة «${cleanName}» — أضف السلعة التالية.`, type: "ok" });
          itemModal.stockId = null;
          itemModal.productId = null;
          itemModal.name = "";
          itemModal.priceText = "";
          itemModal.countMode = "unit";
          itemModal.packSize = 12;
          itemModal.packLabel = "ستيكة";
          itemModal.unit = itemModal.isSellable ? "قطعة" : "كغ";
          itemModal.category = itemModal.isSellable
            ? (itemModal.inStock ? "ماء ومشروبات باردة" : "قهوة ومشروبات ساخنة")
            : "مواد استهلاك";
          itemModal.lowThreshold = 5;
        } else {
          itemModal.open = false;
          emit("notify", { text: itemModal.isEdit ? "تم حفظ التعديل بنجاح." : `تمت إضافة «${cleanName}» بنجاح.`, type: "ok" });
        }
        emit("saved");
      } catch (e) {
        emit("notify", { text: recordSetupError("cafe-setup:saveItem", e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    const toggleRowActive = async (row) => {
      if (!props.canWrite || !row || busy.value) return;
      const nextActive = !row.active;
      const nowIso = new Date().toISOString();
      const cid = props.cafe.id;

      busy.value = true;
      try {
        if (row.stockItem) {
          const { error: sErr } = await supabase
            .from("stock_items")
            .update({ active: nextActive, updated_at: nowIso })
            .eq("id", row.stockItem.id)
            .eq("cafe_id", cid);
          if (sErr) throw sErr;
        }
        if (row.product && row.kind !== "stock_only") {
          const { error: pErr } = await supabase
            .from("products")
            .update({ active: nextActive, updated_at: nowIso })
            .eq("id", row.product.id)
            .eq("cafe_id", cid);
          if (pErr) throw pErr;
        } else if (row.product && row.kind === "stock_only" && Number(row.product.stock_deduct_qty || 0) > 0) {
          // تطبيع السلع المحوّلة سابقاً لـ «مخزن فقط» حتى تبقى ثابتة عند الإيقاف والتفعيل
          const { error: pNormErr } = await supabase
            .from("products")
            .update({ stock_deduct_qty: 0, active: false, updated_at: nowIso })
            .eq("id", row.product.id)
            .eq("cafe_id", cid);
          if (pNormErr) throw pNormErr;
        }
        emit("notify", { text: nextActive ? "تم التفعيل بنجاح." : "تم الإيقاف بنجاح.", type: "ok" });
        emit("saved");
      } catch (e) {
        emit("notify", { text: recordSetupError("cafe-setup:toggleActive", e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    const closeTopModal = () => {
      if (itemModal.open) {
        itemModal.open = false;
        return true;
      }
      return false;
    };

    expose({ closeTopModal });

    // إعادة المزامنة الكاملة عند تغيّر المقهى فقط
    watch(
      () => props.cafe?.id,
      () => {
        if (!hasStock.value) activeSection.value = "catalog";
        coffeeDirty.value = false;
        syncCoffeeFromProps();
      }
    );

    // تحديث نموذج القهوة من الخلفية فقط إذا لم تكن هناك تعديلات غير محفوظة
    watch(
      () => [props.cafe?.settings, props.products, props.stockItems],
      () => {
        if (!hasStock.value) activeSection.value = "catalog";
        if (!coffeeDirty.value) syncCoffeeFromProps();
      }
    );

    onMounted(() => {
      if (!hasStock.value) activeSection.value = "catalog";
      syncCoffeeFromProps();
    });

    return {
      COFFEE_PRESET_TYPES,
      QUICK_ITEM_PRESETS,
      QUICK_PRICES_MI,
      QUICK_PACK_SIZES,
      QUICK_BOTTLE_CUPS,
      busy,
      hasStock,
      activeSection,
      catalogFilter,
      coffeeForm,
      gramsPerCup,
      catalogRows,
      catalogCounts,
      filteredCatalogRows,
      existingNames,
      itemModal,
      modalNeedsStock,
      formatMi,
      inputToMi,
      formatSpacedIntInput,
      markCoffeeDirty,
      addPresetCoffeeType,
      addBlankCoffeeType,
      removeCoffeeType,
      saveCoffeeSettings,
      openAddModal,
      openEditRow,
      pickQuickPreset,
      setSellable,
      setCountMode,
      bumpModalPrice,
      saveItemModal,
      toggleRowActive,
    };
  },
  template: `
    <div>
      <!-- بابان فقط: القهوة | سلع المقهى -->
      <div v-if="hasStock" class="cc-setup-tabs-2">
        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'coffee' }"
          @click="activeSection = 'coffee'"
        >
          <strong>1. ☕ القهوة</strong>
          <small>دوزة <bdi class="num-ltr">{{ coffeeForm.yieldPerKg }}</bdi> / كغ</small>
        </button>

        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'catalog' }"
          @click="activeSection = 'catalog'"
        >
          <strong>2. 📋 سلع المقهى</strong>
          <small><bdi class="num-ltr">{{ catalogCounts.all }}</bdi> سلعة ومادة</small>
        </button>
      </div>

      <!-- ==================== 1. البنّ والقهوة والكوب الورقي ==================== -->
      <div v-if="hasStock && activeSection === 'coffee'" class="card">
        <h3 style="margin:0 0 4px;">☕ البنّ والقهوة والكوب الورقي</h3>
        <p class="muted" style="margin:0 0 12px; font-size:0.79rem;">
          يضبط التطبيق البنّ وأنواع القهوة والقوبلي ويربطها تلقائياً بشاشة العامل.
        </p>

        <form @submit.prevent="saveCoffeeSettings">
          <div class="field">
            <label>الدوزة: 1 كغ بنّ = كم قهوة؟</label>
            <div class="cc-chips" style="margin-bottom:6px;">
              <button
                v-for="y in [70, 75, 80, 85, 90, 100]"
                :key="y"
                type="button"
                class="cc-chip cc-tap num-ltr"
                :class="{ active: Number(coffeeForm.yieldPerKg) === y }"
                :disabled="!canWrite"
                @click="coffeeForm.yieldPerKg = y; markCoffeeDirty()"
              >
                {{ y }}
              </button>
            </div>
            <div class="row" style="gap:8px; flex-wrap:nowrap;">
              <input
                type="number"
                min="20"
                max="500"
                step="1"
                v-model.number="coffeeForm.yieldPerKg"
                @input="markCoffeeDirty"
                :disabled="!canWrite"
                class="ltr"
                style="text-align:center; font-weight:800; flex:1;"
              />
              <span class="muted" style="font-size:0.78rem; white-space:nowrap;">
                ≈ <strong class="num-ltr">{{ gramsPerCup }}</strong> غ / قهوة
              </span>
            </div>
          </div>

          <div class="field">
            <label>ثمن القهوة</label>
            <div class="cc-segment" style="margin-bottom:8px;">
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: coffeeForm.pricingMode === 'weight_unified' }"
                :disabled="!canWrite"
                @click="coffeeForm.pricingMode = 'weight_unified'; markCoffeeDirty()"
              >
                نفس الثمن للكل
              </button>
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: coffeeForm.pricingMode === 'weight_split' }"
                :disabled="!canWrite"
                @click="coffeeForm.pricingMode = 'weight_split'; markCoffeeDirty()"
              >
                حسب النوع
              </button>
            </div>

            <div v-if="coffeeForm.pricingMode === 'weight_unified'" style="background:#f9fafb; border:1px solid var(--border); border-radius:11px; padding:10px;">
              <label style="display:block; font-size:0.78rem; font-weight:700; color:var(--muted); margin-bottom:6px;">
                ثمن القهوة الموحّد (مي)
              </label>
              <div class="cc-chips" style="margin-bottom:6px;">
                <button
                  v-for="pr in [1200, 1500, 1600, 1800, 2000]"
                  :key="pr"
                  type="button"
                  class="cc-chip cc-tap num-ltr"
                  :class="{ active: coffeeForm.unifiedPriceText === formatMi(pr) }"
                  :disabled="!canWrite"
                  @click="coffeeForm.unifiedPriceText = formatMi(pr); markCoffeeDirty()"
                >
                  {{ formatMi(pr) }}
                </button>
              </div>
              <input
                type="tel"
                inputmode="numeric"
                :value="coffeeForm.unifiedPriceText"
                @input="coffeeForm.unifiedPriceText = formatSpacedIntInput($event.target.value); markCoffeeDirty()"
                :disabled="!canWrite"
                class="ltr"
                style="text-align:center; font-weight:800; background:#fff;"
                placeholder="1 600"
              />
            </div>

            <div v-else style="background:#f9fafb; border:1px solid var(--border); border-radius:11px; padding:10px;">
              <div class="muted" style="font-size:0.76rem; margin-bottom:8px;">
                حدّد الأنواع وأثمانها، واختر «أساسي» للنوع الذي يُحسب تلقائياً من باقي الميزان:
              </div>

              <div
                v-for="(row, idx) in coffeeForm.coffeeTypes"
                :key="idx"
                style="background:#fff; border:1px solid var(--border); border-radius:9px; padding:7px; margin-bottom:6px;"
              >
                <div class="row" style="gap:6px; flex-wrap:nowrap; margin-bottom:5px;">
                  <input
                    type="text"
                    v-model.trim="row.name"
                    @input="markCoffeeDirty"
                    :disabled="!canWrite"
                    maxlength="50"
                    placeholder="اسم النوع (مثلاً: إكسبراس)"
                    style="flex:1.4; padding:6px 8px; font-size:0.86rem;"
                  />
                  <input
                    type="tel"
                    inputmode="numeric"
                    :value="row.priceText"
                    @input="row.priceText = formatSpacedIntInput($event.target.value); markCoffeeDirty()"
                    :disabled="!canWrite"
                    class="ltr"
                    placeholder="مي"
                    style="flex:1; max-width:95px; text-align:center; font-weight:800; padding:6px 6px; font-size:0.86rem;"
                  />
                  <button
                    v-if="canWrite && coffeeForm.coffeeTypes.length > 1"
                    type="button"
                    class="btn btn-sm btn-danger-soft"
                    style="padding:5px 8px;"
                    @click="removeCoffeeType(idx)"
                  >
                    ×
                  </button>
                </div>
                <button
                  type="button"
                  class="cc-chip cc-tap"
                  :class="{ active: coffeeForm.baseIndex === idx }"
                  :disabled="!canWrite"
                  style="padding:3px 8px; font-size:0.74rem;"
                  @click="coffeeForm.baseIndex = idx; markCoffeeDirty()"
                >
                  {{ coffeeForm.baseIndex === idx ? '★ النوع الأساسي (تلقائي من الميزان)' : 'تعيين كنوع أساسي' }}
                </button>
              </div>

              <div v-if="canWrite" class="cc-chips" style="margin-top:8px; margin-bottom:0;">
                <button
                  v-for="p in COFFEE_PRESET_TYPES"
                  :key="p.name"
                  type="button"
                  class="cc-chip cc-tap"
                  style="background:#fff; font-size:0.76rem; padding:4px 8px;"
                  @click="addPresetCoffeeType(p)"
                >
                  + {{ p.name }}
                </button>
                <button
                  type="button"
                  class="cc-chip cc-tap"
                  style="background:#fff; font-size:0.76rem; padding:4px 8px;"
                  @click="addBlankCoffeeType"
                >
                  + نوع آخر
                </button>
              </div>
            </div>
          </div>

          <div class="field">
            <label>الكوب الورقي (Gobelet)</label>
            <div class="cc-segment" style="margin-bottom:8px;">
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: !coffeeForm.gobeletEnabled }"
                :disabled="!canWrite"
                @click="coffeeForm.gobeletEnabled = false; markCoffeeDirty()"
              >
                لا يُحسب
              </button>
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: coffeeForm.gobeletEnabled }"
                :disabled="!canWrite"
                @click="coffeeForm.gobeletEnabled = true; markCoffeeDirty()"
              >
                يُحسب ثمنه
              </button>
            </div>

            <div v-if="coffeeForm.gobeletEnabled" style="background:#f9fafb; border:1px solid var(--border); border-radius:11px; padding:10px;">
              <div class="cc-chips" style="margin-bottom:6px;">
                <button
                  v-for="pr in [100, 200, 300, 500]"
                  :key="pr"
                  type="button"
                  class="cc-chip cc-tap num-ltr"
                  :class="{ active: coffeeForm.gobeletPriceText === formatMi(pr) }"
                  :disabled="!canWrite"
                  @click="coffeeForm.gobeletPriceText = formatMi(pr); markCoffeeDirty()"
                >
                  {{ formatMi(pr) }}
                </button>
              </div>
              <div class="grid-2" style="gap:8px; margin-bottom:0;">
                <div>
                  <label style="display:block; font-size:0.75rem; color:var(--muted); margin-bottom:3px;">ثمن الكوب (مي)</label>
                  <input
                    type="tel"
                    inputmode="numeric"
                    :value="coffeeForm.gobeletPriceText"
                    @input="coffeeForm.gobeletPriceText = formatSpacedIntInput($event.target.value); markCoffeeDirty()"
                    :disabled="!canWrite"
                    class="ltr"
                    style="text-align:center; font-weight:800; background:#fff;"
                    placeholder="200"
                  />
                </div>
                <div>
                  <label style="display:block; font-size:0.75rem; color:var(--muted); margin-bottom:3px;">عدد الأكواب في الرولو</label>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    v-model.number="coffeeForm.gobeletPackSize"
                    @input="markCoffeeDirty"
                    :disabled="!canWrite"
                    class="ltr"
                    style="text-align:center; font-weight:800; background:#fff;"
                    placeholder="50"
                  />
                </div>
              </div>
            </div>
          </div>

          <button v-if="canWrite" type="submit" class="btn btn-primary btn-block" :disabled="busy">
            {{ busy ? 'جارٍ الحفظ...' : 'حفظ إعدادات القهوة' }}
          </button>
        </form>
      </div>

      <!-- ==================== 2. قائمة سلع المقهى الموحّدة ==================== -->
      <div v-if="!hasStock || activeSection === 'catalog'" class="card">
        <div class="row" style="margin-bottom:10px;">
          <div>
            <h3 style="margin:0;">📋 سلع ومواد المقهى</h3>
            <div class="muted" style="font-size:0.77rem;">
              أضف أي سلعة أو مادة من هنا وحدّد بسؤالين كيف تُحسب.
            </div>
          </div>
          <button v-if="canWrite" type="button" class="btn btn-sm btn-primary" @click="openAddModal">
            + إضافة سلعة
          </button>
        </div>

        <div v-if="hasStock && catalogCounts.all > 0" class="cc-chips" style="margin-bottom:10px;">
          <button type="button" class="cc-chip cc-tap" :class="{ active: catalogFilter === 'all' }" @click="catalogFilter = 'all'">
            الكل ({{ catalogCounts.all }})
          </button>
          <button type="button" class="cc-chip cc-tap" :class="{ active: catalogFilter === 'sell_stock' }" @click="catalogFilter = 'sell_stock'">
            تُباع + مخزن ({{ catalogCounts.sellStock }})
          </button>
          <button type="button" class="cc-chip cc-tap" :class="{ active: catalogFilter === 'sell_only' }" @click="catalogFilter = 'sell_only'">
            تُباع فقط ({{ catalogCounts.sellOnly }})
          </button>
          <button type="button" class="cc-chip cc-tap" :class="{ active: catalogFilter === 'stock_only' }" @click="catalogFilter = 'stock_only'">
            للمخزن فقط ({{ catalogCounts.stockOnly }})
          </button>
        </div>

        <div v-if="!filteredCatalogRows.length" class="muted" style="text-align:center; padding:16px 4px; font-size:0.84rem;">
          {{ catalogCounts.all ? 'لا توجد سلع في هذا التصنيف.' : 'لم تُضف أي سلعة بعد — اضغط «+ إضافة سلعة».' }}
        </div>

        <div
          v-for="row in filteredCatalogRows"
          :key="row.key"
          class="cc-setup-row"
          :class="{ inactive: !row.active }"
        >
          <div class="row" style="gap:8px;">
            <div style="min-width:0; flex:1;">
              <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                <strong>{{ row.name }}</strong>
                <span v-if="!row.active" class="badge badge-danger">موقوفة</span>
                <span v-else-if="row.kind === 'sell_stock'" class="badge badge-ok">
                  تُباع + مخزن • <bdi class="num-ltr">{{ formatMi(row.priceMi) }}</bdi> مي
                </span>
                <span v-else-if="row.kind === 'sell_only'" class="badge badge-info">
                  تُباع فقط • <bdi class="num-ltr">{{ formatMi(row.priceMi) }}</bdi> مي
                </span>
                <span v-else class="badge" style="background:#e5e7eb; color:#4b5563;">
                  للمخزن فقط
                </span>
              </div>
              <div class="muted" style="font-size:0.75rem; margin-top:3px;">
                <template v-if="row.kind !== 'sell_only'">
                  <template v-if="row.packSize > 1 && row.packLabel === 'قارورة'">
                    قارورة = <bdi class="num-ltr">{{ row.packSize }}</bdi> {{ row.unit }}
                  </template>
                  <template v-else-if="row.packSize > 1">
                    ستيكة / صندوق = <bdi class="num-ltr">{{ row.packSize }}</bdi> {{ row.unit }}
                  </template>
                  <template v-else>
                    بالـ {{ row.unit }}
                  </template>
                  <template v-if="role !== 'super_admin'">
                    • الرصيد: <strong class="num-ltr">{{ row.currentQty }}</strong> {{ row.unit }}
                  </template>
                </template>
                <template v-else>
                  تُحسب بالعدد فقط في المحاسبة
                </template>
              </div>
            </div>
            <div v-if="canWrite" class="row" style="gap:5px; flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-outline" @click="openEditRow(row)" :disabled="busy">تعديل</button>
              <button
                type="button"
                class="btn btn-sm"
                :class="row.active ? 'btn-warn' : 'btn-primary'"
                @click="toggleRowActive(row)"
                :disabled="busy"
              >
                {{ row.active ? 'إيقاف' : 'تفعيل' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== نافذة إضافة / تعديل سلعة (سؤالان فقط) ==================== -->
      <div v-if="itemModal.open" class="modal-backdrop" style="z-index:65;" @click.self="itemModal.open = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:10px;">
            <h3 style="margin:0;">{{ itemModal.isEdit ? 'تعديل سلعة' : 'إضافة سلعة جديدة' }}</h3>
            <button type="button" class="btn btn-sm btn-outline" @click="itemModal.open = false">إغلاق</button>
          </div>

          <form @submit.prevent="saveItemModal(false)">
            <!-- شريط اقتراحات أفقي سريع عند الإضافة الجديدة فقط -->
            <div v-if="!itemModal.isEdit" class="field" style="margin-bottom:8px;">
              <label style="font-size:0.76rem; color:var(--muted);">اختيار سريع (مرّر لليمين واليسار)</label>
              <div class="cc-preset-strip">
                <button
                  v-for="pr in QUICK_ITEM_PRESETS"
                  :key="pr.name"
                  type="button"
                  class="cc-chip cc-tap"
                  :class="{ active: itemModal.name === pr.name, exists: existingNames.has(pr.name.trim().toLowerCase()) }"
                  :disabled="existingNames.has(pr.name.trim().toLowerCase())"
                  @click="pickQuickPreset(pr)"
                >
                  <span v-if="existingNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                </button>
              </div>
            </div>

            <!-- الاسم -->
            <div class="field">
              <label>اسم السلعة أو المادة *</label>
              <input type="text" v-model.trim="itemModal.name" required maxlength="80" placeholder="مثلاً: ماء 1 لتر، ليموناضة، كرواسون، برتقال..." />
            </div>

            <!-- السؤال 1: هل تبيع هذه المادة للزبون؟ -->
            <div v-if="hasStock" class="cc-q-box">
              <span class="cc-q-label">1. هل تبيع هذه المادة للزبون؟</span>
              <div class="cc-segment" style="margin-bottom:0;">
                <button
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: itemModal.isSellable }"
                  @click="setSellable(true)"
                >
                  نعم، تُباع
                </button>
                <button
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: !itemModal.isSellable }"
                  @click="setSellable(false)"
                >
                  لا، للمخزن فقط
                </button>
              </div>
              <div v-if="!itemModal.isSellable" class="cc-q-hint">
                تدخل المخزن وفواتير الشراء فقط (مثل السكر، الحليب، البرتقال والغلة بالكغ، الفحم) ولا تظهر في مبيعات العامل.
              </div>
            </div>

            <!-- ثمن البيع (يظهر فقط إذا كانت تُباع) -->
            <div v-if="!hasStock || itemModal.isSellable" class="field">
              <label>ثمن البيع (مي) *</label>
              <div class="cc-chips" style="margin-bottom:6px;">
                <button
                  v-for="pr in QUICK_PRICES_MI"
                  :key="pr"
                  type="button"
                  class="cc-chip cc-tap num-ltr"
                  :class="{ active: inputToMi(itemModal.priceText) === pr }"
                  @click="itemModal.priceText = formatMi(pr)"
                >
                  {{ formatMi(pr) }}
                </button>
              </div>
              <div class="cc-stepper" style="width:100%;">
                <button type="button" class="cc-step-btn cc-tap ltr" @click="bumpModalPrice(-100)">-100</button>
                <input
                  type="tel"
                  inputmode="numeric"
                  :value="itemModal.priceText"
                  @input="itemModal.priceText = formatSpacedIntInput($event.target.value)"
                  required
                  class="ltr"
                  style="flex:1; text-align:center; font-weight:800;"
                  placeholder="1 500"
                />
                <button type="button" class="cc-step-btn plus cc-tap ltr" @click="bumpModalPrice(100)">+100</button>
                <button type="button" class="cc-step-btn plus cc-tap ltr" @click="bumpModalPrice(500)">+500</button>
              </div>
            </div>

            <!-- السؤال 2: هل تريد تتبّع كميتها في المخزن؟ (فقط إذا كانت تُباع) -->
            <div v-if="hasStock && itemModal.isSellable" class="cc-q-box">
              <span class="cc-q-label">2. هل تريد تتبّع كميتها في المخزن (البداية والباقي)؟</span>
              <div class="cc-segment" style="margin-bottom:0;">
                <button
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: itemModal.inStock }"
                  @click="itemModal.inStock = true"
                >
                  نعم، في المخزن
                </button>
                <button
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: !itemModal.inStock }"
                  @click="itemModal.inStock = false"
                >
                  لا، بالعدد فقط
                </button>
              </div>
              <div class="cc-q-hint">
                {{ itemModal.inStock ? 'تظهر للعامل في البداية والباقي وتدخل الفواتير (ماء، قازوز، ليموناضة حاضرة، كرواسون).' : 'لا تدخل المخزن، وتظهر بالضغط فقط في المحاسبة (عصير برتقال/غلة، شاي، شيشة، رامي).' }}
              </div>
            </div>

            <!-- طريقة الحساب في المخزن -->
            <div v-if="modalNeedsStock" class="cc-q-box">
              <span class="cc-q-label">كيف تحسبها في المخزن؟</span>
              <div class="cc-segment" :class="{ three: itemModal.isSellable }" style="margin-bottom:0;">
                <button
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: itemModal.countMode === 'unit' }"
                  @click="setCountMode('unit')"
                >
                  {{ itemModal.isSellable ? 'بالقطعة' : 'بالقطعة / كغ' }}
                </button>
                <button
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: itemModal.countMode === 'pack' }"
                  @click="setCountMode('pack')"
                >
                  بالستيكة / صندوق
                </button>
                <button
                  v-if="itemModal.isSellable"
                  type="button"
                  class="cc-seg-btn cc-tap"
                  :class="{ active: itemModal.countMode === 'bottle' }"
                  @click="setCountMode('bottle')"
                >
                  بالقارورة (كأس)
                </button>
              </div>

              <!-- إذا اختار بالستيكة / الصندوق -->
              <div v-if="itemModal.countMode === 'pack'" style="margin-top:9px;">
                <label style="display:block; font-size:0.78rem; font-weight:700; color:var(--muted); margin-bottom:5px;">
                  الستيكة / الصندوق فيها كم قطعة؟ *
                </label>
                <div class="row" style="gap:6px; flex-wrap:nowrap;">
                  <div class="cc-chips" style="margin-bottom:0; flex-wrap:nowrap;">
                    <button
                      v-for="sz in QUICK_PACK_SIZES"
                      :key="sz"
                      type="button"
                      class="cc-chip cc-tap num-ltr"
                      :class="{ active: Number(itemModal.packSize) === sz }"
                      @click="itemModal.packSize = sz"
                    >
                      {{ sz }}
                    </button>
                  </div>
                  <input
                    type="number"
                    min="2"
                    max="100000"
                    v-model.number="itemModal.packSize"
                    required
                    class="ltr"
                    style="flex:1; text-align:center; font-weight:800; background:#fff;"
                    placeholder="12"
                  />
                </div>
                <div class="cc-q-hint">
                  عند الوردية أو الفاتورة يضاف +1 ستيكة بضغطة واحدة أو بالقطعة بحرّيتك.
                </div>
              </div>

              <!-- إذا اختار بالقارورة (تُباع بالكأس — مثل عصير الليمون الحاضر 250 مل) -->
              <div v-if="itemModal.countMode === 'bottle'" style="margin-top:9px;">
                <label style="display:block; font-size:0.78rem; font-weight:700; color:var(--muted); margin-bottom:5px;">
                  القارورة تخرج كم كأس (250 مل)؟ *
                </label>
                <div class="cc-chips" style="margin-bottom:6px;">
                  <button
                    v-for="bt in QUICK_BOTTLE_CUPS"
                    :key="bt.cups"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{ active: Number(itemModal.packSize) === bt.cups }"
                    @click="itemModal.packSize = bt.cups"
                  >
                    {{ bt.label }}
                  </button>
                </div>
                <input
                  type="number"
                  min="2"
                  max="1000"
                  v-model.number="itemModal.packSize"
                  required
                  class="ltr"
                  style="text-align:center; font-weight:800; background:#fff;"
                  placeholder="6"
                />
                <div class="cc-q-hint">
                  في الفواتير والوردية يمكنك الإدخال بالقارورة أو بالكأس (مثلاً: نصف قارورة باقية = 3 كؤوس).
                </div>
              </div>
            </div>

            <div class="row" style="gap:8px; margin-top:6px;">
              <button type="submit" class="btn btn-primary" style="flex:1;" :disabled="busy || !itemModal.name">
                {{ busy ? 'جارٍ الحفظ...' : 'حفظ' }}
              </button>
              <button
                v-if="!itemModal.isEdit"
                type="button"
                class="btn btn-outline"
                style="flex:1; border-color:var(--primary); color:var(--primary-dark);"
                :disabled="busy || !itemModal.name"
                @click="saveItemModal(true)"
              >
                حفظ وإضافة أخرى
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `,
};
