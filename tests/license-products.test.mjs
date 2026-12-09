import test from "node:test";
import assert from "node:assert/strict";
import {
  hasExactProducts,
  hasProducts,
  normalizeProducts,
  productsForLicense,
} from "../netlify/functions/lib/license-products.mjs";

test("legacy licenses remain budget-only", () => {
  const legacy = { devices: [], revoked: false };
  assert.deepEqual(productsForLicense(legacy), ["budget"]);
  assert.equal(hasProducts(legacy, ["budget"]), true);
  assert.equal(hasProducts(legacy, ["expense-analyzer"]), false);
});

test("single-product and bundle entitlements are distinct", () => {
  const budget = { products: ["budget"] };
  const analyzer = { products: ["expense-analyzer"] };
  const bundle = { products: ["budget", "expense-analyzer"] };

  assert.equal(hasProducts(budget, ["budget"]), true);
  assert.equal(hasProducts(budget, ["expense-analyzer"]), false);
  assert.equal(hasProducts(analyzer, ["expense-analyzer"]), true);
  assert.equal(hasProducts(analyzer, ["budget"]), false);
  assert.equal(hasProducts(bundle, ["budget"]), true);
  assert.equal(hasProducts(bundle, ["expense-analyzer"]), true);
  assert.equal(hasExactProducts(bundle, ["budget"]), false);
  assert.equal(hasExactProducts(bundle, ["budget", "expense-analyzer"]), true);
});

test("product input is validated, deduplicated and sorted", () => {
  assert.deepEqual(normalizeProducts(undefined), ["budget"]);
  assert.deepEqual(normalizeProducts(["expense-analyzer", "budget", "budget"]), ["budget", "expense-analyzer"]);
  assert.equal(normalizeProducts([]), null);
  assert.equal(normalizeProducts(["budget", "admin"]), null);
});
