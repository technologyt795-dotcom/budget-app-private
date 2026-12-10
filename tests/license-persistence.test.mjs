import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const gate = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("activation gate keeps local and cookie fallbacks for mobile browser refreshes", () => {
  assert.match(gate, /function localGet\(k\)/);
  assert.match(gate, /function localSet\(k, value\)/);
  assert.match(gate, /function cookieGet\(k\)/);
  assert.match(gate, /function cookieSet\(k, value\)/);
  assert.match(gate, /if \(!lic\) lic = localGet\(LICENSE_KEY\)/);
  assert.match(gate, /var savedCode = cookieGet\(COOKIE_CODE_KEY\)/);
  assert.match(gate, /call\("unlock", savedCode, device/);
  assert.match(gate, /cookieSet\(COOKIE_CODE_KEY, code\)/);
  assert.match(gate, /cookieDel\(COOKIE_CODE_KEY\)/);
});
