// =====================================================================
// CassaCafe v1.3.2 — Unified Simple Coffee Settings Component
// (3 Choices: Dosage, Coffee Pricing [Unified / By Type], Paper Cup)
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

export const CoffeeSettingsCard = {
  name: "CoffeeSettingsCard",
  props: {
    cafe: { type: Object, required: true },
    products: { type: Array, default: () => [] },
    stockItems: { type: Array, default: () => [] },
    canWrite: { type: Boolean, default: true },
  },
  emits: ["saved", "notify"],
  setup(props, { emit }) {
    const busy = ref(false);

    const form = reactive({
      yieldPerKg: 80,
      pricingMode: "weight_unified", // 'weight_unified' | 'weight_split'
      unifiedPriceText: "1 600",
      coffeeTypes: [], // [{ id, name, priceText }]
      baseIndex: 0,
      gobeletEnabled: false,
      gobeletPriceText: "200",
      gobeletPackSize: 50,
    });

    const gramsPerCup = computed(() => {
      const y = Math.max(20, Math.min(500, Number(form.yieldPerKg || 80)));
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

    const syncFromProps = () => {
      if (!props.cafe) return;
      const ws = normalizeCafeWorkSettings(props.cafe);
      const beanStock = findBeanStock();
      const beanId = beanStock?.id || "";

      form.yieldPerKg = ws.coffeeYieldPerKg || 80;
      form.pricingMode = ws.coffeeMode === "weight_split" ? "weight_split" : "weight_unified";

      // قراءة السعر الموحّد الحالي
      const unifiedProd =
        props.products.find((p) => p.id === ws.coffeeBaseProductId && p.active) ||
        props.products.find((p) => String(p.name || "").trim() === "قهوة") ||
        props.products.find((p) => p.active && isLikelyCoffeeProduct(p, beanId)) ||
        null;
      form.unifiedPriceText = unifiedProd && Number(unifiedProd.price_mi) > 0
        ? formatMi(unifiedProd.price_mi)
        : "1 600";

      // قراءة أنواع القهوة (مربوطة بالبنّ أو تحمل اسم نوع قهوة)
      let candidates = props.products.filter(
        (p) => p.active && isLikelyCoffeeProduct(p, beanId) && String(p.name || "").trim() !== "قهوة"
      );
      if (!candidates.length) {
        candidates = props.products.filter(
          (p) => isLikelyCoffeeProduct(p, beanId) && String(p.name || "").trim() !== "قهوة"
        );
      }

      if (candidates.length) {
        form.coffeeTypes = candidates.map((p) => ({
          id: p.id,
          name: p.name,
          priceText: formatMi(p.price_mi || 0),
        }));
        let idx = form.coffeeTypes.findIndex((t) => t.id === ws.coffeeBaseProductId);
        if (idx === -1) {
          idx = form.coffeeTypes.findIndex((t) => {
            const n = String(t.name || "").toLowerCase();
            return n.includes("إكسبراس") || n.includes("اكسبراس") || n.includes("express");
          });
        }
        form.baseIndex = idx >= 0 ? idx : 0;
      } else {
        form.coffeeTypes = [
          { id: null, name: "إكسبراس", priceText: "1 600" },
          { id: null, name: "كابوسان", priceText: "1 800" },
          { id: null, name: "ديريكت", priceText: "2 000" },
        ];
        form.baseIndex = 0;
      }

      // قراءة حالة الكوب الورقي (Gobelet)
      const gobProd = props.products.find((p) => isGobeletItem(p)) || null;
      const gobStock = props.stockItems.find((st) => isGobeletItem(st)) || null;
      form.gobeletEnabled = Boolean(gobProd && gobProd.active);
      form.gobeletPriceText = gobProd && Number(gobProd.price_mi) > 0
        ? formatMi(gobProd.price_mi)
        : "200";
      form.gobeletPackSize = gobStock && Number(gobStock.pack_size) > 0
        ? Number(gobStock.pack_size)
        : 50;
    };

    const addPresetCoffeeType = (preset) => {
      const exists = form.coffeeTypes.some(
        (t) => String(t.name || "").trim().toLowerCase() === preset.name.toLowerCase()
      );
      if (exists) return;
      form.coffeeTypes.push({
        id: null,
        name: preset.name,
        priceText: formatMi(preset.price_mi),
      });
    };

    const addBlankCoffeeType = () => {
      form.coffeeTypes.push({ id: null, name: "", priceText: "" });
    };

    const removeCoffeeType = (idx) => {
      if (form.coffeeTypes.length <= 1) return;
      form.coffeeTypes.splice(idx, 1);
      if (form.baseIndex >= form.coffeeTypes.length) {
        form.baseIndex = 0;
      } else if (idx < form.baseIndex) {
        form.baseIndex -= 1;
      }
    };

    const saveSettings = async () => {
      if (!props.cafe?.id || !props.canWrite) return;

      const yieldVal = Math.max(20, Math.min(500, Math.round(Number(form.yieldPerKg || 80))));
      form.yieldPerKg = yieldVal;

      const unifiedPriceMi = inputToMi(form.unifiedPriceText);
      if (form.pricingMode === "weight_unified" && unifiedPriceMi <= 0) {
        return emit("notify", { text: "أدخل ثمن القهوة الموحّد بالمليم.", type: "err" });
      }

      const cleanedTypes = form.coffeeTypes
        .map((t, idx) => ({
          id: t.id || null,
          name: String(t.name || "").trim(),
          priceMi: inputToMi(t.priceText),
          isBase: idx === form.baseIndex,
        }))
        .filter((t) => t.name.length > 0);

      if (form.pricingMode === "weight_split") {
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

      const gobeletPriceMi = inputToMi(form.gobeletPriceText);
      const gobeletPackSize = Math.max(1, Math.min(10000, Math.round(Number(form.gobeletPackSize || 50))));
      if (form.gobeletEnabled && gobeletPriceMi <= 0) {
        return emit("notify", { text: "أدخل ثمن الكوب الورقي بالمليم.", type: "err" });
      }

      busy.value = true;
      const cid = props.cafe.id;
      const nowIso = new Date().toISOString();

      try {
        // 1) ضمان وجود مادة «بن قهوة» بوحدة «قهوة» وسعة الكيلو = الدوزة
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

        // 2) مزامنة سلع القهوة حسب وضع التسعير
        let baseProductId = null;
        const keptProductIds = new Set();

        if (form.pricingMode === "weight_unified") {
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
          // وضع الأسعار المختلفة حسب النوع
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

        // إيقاف أي سلعة قهوة سابقة لم تعد ضمن القائمة المختارة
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

        // 3) مزامنة الكوب الورقي (Gobelet)
        let gobStock = props.stockItems.find((st) => isGobeletItem(st)) || null;
        const gobProd = props.products.find((p) => isGobeletItem(p)) || null;

        if (form.gobeletEnabled) {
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
        } else if (gobProd && gobProd.active) {
          const { error: gpOffErr } = await supabase
            .from("products")
            .update({ active: false, updated_at: nowIso })
            .eq("id", gobProd.id)
            .eq("cafe_id", cid);
          if (gpOffErr) throw gpOffErr;
        }

        // 4) حفظ الإعدادات في المقهى
        await callRpc("update_cafe_work_settings", {
          p_cafe_id: cid,
          p_sales_entry_mode: "shift_count",
          p_handover_scope: "shift_allocation",
          p_coffee_mode: form.pricingMode,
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

    watch(
      () => [props.cafe?.id, props.cafe?.settings, props.products.length, props.stockItems.length],
      () => syncFromProps()
    );

    onMounted(syncFromProps);

    return {
      COFFEE_PRESET_TYPES,
      busy,
      form,
      gramsPerCup,
      formatMi,
      formatSpacedIntInput,
      addPresetCoffeeType,
      addBlankCoffeeType,
      removeCoffeeType,
      saveSettings,
    };
  },
  template: `
    <div class="card">
      <h3 style="margin:0 0 4px;">☕ إعدادات البنّ والقهوة</h3>
      <p class="muted" style="margin:0 0 12px; font-size:0.8rem;">
        ضبط الدوزة وثمن القهوة والكوب الورقي ليعمل الجرد تلقائياً.
      </p>

      <form @submit.prevent="saveSettings">
        <!-- 1. الدوزة -->
        <div class="field">
          <label>1. الدوزة: 1 كغ بنّ = كم قهوة؟</label>
          <div class="cc-chips" style="margin-bottom:6px;">
            <button
              v-for="y in [70, 75, 80, 85, 90, 100]"
              :key="y"
              type="button"
              class="cc-chip cc-tap num-ltr"
              :class="{ active: Number(form.yieldPerKg) === y }"
              :disabled="!canWrite"
              @click="form.yieldPerKg = y"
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
              v-model.number="form.yieldPerKg"
              :disabled="!canWrite"
              class="ltr"
              style="text-align:center; font-weight:800; flex:1;"
            />
            <span class="muted" style="font-size:0.78rem; white-space:nowrap;">
              ≈ <strong class="num-ltr">{{ gramsPerCup }}</strong> غ / قهوة
            </span>
          </div>
        </div>

        <!-- 2. ثمن القهوة -->
        <div class="field">
          <label>2. ثمن القهوة</label>
          <div class="cc-segment" style="margin-bottom:8px;">
            <button
              type="button"
              class="cc-seg-btn cc-tap"
              :class="{ active: form.pricingMode === 'weight_unified' }"
              :disabled="!canWrite"
              @click="form.pricingMode = 'weight_unified'"
            >
              نفس الثمن للكل
            </button>
            <button
              type="button"
              class="cc-seg-btn cc-tap"
              :class="{ active: form.pricingMode === 'weight_split' }"
              :disabled="!canWrite"
              @click="form.pricingMode = 'weight_split'"
            >
              حسب النوع
            </button>
          </div>

          <!-- أ) نفس الثمن لكل الأنواع -->
          <div v-if="form.pricingMode === 'weight_unified'" style="background:#f9fafb; border:1px solid var(--border); border-radius:11px; padding:10px;">
            <label style="display:block; font-size:0.78rem; font-weight:700; color:var(--muted); margin-bottom:6px;">
              ثمن القهوة الموحّد (مي)
            </label>
            <div class="cc-chips" style="margin-bottom:6px;">
              <button
                v-for="pr in [1200, 1500, 1600, 1800, 2000]"
                :key="pr"
                type="button"
                class="cc-chip cc-tap num-ltr"
                :class="{ active: form.unifiedPriceText === formatMi(pr) }"
                :disabled="!canWrite"
                @click="form.unifiedPriceText = formatMi(pr)"
              >
                {{ formatMi(pr) }}
              </button>
            </div>
            <input
              type="tel"
              inputmode="numeric"
              :value="form.unifiedPriceText"
              @input="form.unifiedPriceText = formatSpacedIntInput($event.target.value)"
              :disabled="!canWrite"
              class="ltr"
              style="text-align:center; font-weight:800; background:#fff;"
              placeholder="1 600"
            />
          </div>

          <!-- ب) ثمن مختلف حسب النوع -->
          <div v-else style="background:#f9fafb; border:1px solid var(--border); border-radius:11px; padding:10px;">
            <div class="muted" style="font-size:0.76rem; margin-bottom:8px;">
              حدّد الأنواع وأثمانها، واختر «أساسي» للنوع الذي يُحسب تلقائياً من باقي الميزان:
            </div>

            <div
              v-for="(row, idx) in form.coffeeTypes"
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
                  v-if="canWrite && form.coffeeTypes.length > 1"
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
                :class="{ active: form.baseIndex === idx }"
                :disabled="!canWrite"
                style="padding:3px 8px; font-size:0.74rem;"
                @click="form.baseIndex = idx"
              >
                {{ form.baseIndex === idx ? '★ النوع الأساسي (تلقائي من الميزان)' : 'تعيين كنوع أساسي' }}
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

        <!-- 3. الكوب الورقي (Gobelet) -->
        <div class="field">
          <label>3. الكوب الورقي (Gobelet)</label>
          <div class="cc-segment" style="margin-bottom:8px;">
            <button
              type="button"
              class="cc-seg-btn cc-tap"
              :class="{ active: !form.gobeletEnabled }"
              :disabled="!canWrite"
              @click="form.gobeletEnabled = false"
            >
              لا يُحسب
            </button>
            <button
              type="button"
              class="cc-seg-btn cc-tap"
              :class="{ active: form.gobeletEnabled }"
              :disabled="!canWrite"
              @click="form.gobeletEnabled = true"
            >
              يُحسب ثمنه
            </button>
          </div>

          <div v-if="form.gobeletEnabled" style="background:#f9fafb; border:1px solid var(--border); border-radius:11px; padding:10px;">
            <div class="cc-chips" style="margin-bottom:6px;">
              <button
                v-for="pr in [100, 200, 300, 500]"
                :key="pr"
                type="button"
                class="cc-chip cc-tap num-ltr"
                :class="{ active: form.gobeletPriceText === formatMi(pr) }"
                :disabled="!canWrite"
                @click="form.gobeletPriceText = formatMi(pr)"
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
                  :value="form.gobeletPriceText"
                  @input="form.gobeletPriceText = formatSpacedIntInput($event.target.value)"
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
                  v-model.number="form.gobeletPackSize"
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
  `,
};
