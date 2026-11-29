// =====================================================================
// CassaCafe v1.3.2 — Unified Cafe Setup Component (Owner + Super Admin)
// 4 Clear Streams:
//   1) Coffee (Dosage, Pricing Unified/Split, Paper Cup)
//   2) Counted Sales (Product + Stock linked 1:1 automatically)
//   3) Direct Sales (No stock — tea, shisha, games, fresh juice)
//   4) Consumables (Stock & purchase invoices only — milk, sugar, coal)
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

const COUNTED_PRESETS = [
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

const CONSUMABLE_PRESETS = [
  { name: "حليب", unit: "لتر", pack_label: "صندوق", pack_size: 6, low_threshold: 6 },
  { name: "سكر", unit: "كغ", pack_label: "كيس", pack_size: 5, low_threshold: 5 },
  { name: "شاي خام", unit: "كغ", pack_label: "كيس", pack_size: 1, low_threshold: 1 },
  { name: "شكولين", unit: "علبة", pack_label: "صندوق", pack_size: 6, low_threshold: 2 },
  { name: "معسّل شيشة", unit: "علبة", pack_label: "صندوق", pack_size: 10, low_threshold: 3 },
  { name: "فحم شيشة", unit: "كغ", pack_label: "صندوق", pack_size: 10, low_threshold: 3 },
  { name: "مناديل ومواد تنظيف", unit: "علبة", pack_label: "ربطة", pack_size: 10, low_threshold: 3 },
];

const QUICK_PRICES_MI = [800, 1000, 1500, 1800, 2000, 2500, 3000, 4000, 5000];
const COUNTED_UNITS = ["قارورة", "علبة", "قطعة", "وحدة"];
const COUNTED_PACK_LABELS = ["ستيكة", "صندوق", "علبة", "كاجو", "رولو"];
const DIRECT_UNITS = ["كأس", "رأس", "طرح", "حصة", "قطعة"];
const DIRECT_CATEGORIES = [
  "قهوة ومشروبات ساخنة",
  "ماء ومشروبات باردة",
  "شيشة",
  "حلويات ومأكولات",
  "ألعاب وخدمات",
];
const CONSUMABLE_UNITS = ["لتر", "كغ", "علبة", "قطعة", "كيس"];

function injectCafeSetupStyles() {
  if (typeof document === "undefined" || document.getElementById("cc-cafe-setup-css")) return;
  const style = document.createElement("style");
  style.id = "cc-cafe-setup-css";
  style.textContent = `
    .cc-setup-tabs {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
      margin-bottom: 12px;
    }
    .cc-setup-tab {
      border: 1.5px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 12px;
      padding: 9px 8px;
      text-align: right;
      font-family: inherit;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      touch-action: manipulation;
    }
    .cc-setup-tab.active {
      border-color: var(--primary);
      background: var(--primary-soft);
      color: var(--primary-dark);
    }
    .cc-setup-tab strong { font-size: 0.84rem; display: block; }
    .cc-setup-tab small { font-size: 0.7rem; color: var(--muted); display: block; }
    .cc-setup-tab.active small { color: var(--primary-dark); opacity: 0.85; }
    .cc-setup-count {
      background: var(--bg);
      color: var(--muted);
      border-radius: 999px;
      padding: 2px 7px;
      font-size: 0.74rem;
      font-weight: 800;
      flex-shrink: 0;
    }
    .cc-setup-tab.active .cc-setup-count {
      background: var(--primary);
      color: #fff;
    }
    .cc-setup-row {
      background: #f9fafb;
      border: 1px solid var(--border);
      border-radius: 11px;
      padding: 10px;
      margin-bottom: 8px;
    }
    .cc-setup-row.inactive { opacity: 0.58; }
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

    // ==================== 2-4. تصنيف بقية السلع ومواد المخزن ====================
    const stockById = computed(() => new Map(props.stockItems.map((st) => [st.id, st])));
    const beanStockId = computed(() => findBeanStock()?.id || "");

    const isCoffeeSectionProduct = (p) => {
      if (!hasStock.value) return false;
      return isGobeletItem(p) || isLikelyCoffeeProduct(p, beanStockId.value);
    };

    // القسم 2: سلع مباعة بالجرد (مخزون + بيع معاً)
    const countedRows = computed(() => {
      if (!hasStock.value) return [];
      const list = [];
      for (const p of props.products) {
        if (isCoffeeSectionProduct(p)) continue;
        if (p.stock_item_id && Number(p.stock_deduct_qty || 0) > 0) {
          const st = stockById.value.get(p.stock_item_id) || null;
          if (st) list.push({ product: p, stockItem: st });
        }
      }
      return list;
    });

    // القسم 3: سلع مباعة بدون مخزون (بيع فقط)
    const directProducts = computed(() => {
      if (!hasStock.value) return [...props.products];
      return props.products.filter((p) => {
        if (isCoffeeSectionProduct(p)) return false;
        const linked = Boolean(p.stock_item_id && Number(p.stock_deduct_qty || 0) > 0 && stockById.value.has(p.stock_item_id));
        return !linked;
      });
    });

    // القسم 4: مواد استهلاكية للمخزن فقط (غير مربوطة بأي سلعة بيع)
    const linkedStockIds = computed(() => {
      const set = new Set();
      for (const p of props.products) {
        if (p.stock_item_id) set.add(p.stock_item_id);
      }
      return set;
    });

    const consumableItems = computed(() => {
      if (!hasStock.value) return [];
      return props.stockItems.filter((st) => {
        if (st.id === beanStockId.value) return false;
        if (isCoffeeBeanStockItem(st) || isGobeletItem(st)) return false;
        return !linkedStockIds.value.has(st.id);
      });
    });

    const existingProductNames = computed(() =>
      new Set(props.products.map((p) => String(p.name || "").trim().toLowerCase()))
    );
    const existingStockNames = computed(() =>
      new Set(props.stockItems.map((st) => String(st.name || "").trim().toLowerCase()))
    );

    // ==================== نافذة الإضافة / التعديل الموحّدة ====================
    const itemModal = reactive({
      open: false,
      kind: "counted", // 'counted' | 'direct' | 'consumable'
      productId: null,
      stockId: null,
      name: "",
      category: "ماء ومشروبات باردة",
      priceText: "",
      unit: "قارورة",
      packLabel: "ستيكة",
      packSize: 12,
      lowThreshold: 12,
      openingQty: 0,
    });

    const openItemModal = (kind, existing = null) => {
      if (!props.canWrite) return;
      itemModal.open = true;
      itemModal.kind = kind;
      itemModal.productId = null;
      itemModal.stockId = null;
      itemModal.openingQty = 0;

      if (kind === "counted") {
        if (existing) {
          itemModal.productId = existing.product.id;
          itemModal.stockId = existing.stockItem.id;
          itemModal.name = existing.product.name || "";
          itemModal.category = existing.product.category || "ماء ومشروبات باردة";
          itemModal.priceText = formatMi(existing.product.price_mi || 0);
          itemModal.unit = existing.stockItem.unit || "قارورة";
          itemModal.packLabel = existing.stockItem.pack_label || "ستيكة";
          itemModal.packSize = Number(existing.stockItem.pack_size || 12);
          itemModal.lowThreshold = Number(existing.stockItem.low_threshold || 0);
        } else {
          itemModal.name = "";
          itemModal.category = "ماء ومشروبات باردة";
          itemModal.priceText = "";
          itemModal.unit = "قارورة";
          itemModal.packLabel = "ستيكة";
          itemModal.packSize = 12;
          itemModal.lowThreshold = 12;
        }
      } else if (kind === "direct") {
        if (existing) {
          itemModal.productId = existing.id;
          itemModal.name = existing.name || "";
          itemModal.category = existing.category || "قهوة ومشروبات ساخنة";
          itemModal.priceText = formatMi(existing.price_mi || 0);
          itemModal.unit = existing.sale_unit || "كأس";
        } else {
          itemModal.name = "";
          itemModal.category = "قهوة ومشروبات ساخنة";
          itemModal.priceText = "";
          itemModal.unit = "كأس";
        }
      } else {
        if (existing) {
          itemModal.stockId = existing.id;
          itemModal.name = existing.name || "";
          itemModal.unit = existing.unit || "لتر";
          itemModal.packLabel = existing.pack_label || "صندوق";
          itemModal.packSize = Number(existing.pack_size || 6);
          itemModal.lowThreshold = Number(existing.low_threshold || 0);
        } else {
          itemModal.name = "";
          itemModal.unit = "لتر";
          itemModal.packLabel = "صندوق";
          itemModal.packSize = 6;
          itemModal.lowThreshold = 6;
        }
      }

      emit("modal-open");
    };

    const pickItemPreset = (preset) => {
      itemModal.name = preset.name;
      if (preset.category) itemModal.category = preset.category;
      if (preset.unit) itemModal.unit = preset.unit;
      if (preset.pack_label) itemModal.packLabel = preset.pack_label;
      if (preset.pack_size) {
        itemModal.packSize = preset.pack_size;
        itemModal.lowThreshold = preset.low_threshold ?? preset.pack_size;
      }
      if (preset.price_mi) itemModal.priceText = formatMi(preset.price_mi);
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

      if (itemModal.kind === "counted" || itemModal.kind === "direct") {
        if (inputToMi(itemModal.priceText) <= 0) {
          return emit("notify", { text: "أدخل ثمن البيع بالمليم أكبر من صفر.", type: "err" });
        }
      }

      busy.value = true;
      try {
        if (itemModal.kind === "counted") {
          const priceMi = inputToMi(itemModal.priceText);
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
            const reusableStock = props.stockItems.find(
              (st) =>
                !isCoffeeBeanStockItem(st) &&
                !isGobeletItem(st) &&
                String(st.name || "").trim().toLowerCase() === cleanName.toLowerCase()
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
              stockId = reusableStock.id;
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
          }

          const prodPayload = {
            name: cleanName,
            category: itemModal.category || "ماء ومشروبات باردة",
            price_mi: priceMi,
            sale_unit: unitClean,
            stock_item_id: stockId,
            stock_deduct_qty: 1,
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
        } else if (itemModal.kind === "direct") {
          const priceMi = inputToMi(itemModal.priceText);
          const prodPayload = {
            name: cleanName,
            category: itemModal.category || "قهوة ومشروبات ساخنة",
            price_mi: priceMi,
            sale_unit: unitClean,
            stock_item_id: null,
            stock_deduct_qty: 0,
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
        } else {
          const stockPayload = {
            name: cleanName,
            unit: unitClean,
            pack_label: packLabelClean,
            pack_size: packSizeNum,
            low_threshold: lowThreshNum,
            updated_at: nowIso,
          };
          if (itemModal.stockId) {
            const { error: stErr } = await supabase
              .from("stock_items")
              .update(stockPayload)
              .eq("id", itemModal.stockId)
              .eq("cafe_id", cid);
            if (stErr) throw stErr;
          } else {
            const { error: stInsErr } = await supabase
              .from("stock_items")
              .insert({
                ...stockPayload,
                cafe_id: cid,
                unit_cost_mi: 0,
                current_qty: openingNum,
                active: true,
              });
            if (stInsErr) throw stInsErr;
          }
        }

        const isEdit = Boolean(itemModal.productId || itemModal.stockId);
        if (keepOpen === true && !isEdit) {
          emit("notify", { text: `تمت إضافة «${cleanName}» — اختر المادة التالية.`, type: "ok" });
          itemModal.name = "";
          itemModal.priceText = "";
          itemModal.openingQty = 0;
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
    };

    const toggleCountedActive = async (row) => {
      if (!props.canWrite) return;
      const nextActive = !row.product.active;
      const nowIso = new Date().toISOString();
      const cid = props.cafe.id;
      busy.value = true;
      try {
        const { error: pErr } = await supabase
          .from("products")
          .update({ active: nextActive, updated_at: nowIso })
          .eq("id", row.product.id)
          .eq("cafe_id", cid);
        if (pErr) throw pErr;

        if (row.stockItem) {
          const otherActiveLink = !nextActive && props.products.some(
            (p) => p.active && p.id !== row.product.id && p.stock_item_id === row.stockItem.id
          );
          if (!otherActiveLink) {
            const { error: sErr } = await supabase
              .from("stock_items")
              .update({ active: nextActive, updated_at: nowIso })
              .eq("id", row.stockItem.id)
              .eq("cafe_id", cid);
            if (sErr) throw sErr;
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

    const toggleConsumableActive = async (st) => {
      if (!props.canWrite) return;
      const nextActive = !st.active;
      busy.value = true;
      try {
        const { error } = await supabase
          .from("stock_items")
          .update({ active: nextActive, updated_at: new Date().toISOString() })
          .eq("id", st.id)
          .eq("cafe_id", props.cafe.id);
        if (error) throw error;
        emit("notify", { text: nextActive ? "تم تفعيل المادة." : "تم إيقاف المادة.", type: "ok" });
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
      COUNTED_PRESETS,
      DIRECT_PRESETS,
      CONSUMABLE_PRESETS,
      QUICK_PRICES_MI,
      COUNTED_UNITS,
      COUNTED_PACK_LABELS,
      DIRECT_UNITS,
      DIRECT_CATEGORIES,
      CONSUMABLE_UNITS,
      busy,
      hasStock,
      activeSection,
      coffeeForm,
      gramsPerCup,
      countedRows,
      directProducts,
      consumableItems,
      existingProductNames,
      existingStockNames,
      itemModal,
      formatMi,
      inputToMi,
      formatSpacedIntInput,
      addPresetCoffeeType,
      addBlankCoffeeType,
      removeCoffeeType,
      saveCoffeeSettings,
      openItemModal,
      pickItemPreset,
      bumpModalPrice,
      saveItemModal,
      toggleCountedActive,
      toggleDirectActive,
      toggleConsumableActive,
    };
  },
  template: `
    <div>
      <!-- أقسام التهيئة الأربعة المتسلسلة -->
      <div v-if="hasStock" class="cc-setup-tabs">
        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'coffee' }"
          @click="activeSection = 'coffee'"
        >
          <div>
            <strong>1. ☕ البنّ والقهوة</strong>
            <small>الدوزة، الثمن، القوبلي</small>
          </div>
          <span class="cc-setup-count num-ltr">{{ coffeeForm.yieldPerKg }}</span>
        </button>

        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'counted' }"
          @click="activeSection = 'counted'"
        >
          <div>
            <strong>2. 📦 بيع + مخزن</strong>
            <small>ماء، قازوز، كايك...</small>
          </div>
          <span class="cc-setup-count num-ltr">{{ countedRows.length }}</span>
        </button>

        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'direct' }"
          @click="activeSection = 'direct'"
        >
          <div>
            <strong>3. 🍵 بيع فقط</strong>
            <small>شاي، شيشة، رامي...</small>
          </div>
          <span class="cc-setup-count num-ltr">{{ directProducts.length }}</span>
        </button>

        <button
          type="button"
          class="cc-setup-tab cc-tap"
          :class="{ active: activeSection === 'consumable' }"
          @click="activeSection = 'consumable'"
        >
          <div>
            <strong>4. 🧂 استهلاك فقط</strong>
            <small>حليب، سكر، فحم...</small>
          </div>
          <span class="cc-setup-count num-ltr">{{ consumableItems.length }}</span>
        </button>
      </div>

      <!-- ==================== القسم 1: البنّ والقهوة والكوب الورقي ==================== -->
      <div v-if="hasStock && activeSection === 'coffee'" class="card">
        <h3 style="margin:0 0 4px;">☕ 1. البنّ والقهوة والكوب الورقي</h3>
        <p class="muted" style="margin:0 0 12px; font-size:0.79rem;">
          يُجهّز التطبيق مادة البنّ وأنواع القهوة والقوبلي ويربطها تلقائياً بشاشة العامل.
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

      <!-- ==================== القسم 2: سلع مباعة بالجرد (مخزون + بيع معاً) ==================== -->
      <div v-if="hasStock && activeSection === 'counted'" class="card">
        <div class="row" style="margin-bottom:6px;">
          <div>
            <h3 style="margin:0;">📦 2. سلع مباعة بالجرد</h3>
            <div class="muted" style="font-size:0.77rem;">
              تُضاف تلقائياً في المخزن وفي «المستلم ← الباقي» عند العامل.
            </div>
          </div>
          <button v-if="canWrite" type="button" class="btn btn-sm btn-primary" @click="openItemModal('counted', null)">
            + إضافة
          </button>
        </div>

        <div v-if="!countedRows.length" class="muted" style="text-align:center; padding:14px 4px; font-size:0.84rem;">
          لا توجد سلع مضافة هنا بعد (مثل الماء، القازوز، الكايك...).
        </div>

        <div
          v-for="row in countedRows"
          :key="row.product.id"
          class="cc-setup-row"
          :class="{ inactive: !row.product.active }"
        >
          <div class="row" style="gap:8px;">
            <div style="min-width:0; flex:1;">
              <strong>{{ row.product.name }}</strong>
              <span v-if="!row.product.active" class="badge badge-danger" style="margin-right:4px;">موقوفة</span>
              <div class="muted" style="font-size:0.76rem; margin-top:2px;">
                البيع: <strong style="color:var(--primary-dark);"><bdi class="num-ltr">{{ formatMi(row.product.price_mi) }}</bdi> مي</strong> / {{ row.stockItem.unit }}
                • العبوة: {{ row.stockItem.pack_label }} (<bdi class="num-ltr">{{ row.stockItem.pack_size }}</bdi>)
              </div>
            </div>
            <div v-if="canWrite" class="row" style="gap:5px; flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-outline" @click="openItemModal('counted', row)" :disabled="busy">تعديل</button>
              <button
                type="button"
                class="btn btn-sm"
                :class="row.product.active ? 'btn-warn' : 'btn-primary'"
                @click="toggleCountedActive(row)"
                :disabled="busy"
              >
                {{ row.product.active ? 'إيقاف' : 'تفعيل' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== القسم 3: سلع مباعة بدون مخزون (بيع فقط) ==================== -->
      <div v-if="!hasStock || activeSection === 'direct'" class="card">
        <div class="row" style="margin-bottom:6px;">
          <div>
            <h3 style="margin:0;">{{ hasStock ? '🍵 3. سلع بدون مخزون (بيع فقط)' : '☕ السلع والأسعار' }}</h3>
            <div class="muted" style="font-size:0.77rem;">
              {{ hasStock ? 'تظهر عند العامل بالضغط (شاي، شيشة، عصير، رامي...) ولا تدخل المخزن.' : 'قائمة السلع وأسعار البيع في المقهى.' }}
            </div>
          </div>
          <button v-if="canWrite" type="button" class="btn btn-sm btn-primary" @click="openItemModal('direct', null)">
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
              <button type="button" class="btn btn-sm btn-outline" @click="openItemModal('direct', p)" :disabled="busy">تعديل</button>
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

      <!-- ==================== القسم 4: مواد استهلاكية للمخزن فقط ==================== -->
      <div v-if="hasStock && activeSection === 'consumable'" class="card">
        <div class="row" style="margin-bottom:6px;">
          <div>
            <h3 style="margin:0;">🧂 4. مواد استهلاكية (مخزن فقط)</h3>
            <div class="muted" style="font-size:0.77rem;">
              تظهر في المخزن وفواتير الشراء فقط (حليب، سكر، فحم...) ولا تظهر في مبيعات العامل.
            </div>
          </div>
          <button v-if="canWrite" type="button" class="btn btn-sm btn-primary" @click="openItemModal('consumable', null)">
            + إضافة
          </button>
        </div>

        <div v-if="!consumableItems.length" class="muted" style="text-align:center; padding:14px 4px; font-size:0.84rem;">
          لا توجد مواد استهلاكية مضافة بعد (اختياري).
        </div>

        <div
          v-for="st in consumableItems"
          :key="st.id"
          class="cc-setup-row"
          :class="{ inactive: !st.active }"
        >
          <div class="row" style="gap:8px;">
            <div style="min-width:0; flex:1;">
              <strong>{{ st.name }}</strong>
              <span v-if="!st.active" class="badge badge-danger" style="margin-right:4px;">موقوفة</span>
              <div class="muted" style="font-size:0.76rem; margin-top:2px;">
                العبوة: {{ st.pack_label || st.unit }} = <bdi class="num-ltr">{{ st.pack_size }}</bdi> {{ st.unit }}
                • الرصيد: <strong class="num-ltr">{{ st.current_qty }}</strong>
              </div>
            </div>
            <div v-if="canWrite" class="row" style="gap:5px; flex-shrink:0;">
              <button type="button" class="btn btn-sm btn-outline" @click="openItemModal('consumable', st)" :disabled="busy">تعديل</button>
              <button
                type="button"
                class="btn btn-sm"
                :class="st.active ? 'btn-warn' : 'btn-primary'"
                @click="toggleConsumableActive(st)"
                :disabled="busy"
              >
                {{ st.active ? 'إيقاف' : 'تفعيل' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== نافذة إضافة / تعديل مادة ==================== -->
      <div v-if="itemModal.open" class="modal-backdrop" style="z-index:65;" @click.self="itemModal.open = false">
        <div class="modal">
          <div class="cc-sheet-handle"></div>
          <div class="row" style="margin-bottom:10px;">
            <h3 style="margin:0;">
              <template v-if="itemModal.kind === 'counted'">
                {{ itemModal.productId ? 'تعديل سلعة بالجرد' : 'إضافة سلعة (بيع + مخزن)' }}
              </template>
              <template v-else-if="itemModal.kind === 'direct'">
                {{ itemModal.productId ? 'تعديل سلعة بيع' : 'إضافة سلعة بدون مخزون' }}
              </template>
              <template v-else>
                {{ itemModal.stockId ? 'تعديل مادة استهلاكية' : 'إضافة مادة استهلاكية (مخزن فقط)' }}
              </template>
            </h3>
            <button type="button" class="btn btn-sm btn-outline" @click="itemModal.open = false">إغلاق</button>
          </div>

          <form @submit.prevent="saveItemModal(false)">
            <!-- اختيارات سريعة عند الإضافة الجديدة -->
            <div v-if="!itemModal.productId && !itemModal.stockId" class="field">
              <label>اختيار سريع (أو اكتب الاسم مباشرة)</label>
              <div class="cc-chips" style="max-height:140px; overflow-y:auto;">
                <template v-if="itemModal.kind === 'counted'">
                  <button
                    v-for="pr in COUNTED_PRESETS"
                    :key="pr.name"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{
                      active: itemModal.name === pr.name,
                      exists: existingProductNames.has(pr.name.trim().toLowerCase())
                    }"
                    @click="pickItemPreset(pr)"
                  >
                    <span v-if="existingProductNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                  </button>
                </template>
                <template v-else-if="itemModal.kind === 'direct'">
                  <button
                    v-for="pr in DIRECT_PRESETS"
                    :key="pr.name"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{
                      active: itemModal.name === pr.name,
                      exists: existingProductNames.has(pr.name.trim().toLowerCase())
                    }"
                    @click="pickItemPreset(pr)"
                  >
                    <span v-if="existingProductNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                  </button>
                </template>
                <template v-else>
                  <button
                    v-for="pr in CONSUMABLE_PRESETS"
                    :key="pr.name"
                    type="button"
                    class="cc-chip cc-tap"
                    :class="{
                      active: itemModal.name === pr.name,
                      exists: existingStockNames.has(pr.name.trim().toLowerCase())
                    }"
                    @click="pickItemPreset(pr)"
                  >
                    <span v-if="existingStockNames.has(pr.name.trim().toLowerCase())">✔ </span>{{ pr.name }}
                  </button>
                </template>
              </div>
            </div>

            <div class="field">
              <label>الاسم *</label>
              <input type="text" v-model.trim="itemModal.name" required maxlength="80" placeholder="اكتب الاسم..." />
            </div>

            <!-- ثمن البيع (للقسمين 2 و3 فقط) -->
            <div v-if="itemModal.kind === 'counted' || itemModal.kind === 'direct'" class="field">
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

            <!-- الصنف (للقسم 3 لتمييز ألوان البطاقات) -->
            <div v-if="itemModal.kind === 'direct'" class="field">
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

            <!-- الوحدة -->
            <div class="field">
              <label>{{ itemModal.kind === 'direct' ? 'وحدة البيع' : 'الوحدة الأساسية' }}</label>
              <div class="cc-chips" style="margin-bottom:6px;">
                <button
                  v-for="u in (itemModal.kind === 'counted' ? COUNTED_UNITS : (itemModal.kind === 'direct' ? DIRECT_UNITS : CONSUMABLE_UNITS))"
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

            <!-- إعدادات العبوة والمخزن (للقسمين 2 و4 فقط) -->
            <template v-if="itemModal.kind === 'counted' || itemModal.kind === 'consumable'">
              <div class="grid-2">
                <div class="field">
                  <label>العبوة عند الشراء</label>
                  <div v-if="itemModal.kind === 'counted'" class="cc-chips" style="margin-bottom:4px;">
                    <button
                      v-for="pl in COUNTED_PACK_LABELS"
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
                  <input type="text" v-model.trim="itemModal.packLabel" maxlength="30" placeholder="ستيكة / صندوق" />
                </div>
                <div class="field">
                  <label>العدد في العبوة *</label>
                  <input type="number" min="1" max="100000" v-model.number="itemModal.packSize" required class="ltr" />
                </div>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label>حد التنبيه للنقص</label>
                  <input type="number" min="0" max="1000000" v-model.number="itemModal.lowThreshold" class="ltr" />
                </div>
                <div v-if="!itemModal.productId && !itemModal.stockId" class="field">
                  <label>الرصيد الحالي (اختياري)</label>
                  <input type="number" min="0" max="1000000" v-model.number="itemModal.openingQty" class="ltr" />
                </div>
              </div>
            </template>

            <div class="row" style="gap:8px; margin-top:6px;">
              <button type="submit" class="btn btn-primary" style="flex:1;" :disabled="busy || !itemModal.name">
                {{ busy ? 'جارٍ الحفظ...' : 'حفظ' }}
              </button>
              <button
                v-if="!itemModal.productId && !itemModal.stockId"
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
