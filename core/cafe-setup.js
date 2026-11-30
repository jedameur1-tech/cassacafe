// =====================================================================
// CassaCafe v1.3.3 — Unified Cafe Setup Component (Owner + Super Admin)
// 3 Clear Sections:
//   1) Coffee (Dosage, Unified/Split Pricing, Paper Cup)
//   2) Stock Items (Unified: toggle "إضافة إلى السلع المباعة" ON/OFF)
//   3) Direct Sales (No stock — tea, shisha, games, fresh juice)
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
} from "./supabase.js?v=1.3.2";
import {
  normalizeCafeWorkSettings,
  isCoffeeBeanStockItem,
  isGobeletItem,
  isLikelyCoffeeProduct,
} from "./finance.js?v=1.3.2";

const COFFEE_PRESET_TYPES = [
  { name: "إكسبراس", price_mi: 1600 },
  { name: "كابوسان", price_mi: 1800 },
  { name: "ديريكت", price_mi: 2000 },
  { name: "قهوة حليب", price_mi: 1800 },
  { name: "قهوة عربي", price_mi: 1500 },
];

const STOCK_SELLABLE_PRESETS = [
  { name: "ماء 0.5 لتر", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, price_mi: 800 },
  { name: "ماء 1 لتر", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 6, price_mi: 1000 },
  { name: "ماء 1.5 لتر", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 6, price_mi: 1500 },
  { name: "ماء غازي", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 6, price_mi: 1500 },
  { name: "كوكا كولا", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, price_mi: 2000 },
  { name: "قازوز Canette", category: "ماء ومشروبات باردة", unit: "علبة", pack_label: "صندوق", pack_size: 24, price_mi: 2000 },
  { name: "بوقة", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, price_mi: 1800 },
  { name: "فانتا / سبرايت", category: "ماء ومشروبات باردة", unit: "قارورة", pack_label: "ستيكة", pack_size: 12, price_mi: 2000 },
  { name: "عصير معلب", category: "ماء ومشروبات باردة", unit: "علبة", pack_label: "صندوق", pack_size: 12, price_mi: 1500 },
  { name: "مشروب طاقة", category: "ماء ومشروبات باردة", unit: "علبة", pack_label: "صندوق", pack_size: 24, price_mi: 3500 },
  { name: "كايك", category: "حلويات ومأكولات", unit: "قطعة", pack_label: "علبة", pack_size: 12, price_mi: 1000 },
  { name: "كرواسون", category: "حلويات ومأكولات", unit: "قطعة", pack_label: "صندوق", pack_size: 12, price_mi: 1500 },
  { name: "مرطبات", category: "حلويات ومأكولات", unit: "قطعة", pack_label: "علبة", pack_size: 12, price_mi: 1500 },
];

const STOCK_CONSUMABLE_PRESETS = [
  { name: "حليب", unit: "لتر", pack_label: "صندوق", pack_size: 6, low_threshold: 6 },
  { name: "سكر", unit: "كغ", pack_label: "كيس", pack_size: 5, low_threshold: 5 },
  { name: "شاي خام", unit: "كغ", pack_label: "كيس", pack_size: 1, low_threshold: 1 },
  { name: "شكولين", unit: "علبة", pack_label: "صندوق", pack_size: 6, low_threshold: 2 },
  { name: "معسّل شيشة", unit: "علبة", pack_label: "صندوق", pack_size: 10, low_threshold: 3 },
  { name: "فحم شيشة", unit: "كغ", pack_label: "صندوق", pack_size: 10, low_threshold: 3 },
  { name: "مناديل ومواد تنظيف", unit: "علبة", pack_label: "ربطة", pack_size: 10, low_threshold: 3 },
];

const DIRECT_PRESETS = [
  { name: "شاي أخضر", category: "قهوة ومشروبات ساخنة", unit: "كأس", price_mi: 1000 },
  { name: "شاي أحمر", category: "قهوة ومشروبات ساخنة", unit: "كأس", price_mi: 1000 },
  { name: "شاي بالنعناع", category: "قهوة ومشروبات ساخنة", unit: "كأس", price_mi: 1200 },
  { name: "شاي باللوز", category: "قهوة ومشروبات ساخنة", unit: "كأس", price_mi: 2500 },
  { name: "شاي بالبندق", category: "قهوة ومشروبات ساخنة", unit: "كأس", price_mi: 3000 },
  { name: "تيزانة", category: "قهوة ومشروبات ساخنة", unit: "كأس", price_mi: 1500 },
  { name: "عصير برتقال", category: "ماء ومشروبات باردة", unit: "كأس", price_mi: 2500 },
  { name: "ليموناضة", category: "ماء ومشروبات باردة", unit: "كأس", price_mi: 2000 },
  { name: "شيشة تفاح", category: "شيشة", unit: "رأس", price_mi: 4000 },
  { name: "شيشة نعناع", category: "شيشة", unit: "رأس", price_mi: 4000 },
  { name: "شيشة لوف", category: "شيشة", unit: "رأس", price_mi: 5000 },
  { name: "رامي", category: "ألعاب وخدمات", unit: "طرح", price_mi: 2000 },
  { name: "بلياردو", category: "ألعاب وخدمات", unit: "حصة", price_mi: 3000 },
  { name: "كريب / وافل", category: "حلويات ومأكولات", unit: "قطعة", price_mi: 4000 },
];

