import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const gate = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("activation gate keeps a local license fallback for mobile browser refreshes", () => {
  assert.match(gate, /function localGet\(k\)/);
  assert.match(gate, /function localSet\(k, value\)/);
  assert.match(gate, /if \(!lic\) lic = localGet\(LICENSE_KEY\)/);
  assert.match(gate, /localSet\(LICENSE_KEY, lic\)/);
  assert.match(gate, /localDel\(LICENSE_KEY\)/);
});
