export const PRODUCT_IDS = Object.freeze(["budget", "expense-analyzer"]);
export const PRODUCT_NAMES = Object.freeze({
  budget: "نظام إدارة الميزانية الشخصية",
  "expense-analyzer": "محلل كشف الحساب",
});

export function normalizeProducts(value, fallback = ["budget"]) {
  if (value === undefined || value === null) return [...fallback];
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || values.some((item) => typeof item !== "string" || !PRODUCT_IDS.includes(item))) {
    return null;
  }
  return [...new Set(values)].sort();
}

// Records created before product entitlements existed are budget-only.
export function productsForLicense(record) {
  if (!record || record.products === undefined) return ["budget"];
  return normalizeProducts(record.products, []) || [];
}

export function hasProducts(record, requested) {
  const entitled = productsForLicense(record);
  return requested.every((product) => entitled.includes(product));
}

export function hasExactProducts(record, requested) {
  const entitled = productsForLicense(record);
  return entitled.length === requested.length && requested.every((product) => entitled.includes(product));
}

export function productsLabel(products) {
  return products.map((product) => PRODUCT_NAMES[product] || product).join(" + ");
}