const QUICK_PRICES_MI = [800, 1000, 1500, 1800, 2000, 2500, 3000, 4000, 5000];
const STOCK_UNITS = ["قارورة", "علبة", "قطعة", "لتر", "كغ", "وحدة"];
const STOCK_PACK_LABELS = ["ستيكة", "صندوق", "علبة", "كيس", "كاجو", "رولو"];
const DIRECT_UNITS = ["كأس", "رأس", "طرح", "حصة", "قطعة"];
const DIRECT_CATEGORIES = [
  "قهوة ومشروبات ساخنة",
  "ماء ومشروبات باردة",
  "شيشة",
  "حلويات ومأكولات",
  "ألعاب وخدمات",
];

function injectCafeSetupStyles() {
  if (typeof document === "undefined" || document.getElementById("cc-cafe-setup-css")) return;
  const style = document.createElement("style");
  style.id = "cc-cafe-setup-css";
  style.textContent = `
    .cc-setup-tabs-3 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 7px;
      margin-bottom: 12px;
    }
    .cc-setup-tab {
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 12px;
      padding: 9px 6px;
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
    .cc-setup-tab strong { font-size: 0.82rem; display: block; line-height: 1.25; }
    .cc-setup-tab small { font-size: 0.7rem; color: var(--muted); display: block; }
    .cc-setup-tab.active small { color: var(--primary-dark); font-weight: 700; }

    .cc-setup-row {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 10px;
      margin-bottom: 8px;
    }
    .cc-setup-row.inactive { opacity: 0.56; }

    .cc-sell-toggle {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 12px;
      border-radius: 12px;
      border: 1.5px solid var(--border);
      background: #f9fafb;
      margin-bottom: 12px;
      cursor: pointer;
      user-select: none;
    }
    .cc-sell-toggle.on {
      border-color: var(--primary);
      background: var(--primary-soft);
    }
    .cc-switch-pill {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 800;
      background: #e5e7eb;
      color: var(--muted);
      flex-shrink: 0;
    }
    .cc-switch-pill.on {
      background: var(--primary);
      color: #fff;
    }

    .cc-adv-btn {
      width: 100%;
      background: var(--bg);
      border: 1px dashed var(--border);
      border-radius: 10px;
      padding: 8px 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-family: inherit;
      font-size: 0.78rem;
      color: var(--muted);
      font-weight: 700;
      margin-bottom: 10px;
      touch-action: manipulation;
    }
    .cc-adv-box {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 10px;
      margin-bottom: 10px;
    }
    .cc-chip:disabled {
      opacity: 0.52;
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
  },
  emits: ["saved", "notify", "modal-open"],
  setup(props, { emit, expose }) {
    injectCafeSetupStyles();

    const busy = ref(false);
    const hasStock = computed(() => Boolean(props.cafe?.features?.stock));
    const activeSection = ref(hasStock.value ? "coffee" : "direct");
    const stockListFilter = ref("all"); // 'all' | 'sellable' | 'consumable'

    // ==================== 1. إعدادات البنّ والقهوة والكوب الورقي ====================
    const coffeeForm = reactive({
      yieldPerKg: 80,
      pricingMode: "weight_unified", // 'weight_unified' | 'weight_split'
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
        props.products.find((p) => p.active && isLikelyCoffeeProduct(p, beanId)) ||
        null;
      coffeeForm.unifiedPriceText = unifiedProd && Number(unifiedProd.price_mi) > 0
        ? formatMi(unifiedProd.price_mi)
        : "1 600";

      let candidates = props.products.filter(
        (p) => p.active && isLikelyCoffeeProduct(p, beanId) && String(p.name || "").trim() !== "قهوة"
      );
      if (!candidates.length) {
        candidates = props.products.filter(
          (p) => isLikelyCoffeeProduct(p, beanId) && String(p.name || "").trim() !== "قهوة"
        );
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
    };

    const addBlankCoffeeType = () => {
      coffeeForm.coffeeTypes.push({ id: null, name: "", priceText: "" });
    };

    const removeCoffeeType = (idx) => {
      if (coffeeForm.coffeeTypes.length <= 1) return;
      coffeeForm.coffeeTypes.splice(idx, 1);
      if (coffeeForm.baseIndex >= coffeeForm.coffeeTypes.length) {
        coffeeForm.baseIndex = 0;
      } else if (idx < coffeeForm.baseIndex) {
        coffeeForm.baseIndex -= 1;
      }
    };

    const saveCoffeeSettings = async () => {
      if (!props.cafe?.id || !props.canWrite) return;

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
        const invalidPrice = cleanedTypes.find((t) => t.priceMi <= 0);
        if (invalidPrice) {
          return emit("notify", { text: `أدخل ثمناً صحيحاً لـ «${invalidPrice.name}».`, type: "err" });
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

        const toDeactivate = props.products.filter(
          (p) =>
            p.active &&
            !keptProductIds.has(p.id) &&
            isLikelyCoffeeProduct(p, beanStock.id)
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
          if (gobProd && gobProd.active) {
            const { error: gpOffErr } = await supabase
              .from("products")
              .update({ active: false, updated_at: nowIso })
              .eq("id", gobProd.id)
              .eq("cafe_id", cid);
            if (gpOffErr) throw gpOffErr;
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

        emit("notify", { text: "تم حفظ إعدادات القهوة بنجاح.", type: "ok" });
        emit("saved");
      } catch (e) {
        emit("notify", { text: translateError(e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    // ==================== 2. سلع المخزون (بيع + استهلاك في مكان واحد) ====================
    const stockById = computed(() => new Map(props.stockItems.map((st) => [st.id, st])));
    const beanStockId = computed(() => findBeanStock()?.id || "");

    const isCoffeeSectionProduct = (p) => {
      if (!hasStock.value) return false;
      return isGobeletItem(p) || isLikelyCoffeeProduct(p, beanStockId.value);
    };

    const stockRows = computed(() => {
      if (!hasStock.value) return [];
      const rows = [];
      for (const st of props.stockItems) {
        if (st.id === beanStockId.value || isCoffeeBeanStockItem(st) || isGobeletItem(st)) continue;
        const activeProd = props.products.find(
          (p) => p.active && p.stock_item_id === st.id && Number(p.stock_deduct_qty || 0) > 0
        ) || null;
        const anyProd = activeProd || props.products.find((p) => p.stock_item_id === st.id) || null;
        rows.push({
          stockItem: st,
          activeProduct: activeProd,
          anyProduct: anyProd,
          isSellable: Boolean(activeProd),
        });
      }
      return rows;
    });

    const filteredStockRows = computed(() => {
      if (stockListFilter.value === "sellable") return stockRows.value.filter((r) => r.isSellable);
      if (stockListFilter.value === "consumable") return stockRows.value.filter((r) => !r.isSellable);
      return stockRows.value;
    });

    const stockSellableCount = computed(() => stockRows.value.filter((r) => r.isSellable).length);
    const stockConsumableCount = computed(() => stockRows.value.filter((r) => !r.isSellable).length);

    // ==================== 3. سلع بدون مخزون (بيع فقط) ====================
    const directProducts = computed(() => {
      if (!hasStock.value) return [...props.products];
      return props.products.filter((p) => {
        if (isCoffeeSectionProduct(p)) return false;
        if (p.stock_item_id && stockById.value.has(p.stock_item_id)) return false;
        return true;
      });
    });

    const existingStockNames = computed(() =>
      new Set(props.stockItems.map((st) => String(st.name || "").trim().toLowerCase()))
    );
    const existingProductNames = computed(() =>
      new Set(props.products.map((p) => String(p.name || "").trim().toLowerCase()))
    );

    // ==================== نافذة الإضافة / التعديل المبسّطة ====================
    const itemModal = reactive({
      open: false,
      mode: "stock", // 'stock' | 'direct'
      stockId: null,
      productId: null,
      name: "",
      isSellable: true,
      moveToStock: false,
      priceText: "",
      category: "ماء ومشروبات باردة",
      unit: "قارورة",
      packLabel: "ستيكة",
      packSize: 12,
      lowThreshold: 12,
      openingQty: 0,
      showAdvanced: false,
    });

    const openStockModal = (row = null) => {
      if (!props.canWrite) return;
      itemModal.open = true;
      itemModal.mode = "stock";
      itemModal.moveToStock = false;
      itemModal.showAdvanced = false;
      itemModal.openingQty = 0;

      if (row) {
        const st = row.stockItem;
        const p = row.anyProduct;
        itemModal.stockId = st.id;
        itemModal.productId = p?.id || null;
        itemModal.name = st.name || "";
        itemModal.isSellable = row.isSellable;
        itemModal.priceText = p && Number(p.price_mi) > 0 ? formatMi(p.price_mi) : "";
        itemModal.category = p?.category || "ماء ومشروبات باردة";
        itemModal.unit = st.unit || "قارورة";
        itemModal.packLabel = st.pack_label || "ستيكة";
        itemModal.packSize = Number(st.pack_size || 12);
        itemModal.lowThreshold = Number(st.low_threshold || 0);
      } else {
        itemModal.stockId = null;
        itemModal.productId = null;
        itemModal.name = "";
        itemModal.isSellable = true;
        itemModal.priceText = "";
        itemModal.category = "ماء ومشروبات باردة";
        itemModal.unit = "قارورة";
        itemModal.packLabel = "ستيكة";
        itemModal.packSize = 12;
        itemModal.lowThreshold = 12;
      }

      emit("modal-open");
    };

    const openDirectModal = (p = null) => {
      if (!props.canWrite) return;
      itemModal.open = true;
      itemModal.mode = "direct";
      itemModal.stockId = null;
      itemModal.isSellable = true;
      itemModal.moveToStock = false;
      itemModal.showAdvanced = false;
      itemModal.openingQty = 0;

      if (p) {
        itemModal.productId = p.id;
        itemModal.name = p.name || "";
        itemModal.priceText = formatMi(p.price_mi || 0);
        itemModal.category = p.category || "قهوة ومشروبات ساخنة";
        itemModal.unit = p.sale_unit || "كأس";
        const matchedPreset = STOCK_SELLABLE_PRESETS.find(
          (pr) => pr.name.trim().toLowerCase() === String(p.name || "").trim().toLowerCase()
        );
        itemModal.packLabel = matchedPreset?.pack_label || "صندوق";
        itemModal.packSize = matchedPreset?.pack_size || 12;
        itemModal.lowThreshold = matchedPreset?.pack_size || 12;
      } else {
        itemModal.productId = null;
        itemModal.name = "";
        itemModal.priceText = "";
        itemModal.category = "قهوة ومشروبات ساخنة";
        itemModal.unit = "كأس";
        itemModal.packLabel = "صندوق";
        itemModal.packSize = 12;
        itemModal.lowThreshold = 12;
      }

      emit("modal-open");
    };

    const pickStockPreset = (preset, sellable) => {
      if (existingStockNames.value.has(preset.name.trim().toLowerCase())) return;
      itemModal.name = preset.name;
      itemModal.isSellable = Boolean(sellable);
      itemModal.category = preset.category || "ماء ومشروبات باردة";
      itemModal.unit = preset.unit || "قارورة";
      itemModal.packLabel = preset.pack_label || "صندوق";
      itemModal.packSize = preset.pack_size || 12;
      itemModal.lowThreshold = preset.low_threshold ?? preset.pack_size ?? 6;
      itemModal.priceText = sellable && preset.price_mi ? formatMi(preset.price_mi) : "";
    };

    const pickDirectPreset = (preset) => {
      if (existingProductNames.value.has(preset.name.trim().toLowerCase())) return;
      itemModal.name = preset.name;
      itemModal.category = preset.category || "قهوة ومشروبات ساخنة";
      itemModal.unit = preset.unit || "كأس";
      itemModal.priceText = preset.price_mi ? formatMi(preset.price_mi) : "";
    };

    const bumpModalPrice = (delta) => {
      const next = Math.max(0, inputToMi(itemModal.priceText) + delta);
      itemModal.priceText = next > 0 ? formatMi(next) : "";
    };

    const saveItemModal = async (keepOpen = false) => {
      if (!props.cafe?.id || !props.canWrite) return;
      const cleanName = String(itemModal.name || "").trim();
      if (!cleanName) return emit("notify", { text: "اكتب اسم المادة أولاً.", type: "err" });

      const cid = props.cafe.id;
      const nowIso = new Date().toISOString();
      const unitClean = String(itemModal.unit || "وحدة").trim() || "وحدة";
      const packLabelClean = String(itemModal.packLabel || unitClean).trim() || unitClean;
      const packSizeNum = Math.max(1, Math.min(100000, Math.round(Number(itemModal.packSize || 1))));
      const lowThreshNum = Math.max(0, Math.min(1000000, Math.round(Number(itemModal.lowThreshold || 0))));
      const openingNum = Math.max(0, Math.min(1000000, Math.round(Number(itemModal.openingQty || 0))));
      const lowerName = cleanName.toLowerCase();

      if (itemModal.mode === "stock") {
        if (!itemModal.stockId && existingStockNames.value.has(lowerName)) {
          return emit("notify", { text: "هذه المادة موجودة بالفعل في المخزون.", type: "err" });
        }
        if (itemModal.isSellable && inputToMi(itemModal.priceText) <= 0) {
          return emit("notify", { text: "أدخل ثمن البيع بالمليم أكبر من صفر.", type: "err" });
        }

        busy.value = true;
        try {
          let stockId = itemModal.stockId;
          if (stockId) {
            const { error: stErr } = await supabase
              .from("stock_items")
              .update({
                name: cleanName,
                unit: unitClean,
                pack_label: packLabelClean,
                pack_size: packSizeNum,
                low_threshold: lowThreshNum,
                updated_at: nowIso,
              })
              .eq("id", stockId)
              .eq("cafe_id", cid);
            if (stErr) throw stErr;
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
                current_qty: openingNum,
                active: true,
                updated_at: nowIso,
              })
              .select()
              .single();
            if (stInsErr) throw stInsErr;
            stockId = newStock.id;
          }

          let targetProduct = itemModal.productId
            ? props.products.find((p) => p.id === itemModal.productId) || null
            : null;
          if (!targetProduct) {
            targetProduct = props.products.find(
              (p) =>
                p.stock_item_id === stockId ||
                (!p.stock_item_id && String(p.name || "").trim().toLowerCase() === lowerName)
            ) || null;
          }

          if (itemModal.isSellable) {
            const priceMi = inputToMi(itemModal.priceText);
            const prodPayload = {
              name: cleanName,
              category: itemModal.category || "ماء ومشروبات باردة",
              price_mi: priceMi,
              sale_unit: unitClean,
              stock_item_id: stockId,
              stock_deduct_qty: 1,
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
          } else if (targetProduct && targetProduct.active) {
            // إخفاؤها من شاشة المبيعات مع إبقاء الربط لتفادي أي تكرار مستقبلاً
            const { error: pOffErr } = await supabase
              .from("products")
              .update({
                active: false,
                updated_at: new Date(Date.now() - 5000).toISOString(),
              })
              .eq("id", targetProduct.id)
              .eq("cafe_id", cid);
            if (pOffErr) throw pOffErr;
          }

          const isEdit = Boolean(itemModal.stockId);
          if (keepOpen === true && !isEdit) {
            emit("notify", { text: `تمت إضافة «${cleanName}» — اختر المادة التالية.`, type: "ok" });
            itemModal.name = "";
            itemModal.priceText = "";
            itemModal.openingQty = 0;
            itemModal.showAdvanced = false;
          } else {
            itemModal.open = false;
            emit("notify", { text: isEdit ? "تم حفظ التعديل بنجاح." : `تمت إضافة «${cleanName}» بنجاح.`, type: "ok" });
          }
          emit("saved");
        } catch (e) {
          emit("notify", { text: translateError(e), type: "err" });
        } finally {
          busy.value = false;
        }
        return;
      }

      // وضع: سلع بدون مخزون (مع خيار التحويل للمخزون عند التعديل)
      const priceMi = inputToMi(itemModal.priceText);
      if (priceMi <= 0) {
        return emit("notify", { text: "أدخل ثمن البيع بالمليم أكبر من صفر.", type: "err" });
      }
      if (!itemModal.productId && existingProductNames.value.has(lowerName)) {
        return emit("notify", { text: "هذه السلعة موجودة بالفعل.", type: "err" });
      }

      busy.value = true;
      try {
        let linkedStockId = null;
        if (hasStock.value && itemModal.productId && itemModal.moveToStock) {
          const reusableStock = props.stockItems.find(
            (st) =>
              !isCoffeeBeanStockItem(st) &&
              !isGobeletItem(st) &&
              String(st.name || "").trim().toLowerCase() === lowerName
          );
          if (reusableStock) {
            const { error: stUpdErr } = await supabase
              .from("stock_items")
              .update({
                unit: unitClean,
                pack_label: packLabelClean,
                pack_size: packSizeNum,
                low_threshold: lowThreshNum,
                active: true,
                updated_at: nowIso,
              })
              .eq("id", reusableStock.id)
              .eq("cafe_id", cid);
            if (stUpdErr) throw stUpdErr;
            linkedStockId = reusableStock.id;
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
                current_qty: openingNum,
                active: true,
                updated_at: nowIso,
              })
              .select()
              .single();
            if (stInsErr) throw stInsErr;
            linkedStockId = newStock.id;
          }
        }

        const prodPayload = {
          name: cleanName,
          category: itemModal.category || "قهوة ومشروبات ساخنة",
          price_mi: priceMi,
          sale_unit: unitClean,
          stock_item_id: linkedStockId,
          stock_deduct_qty: linkedStockId ? 1 : 0,
          updated_at: nowIso,
        };

        if (itemModal.productId) {
          const { error: pErr } = await supabase
            .from("products")
            .update(prodPayload)
            .eq("id", itemModal.productId)
            .eq("cafe_id", cid);
          if (pErr) throw pErr;
        } else {
          const { error: pInsErr } = await supabase
            .from("products")
            .insert({ ...prodPayload, cafe_id: cid, active: true });
          if (pInsErr) throw pInsErr;
        }

        const isEdit = Boolean(itemModal.productId);
        if (keepOpen === true && !isEdit) {
          emit("notify", { text: `تمت إضافة «${cleanName}» — اختر السلعة التالية.`, type: "ok" });
          itemModal.name = "";
          itemModal.priceText = "";
          itemModal.showAdvanced = false;
        } else {
          itemModal.open = false;
          emit("notify", {
            text: linkedStockId
              ? `تم نقل «${cleanName}» إلى سلع المخزون بنجاح.`
              : (isEdit ? "تم حفظ التعديل بنجاح." : `تمت إضافة «${cleanName}» بنجاح.`),
            type: "ok",
          });
        }
        emit("saved");
      } catch (e) {
        emit("notify", { text: translateError(e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    const toggleStockRowActive = async (row) => {
      if (!props.canWrite) return;
      const st = row.stockItem;
      const nextActive = !st.active;
      const nowIso = new Date().toISOString();
      const cid = props.cafe.id;

      busy.value = true;
      try {
        const { error: sErr } = await supabase
          .from("stock_items")
          .update({ active: nextActive, updated_at: nowIso })
          .eq("id", st.id)
          .eq("cafe_id", cid);
        if (sErr) throw sErr;

        if (!nextActive && row.activeProduct) {
          const { error: pErr } = await supabase
            .from("products")
            .update({ active: false, updated_at: nowIso })
            .eq("id", row.activeProduct.id)
            .eq("cafe_id", cid);
          if (pErr) throw pErr;
        } else if (nextActive && row.anyProduct && !row.anyProduct.active) {
          const stMs = Date.parse(st.updated_at || 0);
          const prMs = Date.parse(row.anyProduct.updated_at || 0);
          if (Number.isFinite(stMs) && Number.isFinite(prMs) && Math.abs(stMs - prMs) < 3000) {
            const { error: pErr } = await supabase
              .from("products")
              .update({ active: true, updated_at: nowIso })
              .eq("id", row.anyProduct.id)
              .eq("cafe_id", cid);
            if (pErr) throw pErr;
          }
        }

        emit("notify", { text: nextActive ? "تم تفعيل المادة." : "تم إيقاف المادة.", type: "ok" });
        emit("saved");
      } catch (e) {
        emit("notify", { text: translateError(e), type: "err" });
      } finally {
        busy.value = false;
      }
    };

    const toggleDirectActive = async (p) => {
      if (!props.canWrite) return;
      const nextActive = !p.active;
      busy.value = true;
      try {
        const { error } = await supabase
          .from("products")
          .update({ active: nextActive, updated_at: new Date().toISOString() })
          .eq("id", p.id)
          .eq("cafe_id", props.cafe.id);
        if (error) throw error;
        emit("notify", { text: nextActive ? "تم تفعيل السلعة." : "تم إيقاف السلعة.", type: "ok" });
        emit("saved");
      } catch (e) {
        emit("notify", { text: translateError(e), type: "err" });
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

    watch(
      () => [props.cafe?.id, props.cafe?.settings, props.products, props.stockItems],
      () => {
        if (!hasStock.value) activeSection.value = "direct";
        syncCoffeeFromProps();
      }
    );

    onMounted(() => {
      if (!hasStock.value) activeSection.value = "direct";
      syncCoffeeFromProps();
    });

    return {
      COFFEE_PRESET_TYPES,
      STOCK_SELLABLE_PRESETS,
      STOCK_CONSUMABLE_PRESETS,
      DIRECT_PRESETS,
      QUICK_PRICES_MI,
      STOCK_UNITS,
      STOCK_PACK_LABELS,
      DIRECT_UNITS,
      DIRECT_CATEGORIES,
      busy,
      hasStock,
      activeSection,
      stockListFilter,
      coffeeForm,
      gramsPerCup,
      stockRows,
      filteredStockRows,
      stockSellableCount,
      stockConsumableCount,
      directProducts,
      existingStockNames,
      existingProductNames,
      itemModal,
      formatMi,
      inputToMi,
      formatSpacedIntInput,
      addPresetCoffeeType,
      addBlankCoffeeType,
      removeCoffeeType,
      saveCoffeeSettings,
      openStockModal,
      openDirectModal,
      pickStockPreset,
      pickDirectPreset,
      bumpModalPrice,
      saveItemModal,
      toggleStockRowActive,
      toggleDirectActive,
    };
  },
  template: `
    <div>
      <!-- 3 أقسام واضحة فقط -->
      <div v-if="hasStock" class="cc-setup-tabs-3">
        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'coffee' }"
          @click="activeSection = 'coffee'"
        >
          <strong>1. ☕ القهوة</strong>
          <small>دوزة <bdi class="num-ltr">{{ coffeeForm.yieldPerKg }}</bdi></small>
        </button>

        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'stock' }"
          @click="activeSection = 'stock'"
        >
          <strong>2. 📦 المخزون</strong>
          <small><bdi class="num-ltr">{{ stockRows.length }}</bdi> مادة</small>
        </button>

        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'direct' }"
          @click="activeSection = 'direct'"
        >
          <strong>3. 🍵 بدون مخزون</strong>
          <small><bdi class="num-ltr">{{ directProducts.length }}</bdi> سلعة</small>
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
                @click="coffeeForm.yieldPerKg = y"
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
                @click="coffeeForm.pricingMode = 'weight_unified'"
              >
                نفس الثمن للكل
              </button>
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: coffeeForm.pricingMode === 'weight_split' }"
                :disabled="!canWrite"
                @click="coffeeForm.pricingMode = 'weight_split'"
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
                  @click="coffeeForm.unifiedPriceText = formatMi(pr)"
                >
                  {{ formatMi(pr) }}
                </button>
              </div>
              <input
                type="tel"
                inputmode="numeric"
                :value="coffeeForm.unifiedPriceText"
                @input="coffeeForm.unifiedPriceText = formatSpacedIntInput($event.target.value)"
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
                    :disabled="!canWrite"
                    maxlength="50"
                    placeholder="اسم النوع (مثلاً: إكسبراس)"
                    style="flex:1.4; padding:6px 8px; font-size:0.86rem;"
                  />
                  <input
                    type="tel"
                    inputmode="numeric"
                    :value="row.priceText"
                    @input="row.priceText = formatSpacedIntInput($event.target.value)"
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
                  @click="coffeeForm.baseIndex = idx"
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
                @click="coffeeForm.gobeletEnabled = false"
              >
                لا يُحسب
              </button>
              <button
                type="button"
                class="cc-seg-btn cc-tap"
                :class="{ active: coffeeForm.gobeletEnabled }"
                :disabled="!canWrite"
                @click="coffeeForm.gobeletEnabled = true"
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
                  @click="coffeeForm.gobeletPriceText = formatMi(pr)"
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
                    @input="coffeeForm.gobeletPriceText = formatSpacedIntInput($event.target.value)"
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

      <!-- ==================== 2. سلع المخزون (تُباع أو استهلاك فقط) ==================== -->
      <div v-if="hasStock && activeSection === 'stock'" class="card">
        <div class="row" style="margin-bottom:8px;">
          <div>
            <h3 style="margin:0;">📦 سلع المخزون</h3>
            <div class="muted" style="font-size:0.77rem;">
              أضف كل مادة تدخل المخزن، وحدّد إن كانت تُباع للزبائن أم للاستهلاك فقط.
            </div>
          </div>
          <button v-if="canWrite" type="button" class="btn btn-sm btn-primary" @click="openStockModal(null)">
            + إضافة
          </button>
        </div>

        <div v-if="stockRows.length" class="cc-chips" style="margin-bottom:10px;">
          <button type="button" class="cc-chip cc-tap" :class="{ active: stockListFilter === 'all' }" @click="stockListFilter = 'all'">
            الكل ({{ stockRows.length }})
          </button>
          <button type="button" class="cc-chip cc-tap" :class="{ active: stockListFilter === 'sellable' }" @click="stockListFilter = 'sellable'">
            تُباع ({{ stockSellableCount }})
          </button>
          <button type="button" class="cc-chip cc-tap" :class="{ active: stockListFilter === 'consumable' }" @click="stockListFilter = 'consumable'">
            مخزون فقط ({{ stockConsumableCount }})
          </button>
        </div>

        <div v-if="!filteredStockRows.length" class="muted" style="text-align:center; padding:14px 4px; font-size:0.84rem;">
          {{ stockRows.length ? 'لا توجد مواد في هذا التصنيف.' : 'لا توجد مواد مضافة للمخزون بعد (ماء، قازوز، سكر، حليب...).' }}
        </div>

        <div
          v-for="row in filteredStockRows"
          :key="row.stockItem.id"
          class="cc-setup-row"
          :class="{ inactive: !row.stockItem.active }"
        >
          <div class="row" style="gap:8px;">
            <div style="min-width:0; flex:1;">
              <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                <strong>{{ row.stockItem.name }}</strong>
                <span v-if="!row.stockItem.active" class="badge badge-danger">موقوفة</span>
                <span v-else-if="row.isSellable" class="badge badge-ok">
                  تُباع • <bdi class="num-ltr">{{ formatMi(row.activeProduct.price_mi) }}</bdi> مي
                </span>
                <span v-else class="badge" style="background:#e5e7eb; color:#4b5563;">مخزون فقط</span>
              </div>
              <div class="muted" style="font-size:0.75rem; margin-top:3px;">
                {{ row.stockItem.pack_label || row.stockItem.unit }} = <bdi class="num-ltr">{{ row.stockItem.pack_size }}</bdi> {{ row.stockItem.unit }}
                • الرصيد: <strong class="num-ltr">{{ row.stockItem.current_qty }}</strong>
              </div>
            </div>
            <div v-if="canWrite" class="row" style="gap:5px; flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-outline" @click="openStockModal(row)" :disabled="busy">تعديل</button>
              <button
                type="button"
                class="btn btn-sm"
                :class="row.stockItem.active ? 'btn-warn' : 'btn-primary'"
                @click="toggleStockRowActive(row)"
                :disabled="busy"
              >
                {{ row.stockItem.active ? 'إيقاف' : 'تفعيل' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== 3. سلع بدون مخزون (بيع فقط) ==================== -->
      <div v-if="!hasStock || activeSection === 'direct'" class="card">
        <div class="row" style="margin-bottom:8px;">
          <div>
            <h3 style="margin:0;">{{ hasStock ? '🍵 سلع بدون مخزون' : '☕ السلع والأسعار' }}</h3>
            <div class="muted" style="font-size:0.77rem;">
              {{ hasStock ? 'مشروبات وخدمات تُحسب بالعدد فقط عند العامل (شاي، شيشة، رامي...).' : 'قائمة السلع وأسعار البيع في المقهى.' }}
            </div>
          </div>
          <button v-if="canWrite" type="button" class="btn btn-sm btn-primary" @click="openDirectModal(null)">
            + إضافة
          </button>
        </div>

        <div v-if="!directProducts.length" class="muted" style="text-align:center; padding:14px 4px; font-size:0.84rem;">
          لا توجد أصناف مضافة هنا بعد.
        </div>

        <div
          v-for="p in directProducts"
          :key="p.id"
          class="cc-setup-row"
          :class="{ inactive: !p.active }"
        >
          <div class="row" style="gap:8px;">
            <div style="min-width:0; flex:1;">
              <strong>{{ p.name }}</strong>
              <span v-if="!p.active" class="badge badge-danger" style="margin-right:4px;">موقوفة</span>
              <div class="muted" style="font-size:0.76rem; margin-top:2px;">
                <strong style="color:var(--primary-dark);"><bdi class="num-ltr">{{ formatMi(p.price_mi) }}</bdi> مي</strong> / {{ p.sale_unit || 'وحدة' }}
                <span v-if="p.category"> • {{ p.category }}</span>
              </div>
            </div>
            <div v-if="canWrite" class="row" style="gap:5px; flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-outline" @click="openDirectModal(p)" :disabled="busy">تعديل</button>
              <button
                type="button"
                class="btn btn-sm"
                :class="p.active ? 'btn-warn' : 'btn-primary'"
                @click="toggleDirectActive(p)"
                :disabled="busy"
              >
                {{ p.active ? 'إيقاف' : 'تفعيل' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== نافذة الإضافة / التعديل المبسّطة ==================== -->
      <div v-if="itemModal.open" class="modal-backdrop" style="z-index:65;" @click.self="itemModal.open = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:10px;">
            <h3 style="margin:0;">
              <template v-if="itemModal.mode === 'stock'">
                {{ itemModal.stockId ? 'تعديل مادة مخزون' : 'إضافة مادة للمخزون' }}
              </template>
              <template v-else>
                {{ itemModal.productId ? 'تعديل سلعة' : 'إضافة سلعة بدون مخزون' }}
              </template>
            </h3>
            <button type="button" class="btn btn-sm btn-outline" @click="itemModal.open = false">إغلاق</button>
          </div>

          <form @submit.prevent="saveItemModal(false)">
            <!-- اختيارات سريعة عند الإضافة الجديدة فقط -->
            <template v-if="itemModal.mode === 'stock' && !itemModal.stockId">
              <div class="field" style="margin-bottom:8px;">
                <label>بضائع تُباع بالجرد (تُفعَّل للبيع تلقائياً)</label>
                <div class="cc-chips" style="margin-bottom:0;">
                  <button
                    v-for="pr in STOCK_SELLABLE_PRESETS"
                    :key="pr.name"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{
                      active: itemModal.name === pr.name,
                      exists: existingStockNames.has(pr.name.trim().toLowerCase())
                    }"
                    :disabled="existingStockNames.has(pr.name.trim().toLowerCase())"
                    @click="pickStockPreset(pr, true)"
                  >
                    <span v-if="existingStockNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                  </button>
                </div>
              </div>

              <div class="field" style="margin-bottom:10px;">
                <label>مواد استهلاك فقط (للمخزون والفواتير فقط)</label>
                <div class="cc-chips" style="margin-bottom:0;">
                  <button
                    v-for="pr in STOCK_CONSUMABLE_PRESETS"
                    :key="pr.name"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{
                      active: itemModal.name === pr.name,
                      exists: existingStockNames.has(pr.name.trim().toLowerCase())
                    }"
                    :disabled="existingStockNames.has(pr.name.trim().toLowerCase())"
                    @click="pickStockPreset(pr, false)"
                  >
                    <span v-if="existingStockNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                  </button>
                </div>
              </div>
            </template>

            <div v-if="itemModal.mode === 'direct' && !itemModal.productId" class="field">
              <label>اختيار سريع (أو اكتب الاسم مباشرة)</label>
              <div class="cc-chips" style="margin-bottom:0;">
                <button
                  v-for="pr in DIRECT_PRESETS"
                  :key="pr.name"
                  type="button"
                  class="cc-chip cc-tap"
                  :class="{
                    active: itemModal.name === pr.name,
                    exists: existingProductNames.has(pr.name.trim().toLowerCase())
                  }"
                  :disabled="existingProductNames.has(pr.name.trim().toLowerCase())"
                  @click="pickDirectPreset(pr)"
                >
                  <span v-if="existingProductNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                </button>
              </div>
            </div>

            <!-- الخانة 1: الاسم -->
            <div class="field">
              <label>الاسم *</label>
              <input type="text" v-model.trim="itemModal.name" required maxlength="80" placeholder="اكتب اسم المادة..." />
            </div>

            <!-- مفتاح التفعيل في المخزون: إضافة إلى السلع المباعة -->
            <div
              v-if="itemModal.mode === 'stock'"
              class="cc-sell-toggle cc-tap"
              :class="{ on: itemModal.isSellable }"
              @click="itemModal.isSellable = !itemModal.isSellable"
            >
              <div>
                <strong style="font-size:0.88rem;">إضافة إلى السلع المباعة</strong>
                <div class="muted" style="font-size:0.74rem; margin-top:2px;">
                  {{ itemModal.isSellable ? 'تظهر في شاشة العامل (المستلم ← الباقي)' : 'تبقى في المخزون وفواتير الشراء فقط' }}
                </div>
              </div>
              <span class="cc-switch-pill" :class="{ on: itemModal.isSellable }">
                {{ itemModal.isSellable ? 'مفعّل' : 'مطفأ' }}
              </span>
            </div>

            <!-- الخانة 2: ثمن البيع (تظهر فقط إن كانت المادة تُباع) -->
            <div v-if="itemModal.mode === 'direct' || itemModal.isSellable" class="field">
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

            <!-- خيار نقل سلعة من "بدون مخزون" إلى "المخزون" عند التعديل -->
            <div
              v-if="hasStock && itemModal.mode === 'direct' && itemModal.productId"
              class="cc-sell-toggle cc-tap"
              :class="{ on: itemModal.moveToStock }"
              @click="itemModal.moveToStock = !itemModal.moveToStock"
            >
              <div>
                <strong style="font-size:0.86rem;">نقل إلى سلع المخزون (جرد)</strong>
                <div class="muted" style="font-size:0.73rem; margin-top:2px;">
                  فعّلها إذا كانت هذه السلعة تُشترى وتُجرد بالمستلم والباقي
                </div>
              </div>
              <span class="cc-switch-pill" :class="{ on: itemModal.moveToStock }">
                {{ itemModal.moveToStock ? 'نعم' : 'لا' }}
              </span>
            </div>

            <!-- إعدادات العبوة والوحدة (مطوية تلقائياً لتفادي الازدحام) -->
            <button
              type="button"
              class="cc-adv-btn cc-tap"
              @click="itemModal.showAdvanced = !itemModal.showAdvanced"
            >
              <span>
                <template v-if="itemModal.mode === 'stock' || itemModal.moveToStock">
                  ⚙️ العبوة: {{ itemModal.packLabel }} = <bdi class="num-ltr">{{ itemModal.packSize }}</bdi> {{ itemModal.unit }}
                </template>
                <template v-else>
                  ⚙️ الوحدة: {{ itemModal.unit }} • {{ itemModal.category }}
                </template>
              </span>
              <span>{{ itemModal.showAdvanced ? 'إخفاء ▲' : 'تعديل ▼' }}</span>
            </button>

            <div v-if="itemModal.showAdvanced" class="cc-adv-box">
              <div v-if="itemModal.mode === 'direct' && !itemModal.moveToStock" class="field">
                <label>الصنف</label>
                <div class="cc-chips" style="margin-bottom:0;">
                  <button
                    v-for="cat in DIRECT_CATEGORIES"
                    :key="cat"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{ active: itemModal.category === cat }"
                    @click="itemModal.category = cat"
                  >
                    {{ cat }}
                  </button>
                </div>
              </div>

              <div class="field">
                <label>{{ (itemModal.mode === 'direct' && !itemModal.moveToStock) ? 'وحدة البيع' : 'الوحدة الأساسية' }}</label>
                <div class="cc-chips" style="margin-bottom:6px;">
                  <button
                    v-for="u in ((itemModal.mode === 'direct' && !itemModal.moveToStock) ? DIRECT_UNITS : STOCK_UNITS)"
                    :key="u"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{ active: itemModal.unit === u }"
                    @click="itemModal.unit = u"
                  >
                    {{ u }}
                  </button>
                </div>
                <input type="text" v-model.trim="itemModal.unit" required maxlength="30" />
              </div>

              <template v-if="itemModal.mode === 'stock' || itemModal.moveToStock">
                <div class="grid-2">
                  <div class="field">
                    <label>العبوة عند الشراء</label>
                    <div class="cc-chips" style="margin-bottom:4px;">
                      <button
                        v-for="pl in STOCK_PACK_LABELS"
                        :key="pl"
                        type="button"
                        class="cc-chip cc-tap"
                        style="padding:3px 7px; font-size:0.74rem;"
                        :class="{ active: itemModal.packLabel === pl }"
                        @click="itemModal.packLabel = pl"
                      >
                        {{ pl }}
                      </button>
                    </div>
                    <input type="text" v-model.trim="itemModal.packLabel" maxlength="30" />
                  </div>
                  <div class="field">
                    <label>العدد في العبوة *</label>
                    <input type="number" min="1" max="100000" v-model.number="itemModal.packSize" required class="ltr" />
                  </div>
                </div>

                <div class="grid-2" style="margin-bottom:0;">
                  <div class="field" style="margin-bottom:0;">
                    <label>حد التنبيه للنقص</label>
                    <input type="number" min="0" max="1000000" v-model.number="itemModal.lowThreshold" class="ltr" />
                  </div>
                  <div v-if="!itemModal.stockId" class="field" style="margin-bottom:0;">
                    <label>الرصيد الحالي (اختياري)</label>
                    <input type="number" min="0" max="1000000" v-model.number="itemModal.openingQty" class="ltr" />
                  </div>
                </div>
              </template>
            </div>

            <div class="row" style="gap:8px; margin-top:6px;">
              <button type="submit" class="btn btn-primary" style="flex:1;" :disabled="busy || !itemModal.name">
                {{ busy ? 'جارٍ الحفظ...' : 'حفظ' }}
              </button>
              <button
                v-if="!itemModal.stockId && !itemModal.productId"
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
