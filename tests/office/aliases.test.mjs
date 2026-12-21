// A buyer's other Instagram handles: a win typed under any of them finds that buyer. Run: npm run test:office
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = new URL("../../.office-test/office/", import.meta.url).pathname;
const { byHandle, findCustomer } = require(out + "engine.js");

const buyer = (o) => ({ id: o.code, code: o.code, instagram: null, full_name: "", phone: "", email: "", address: "", area: "", country: "", delivery: "", usual_pay: "", id_checked: false, flag: "OK", notes: "", lang: "", profile_id: null, aliases: [], ...o });

test("other handles: a win typed under any of a buyer's handles finds that buyer", () => {
  const cs = [
    buyer({ code: "B0001", instagram: "main.one", aliases: ["second.one", "third_one"] }),
    buyer({ code: "B0002", instagram: "second.one.x" }),
    buyer({ code: "B0003", instagram: "solo", phone: "+971501234567" })
  ];
  assert.equal(findCustomer(cs, "@Second.One")?.code, "B0001");
  assert.equal(findCustomer(cs, "third_one")?.code, "B0001");
  assert.equal(findCustomer(cs, "@main.one")?.code, "B0001");
  assert.equal(findCustomer(cs, "second.one.x")?.code, "B0002");
  assert.equal(findCustomer(cs, "b0003")?.code, "B0003");
  assert.equal(findCustomer(cs, "nobody"), undefined);
  // a buyer's own handle wins over someone else's other handle (never both, but just in case)
  const clash = [buyer({ code: "B0009", instagram: "x", aliases: ["shared"] }), buyer({ code: "B0010", instagram: "shared" })];
  assert.equal(byHandle(clash, "@shared")?.code, "B0010");
  assert.equal(byHandle(cs, ""), undefined);
});
