// Bidding engine tests against an in-memory Postgres (PGlite).
// Run: npm run test:db
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

// Every migration, in order, exactly as you run them in Supabase.
const migrationsDir = new URL("../migrations/", import.meta.url);
const migrations = readdirSync(migrationsDir).filter(f => f.endsWith(".sql")).sort().map(f => readFileSync(new URL(f, migrationsDir), "utf8"));
let db;

// A tiny stand-in for the parts of Supabase the migration relies on.
const SUPABASE_STUB = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    email_confirmed_at timestamptz,
    encrypted_password text default '',
    raw_user_meta_data jsonb default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('test.uid', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;
`;

async function as(uid, fn) {
  await db.query("select set_config('test.uid', $1, false)", [uid || ""]);
  try { return await fn(); } finally { await db.query("select set_config('test.uid', '', false)"); }
}
async function expectError(promise, code) {
  await assert.rejects(promise, err => {
    assert.match(String(err.message), new RegExp("^" + code), `expected ${code}, got ${err.message}`);
    return true;
  });
}
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const all = async (sql, params = []) => (await db.query(sql, params)).rows;

async function makeUser(email, { verified = true, staff = false, meta = {} } = {}) {
  const u = await one(
    "insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, case when $2 then now() end, $3) returning id",
    [email, verified, JSON.stringify({ full_name: email.split("@")[0], lang: "en", ...meta })]
  );
  if (verified) {
    await db.query(
      `update profiles set phone = '+9715000' || paddle, phone_verified_at = now(), terms_accepted_at = now(),
         instagram = 'u' || paddle, country = 'United Arab Emirates', city = 'Dubai', address = 'Villa 1, Street 2',
         full_name = case when length(full_name) < 2 then 'Bidder ' || paddle else full_name end where id = $1`,
      [u.id]
    );
  }
  if (staff) await db.query("update profiles set role = 'staff' where id = $1", [u.id]);
  const p = await one("select paddle from profiles where id = $1", [u.id]);
  return { id: u.id, paddle: p.paddle };
}
let auctionNo = 0;
async function makeAuction({ status = "published", opensInMin = -60 } = {}) {
  auctionNo += 1;
  return (await one(
    `insert into auctions (number, sale_date, prebid_opens_at, live_starts_at, status)
     values ($1, '2026-10-03', now() + make_interval(mins => $2), now() + interval '1 day', $3) returning id`,
    [auctionNo, opensInMin, status]
  )).id;
}
let lotNo = 0;
async function makeLot(auctionId, { start = 40000, reserve = 46000, noReserve = false } = {}) {
  lotNo += 1;
  const l = await one(
    `insert into lots (auction_id, lot_number, brand, model, estimate_low, estimate_high, start_price, no_reserve)
     values ($1, $2, 'Rolex', 'Submariner', 48000, 54000, $3, $4) returning id`,
    [auctionId, lotNo, start, noReserve]
  );
  await db.query("insert into lot_private (lot_id, reserve) values ($1, $2)", [l.id, noReserve ? null : reserve]);
  return l.id;
}
const bid = (user, lot, amount, kind = "bid") =>
  as(user.id, () => one("select place_bid($1, $2, $3) as r", [lot, amount, kind])).then(x => x.r);
const staffBid = (staff, lot, amount, { paddle = null, ig = null, via = "instagram", kind = "bid" } = {}) =>
  as(staff.id, () => one("select staff_record_bid($1, $2, $3, $4, $5, $6) as r", [lot, amount, paddle, ig, via, kind])).then(x => x.r);
const action = (staff, lot, a, seconds = null) =>
  as(staff.id, () => one("select staff_lot_action($1, $2, $3) as r", [lot, a, seconds])).then(x => x.r);
const secsLeft = r => (new Date(r.ends_at) - Date.now()) / 1000;
const lotRow = lot => one("select * from lots where id = $1", [lot]);
const ladder = lot => all("select amount, paddle, via, is_auto from bids where lot_id = $1 order by id", [lot]);
const closeLot = lot => db.query("update lots set ends_at = now() - interval '1 second' where id = $1", [lot]);

let A, B, C, S, U;
before(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUB);
  for (const m of migrations) await db.exec(m.replace(/^notify pgrst.*$/m, ""));
  A = await makeUser("a@test.ae");
  B = await makeUser("b@test.ae");
  C = await makeUser("c@test.ae");
  S = await makeUser("staff@test.ae", { staff: true });
  U = await makeUser("new@test.ae", { verified: false, meta: { instagram: "@New.Bidder!" } });
});

test("helpers: bid steps and working days", async () => {
  const r = await one("select bid_increment(999) a, bid_increment(1000) b, bid_increment(49999) c, bid_increment(50000) d, bid_increment(600000) e");
  assert.deepEqual([r.a, r.b, r.c, r.d, r.e], [50, 100, 1000, 2500, 25000]);
  const d = await one("select add_working_days('2026-10-03', 3)::text sat, add_working_days('2026-10-01', 3)::text thu, add_working_days('2026-10-05', 1)::text mon");
  assert.equal(d.sat, "2026-10-07");
  assert.equal(d.thu, "2026-10-06");
  assert.equal(d.mon, "2026-10-06");
});

test("new sign-ups get a profile with the next paddle number", async () => {
  const p = await one("select paddle, email, instagram, lang, role from profiles where id = $1", [U.id]);
  assert.ok(p.paddle >= 101);
  assert.equal(p.email, "new@test.ae");
  assert.equal(p.instagram, "new.bidder");
  assert.equal(p.role, "bidder");
  assert.ok(B.paddle > A.paddle);
});

test("bidding needs a signed-in, verified bidder", async () => {
  const lot = await makeLot(await makeAuction());
  await expectError(as(null, () => db.query("select place_bid($1, 40000)", [lot])), "sign_in_required");
  await expectError(bid(U, lot, 40000), "verification_required");
});

test("sign-up: every detail is required; no text-message code needed to bid", async () => {
  const cp = (args) => as(U.id, () => db.query(`select complete_profile(${args})`));
  await expectError(cp("'X', '', '', 'en', false"), "name_required");
  await expectError(cp("'New Bidder', 'United Arab Emirates', '', 'en', true, 'Villa 3, Street 9', 'Dubai', '+971501234567'"), "instagram_required");
  await expectError(cp("'New Bidder', 'United Arab Emirates', '@new.bidder', 'en', true, 'Villa 3, Street 9', 'Dubai', null"), "phone_required");
  await expectError(cp("'New Bidder', 'United Arab Emirates', '@new.bidder', 'en', true, 'Villa 3, Street 9', 'Dubai', '0501234567'"), "bad_phone");
  await expectError(cp("'New Bidder', '', '@new.bidder', 'en', true, 'Villa 3, Street 9', 'Dubai', '+971501234567'"), "country_required");
  await expectError(cp("'New Bidder', 'United Arab Emirates', '@new.bidder', 'en', true, 'Villa 3, Street 9', '', '+971501234567'"), "city_required");
  await expectError(cp("'New Bidder', 'United Arab Emirates', '@new.bidder', 'en', true, '', 'Dubai', '+971501234567'"), "address_required");
  await expectError(cp("'New Bidder', 'United Arab Emirates', '@new.bidder', 'en', false, 'Villa 3, Street 9', 'Dubai', '+971501234567'"), "terms_required");
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [U.id]);
  const s = await as(U.id, () => one("select complete_profile('New Bidder', 'United Arab Emirates', '@new.bidder', 'ar', true, 'Villa 3, Street 9', 'Dubai', '+971 50 123 4567') as s")).then(x => x.s);
  assert.equal(s.terms_accepted, true);
  assert.equal(s.lang, "ar");
  assert.equal(s.phone, "+971501234567");
  assert.equal(s.phone_verified, false);
  assert.equal(s.details_complete, true);
  assert.equal(s.verified, true);
  assert.equal(s.has_password, false);
  // and they're a buyer in the back office, with a code
  assert.match(s.buyer_code, /^B\d{4}$/);
  const c = await one("select instagram, full_name, phone, email, area, country, address from customers where profile_id = $1", [U.id]);
  assert.deepEqual(c, { instagram: "new.bidder", full_name: "New Bidder", phone: "+971501234567", email: "new@test.ae", area: "Dubai", country: "", address: "Villa 3, Street 9" });
  const r = await bid(U, await makeLot(await makeAuction()), 40000);
  assert.equal(r.leading, true);
  // a later change of details reaches the same buyer
  await as(U.id, () => db.query("select complete_profile('New Bidder', 'Oman', '@new.bidder', 'ar', true, 'Flat 4, Al Khuwair', 'Muscat', '+96891234567')"));
  const c2 = await one("select code, area, country, phone from customers where profile_id = $1", [U.id]);
  assert.deepEqual(c2, { code: s.buyer_code, area: "Muscat", country: "Oman", phone: "+96891234567" });
  // Supabase gives code sign-ups a random password: that isn't one the buyer chose
  await db.query("update auth.users set encrypted_password = 'random' where id = $1", [U.id]);
  assert.equal((await as(U.id, () => one("select my_status() s"))).s.has_password, false);
  await as(U.id, () => db.query("select mark_password_set()"));
  assert.equal((await as(U.id, () => one("select my_status() s"))).s.has_password, true);
  // a suspended account can't change its details
  await db.query("update profiles set suspended = true where id = $1", [U.id]);
  await expectError(as(U.id, () => db.query("select complete_profile('New Bidder', 'Oman', '@new.bidder', 'ar', true)")), "account_suspended");
  await db.query("update profiles set suspended = false where id = $1", [U.id]);
});

test("sign-up and Instagram buyers: linked only on a matching verified email or a verified mobile", async () => {
  await db.query("insert into customers (code, instagram, full_name, email) values ('B0901', 'known.buyer', 'Known Buyer', 'Known@Test.ae')");
  await db.query("insert into customers (code, instagram, full_name, phone) values ('B0902', 'other.buyer', 'Other Buyer', '+971509990002')");
  const K = await makeUser("known@test.ae", { verified: false });
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [K.id]);
  const s = await as(K.id, () => one("select complete_profile('Known Buyer', 'United Arab Emirates', '@Known.Buyer', 'en', true, 'Villa 7, Jumeirah', 'Dubai', '+971509990001') s")).then(x => x.s);
  assert.equal(s.buyer_code, "B0901");
  assert.equal((await one("select count(*)::int n from customers where lower(instagram) = 'known.buyer'")).n, 1);
  // typing a buyer's handle and their mobile number (unverified) isn't enough
  const X = await makeUser("imposter@test.ae", { verified: false });
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [X.id]);
  const s2 = await as(X.id, () => one("select complete_profile('Imp', 'United Arab Emirates', '@other.buyer', 'en', true, 'Villa 8, Jumeirah', 'Dubai', '+971509990002') s")).then(x => x.s);
  assert.equal(s2.buyer_code, null);
  assert.equal((await one("select profile_id from customers where code = 'B0902'")).profile_id, null);
  assert.equal((await one("select count(*)::int n from customers where lower(instagram) = 'other.buyer'")).n, 1);
  // ...but a mobile number staff verified is
  await db.query("update profiles set phone_verified_at = now() where id = $1", [X.id]);
  assert.equal((await as(X.id, () => one("select complete_profile('Imp', 'United Arab Emirates', '@other.buyer', 'en', true, 'Villa 8, Jumeirah', 'Dubai', '+971509990002') s"))).s.buyer_code, "B0902");
  // another account's handle, not checked by staff yet: no error (it waits for staff), no second buyer
  const Y = await makeUser("second@test.ae", { verified: false });
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [Y.id]);
  const s3 = await as(Y.id, () => one("select complete_profile('Second', 'United Arab Emirates', '@known.buyer', 'en', true, 'Villa 9, Jumeirah', 'Dubai', '+971509990004') s")).then(x => x.s);
  assert.equal(s3.buyer_code, null);
  assert.equal((await one("select count(*)::int n from customers where lower(instagram) = 'known.buyer'")).n, 1);
  // once staff confirm the handle is K's, it's taken
  await db.query("update profiles set instagram_confirmed = true where id = $1", [K.id]);
  await db.query("update profiles set instagram = null where id = $1", [Y.id]);
  await expectError(as(Y.id, () => db.query("select complete_profile('Second', 'United Arab Emirates', '@known.buyer', 'en', true, 'Villa 9, Jumeirah', 'Dubai', '+971509990004')")), "instagram_taken");
  // buyer codes keep going past B9999
  await db.query("insert into customers (code, full_name) values ('B9999', 'Last four-digit buyer')");
  const Z = await makeUser("tenk@test.ae", { verified: false });
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [Z.id]);
  assert.equal((await as(Z.id, () => one("select complete_profile('Ten Thousand', 'United Arab Emirates', '@ten.k', 'en', true, 'Villa 10, Jumeirah', 'Dubai', '+971509990005') s"))).s.buyer_code, "B10000");
});

test("pre-bids only open at the set time and never on drafts", async () => {
  const lotLater = await makeLot(await makeAuction({ opensInMin: 30 }));
  await expectError(bid(A, lotLater, 40000), "bidding_not_open");
  const lotDraft = await makeLot(await makeAuction({ status: "draft" }));
  await expectError(bid(A, lotDraft, 40000), "bidding_not_open");
});

test("first bid at the starting price, then any amount above the current bid", async () => {
  const lot = await makeLot(await makeAuction());
  await expectError(bid(A, lot, 39000), "bid_too_low:40000");
  const r = await bid(A, lot, 40000);
  assert.equal(r.price, 40000);
  assert.equal(r.leading, true);
  await expectError(bid(B, lot, 40000), "bid_too_low:40001");
  await expectError(bid(A, lot, 42000), "already_leading");
  const r2 = await bid(B, lot, 40250);
  assert.equal(r2.price, 40250);
  assert.equal((await lotRow(lot)).leader_paddle, B.paddle);
  const r3 = await staffBid(S, lot, 40251, { ig: "@quick.raise" });
  assert.equal(r3.price, 40251);
});

test("a max bid still answers a free-amount bid with one bid step, up to its limit", async () => {
  const lot = await makeLot(await makeAuction(), { start: 10000, reserve: 50000 });
  await bid(A, lot, 20000, "max");
  assert.equal((await lotRow(lot)).current_bid, 10000);
  const r = await bid(B, lot, 12345);
  assert.equal(r.leading, false);
  assert.equal(r.price, 12345 + 500);
  const r2 = await bid(B, lot, 19999);
  assert.equal(r2.leading, false);
  assert.equal(r2.price, 20000);
});

test("delivery address: saved at sign-up, kept when not sent, and shown to the bidder only", async () => {
  const P = await makeUser("addr@test.ae");
  const s1 = await as(P.id, () => one("select complete_profile('Addr Person', 'United Arab Emirates', '@addr.person', 'en', true, 'Villa 12, Street 4, Al Barsha', 'Dubai') as s")).then(x => x.s);
  assert.equal(s1.address, "Villa 12, Street 4, Al Barsha");
  assert.equal(s1.city, "Dubai");
  const s2 = await as(P.id, () => one("select complete_profile('Addr Person', 'United Arab Emirates', '@addr.person', 'en', true) as s")).then(x => x.s);
  assert.equal(s2.address, "Villa 12, Street 4, Al Barsha");
  await db.query("set role authenticated");
  try {
    const seen = await as(A.id, () => all("select address from profiles where id = $1", [P.id]));
    assert.equal(seen.length, 0);
  } finally {
    await db.query("reset role");
  }
});

test("lots can start at 0 with no estimates: first bid from AED 1, a lone max bid holds at AED 1", async () => {
  const auc = await makeAuction();
  lotNo += 1;
  const lot = (await one(
    `insert into lots (auction_id, lot_number, brand, model, start_price, no_reserve) values ($1, $2, 'Tudor', 'Ranger', 0, true) returning id`,
    [auc, lotNo]
  )).id;
  await db.query("insert into lot_private (lot_id) values ($1)", [lot]);
  const row = await lotRow(lot);
  assert.equal(row.estimate_low, null);
  assert.equal(row.start_price, 0);
  await expectError(bid(A, lot, 0), "invalid_amount");
  const r = await bid(A, lot, 20000, "max");
  assert.equal(r.price, 1);
  const r2 = await bid(B, lot, 750);
  assert.equal(r2.leading, false);
  assert.equal(r2.price, 800);
  await expectError(db.query("update lots set start_price = -1 where id = $1", [lot]), "new row for relation");
  await expectError(db.query("update lots set estimate_low = 5000, estimate_high = 4000 where id = $1", [lot]), "new row for relation");
  await db.query("update lots set estimate_low = 5000, estimate_high = null where id = $1", [lot]);
});

test("several admins are allowed (0011); staff logins are unique", async () => {
  const X = await makeUser("admin2@test.ae");
  const Y = await makeUser("staffy@test.ae");
  await db.query("update profiles set role = 'admin' where id = $1", [X.id]);
  await db.query("update profiles set role = 'admin' where id = $1", [Y.id]);
  assert.ok(Number((await one("select count(*) n from profiles where role = 'admin'")).n) >= 2);
  // admins are staff for every staff-only rule
  await db.query("select set_config('test.uid', $1, false)", [Y.id]);
  await db.exec("set role authenticated");
  try {
    assert.equal((await one("select public.is_staff() ok")).ok, true);
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('test.uid', '', false)");
  }
  // 0011 can be run again
  const sql = readFileSync(new URL("0011_several_admins.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  await db.query("update profiles set role = 'staff', staff_login = 'ahmed' where id = $1", [X.id]);
  await db.query("update profiles set role = 'staff' where id = $1", [Y.id]);
  await expectError(db.query("update profiles set staff_login = 'ahmed' where id = $1", [Y.id]), "duplicate key value");
});

test("international card fee (0012): 5% by default, an invoice's choice is checked, links remember it, safe to run again", async () => {
  assert.equal(Number((await one("select card_fee_intl_pct from office_settings where id = 1")).card_fee_intl_pct), 5);
  await db.query("insert into invoice_adjustments (invoice_no, card_scope) values ('TS901-B0001', 'intl')");
  await expectError(db.query("update invoice_adjustments set card_scope = 'abroad' where invoice_no = 'TS901-B0001'"), "new row for relation");
  await db.query("insert into invoice_adjustments (invoice_no, delivery_fee) values ('TS901-B0001', 60) on conflict (invoice_no) do update set delivery_fee = excluded.delivery_fee");
  assert.equal((await one("select card_scope from invoice_adjustments where invoice_no = 'TS901-B0001'")).card_scope, "intl"); // other edits leave it alone
  const sql = readFileSync(new URL("0012_card_fees.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  await db.query("insert into card_links (kind, invoice_no, amount, card_amount, intl) values ('Invoice', 'TS901-B0001', 1000, 1050, true)");
  assert.equal((await one("select intl from card_links where invoice_no = 'TS901-B0001'")).intl, true);
  assert.equal((await one("select card_scope from invoice_adjustments where invoice_no = 'TS901-B0001'")).card_scope, "intl");
  await db.query("delete from card_links where invoice_no = 'TS901-B0001'");
  await db.query("delete from invoice_adjustments where invoice_no = 'TS901-B0001'");
});

test("international delivery (0013): AED 150 from the day it's run, can be emptied, never negative, safe to run again", async () => {
  const row = await one("select intl_fee, intl_fee_from = current_date as today from office_settings where id = 1");
  assert.equal(Number(row.intl_fee), 150);
  assert.equal(row.today, true);
  await db.query("update office_settings set intl_fee = null where id = 1");
  await expectError(db.query("update office_settings set intl_fee = -5 where id = 1"), "new row for relation");
  const sql = readFileSync(new URL("0013_intl_delivery.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  assert.equal((await one("select intl_fee from office_settings where id = 1")).intl_fee, null); // running it again keeps the setting
  await db.query("update office_settings set intl_fee = 150 where id = 1");
});

test("private sales (0014): sale, watches and payments, checks, one sale per intake watch, own accounts, safe to run again", async () => {
  const c = (await one("insert into customers (code, instagram) values ('B9701', 'private.buyer') returning id")).id;
  const sel = (await one("insert into sellers (code, name, kind) values ('S970', 'Private consignor', 'consignment') returning id")).id;
  const it = (await one("insert into intake_items (receipt_no, item_id, position, seller_id, brand) values ('CR-0970', 'CR-0970-01', 1, $1, 'Omega') returning id", [sel])).id;
  const sale = (await one("insert into private_sales (no, customer_id) values ('PS-0970', $1) returning id, status, sale_date is not null as dated", [c]));
  assert.equal(sale.status, "open");
  assert.equal(sale.dated, true);
  await db.query("insert into private_items (sale_id, seller_id, intake_item_id, brand, price, seller_net) values ($1, $2, $3, 'Omega', 9000, 8000)", [sale.id, sel, it]);
  await expectError(db.query("insert into private_items (sale_id, brand, price) values ($1, 'X', -1)", [sale.id]), "new row for relation");
  await expectError(db.query("insert into private_items (sale_id, brand, price, seller_net) values ($1, 'X', 100, 200)", [sale.id]), "new row for relation");
  await expectError(db.query("insert into private_items (sale_id, intake_item_id, brand, price) values ($1, $2, 'Again', 100)", [sale.id, it]), "duplicate key");
  await expectError(db.query("update private_sales set status = 'gone' where id = $1", [sale.id]), "new row for relation");
  await expectError(db.query("update private_sales set delivery = 'Drone' where id = $1", [sale.id]), "new row for relation");
  await db.query("insert into private_payments (sale_id, method, amount) values ($1, 'Bank transfer', 9030)", [sale.id]);
  await expectError(db.query("insert into private_payments (sale_id, method, amount) values ($1, 'Cash', 0)", [sale.id]), "new row for relation");
  await expectError(db.query("insert into private_payments (sale_id, kind, method, amount) values ($1, 'Deposit', 'Cash', 5)", [sale.id]), "new row for relation");
  await expectError(db.query("insert into private_sales (no) values ('PS-0970')"), "duplicate key");
  // a sale with money on it can't be deleted (cancel it instead); its watches go with it when it can
  await expectError(db.query("delete from private_sales where id = $1", [sale.id]), "update or delete");
  const codes = (await all("select code from acct_accounts where code in ('1110', '2110', '4020', '4120', '4220', '4320', '4420', '4520', '4620', '5020')")).map(r => r.code);
  assert.equal(codes.length, 10);
  const sql = readFileSync(new URL("0014_private_sales.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  assert.equal(Number((await one("select count(*) from private_items where sale_id = $1", [sale.id])).count), 1);
  await db.query("delete from private_payments where sale_id = $1", [sale.id]);
  await db.query("delete from private_sales where id = $1", [sale.id]);
  assert.equal(Number((await one("select count(*) from private_items where sale_id = $1", [sale.id])).count), 0);
  await db.query("delete from intake_items where id = $1", [it]);
  await db.query("delete from sellers where id = $1", [sel]);
  await db.query("delete from customers where id = $1", [c]);
});

test("cash on delivery is an allowed payment method and defaults to a 10 dirham fee", async () => {
  assert.equal((await one("select cod_fee from settings where id = 1")).cod_fee, 10);
  const auc = await makeAuction();
  const lot = await makeLot(auc, { noReserve: true });
  await bid(A, lot, 40000);
  await closeLot(lot);
  await db.query("update profiles set address = 'Office 5, Gate Village', city = 'Dubai' where id = $1", [A.id]);
  const inv = (await one("select finalize_lot($1) as id", [lot])).id;
  const addr = await one("select delivery_address, delivery_city from invoices where id = $1", [inv]);
  assert.equal(addr.delivery_address, "Office 5, Gate Village");
  assert.equal(addr.delivery_city, "Dubai");
  await db.query("update profiles set address = 'Villa 1, Street 2', city = 'Dubai' where id = $1", [A.id]);
  // Cash on delivery is for deliveries within the UAE only.
  await expectError(db.query("update invoices set cod_fee = 10, cod_requested_at = now(), delivery_country = 'Oman' where id = $1", [inv]), "new row for relation \"invoices\" violates check constraint \"invoices_cod_uae_check");
  await db.query("update invoices set method = 'cod', cod_fee = 10, cod_requested_at = now(), delivery_country = 'United Arab Emirates' where id = $1", [inv]);
  const row = await one("select amount + cod_fee as total from invoices where id = $1", [inv]);
  assert.equal(row.total, 40010);
  await expectError(db.query("update invoices set method = 'cheque' where id = $1", [inv]), "new row for relation");
});

test("a max bid answers one step at a time", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(A, lot, 40000);
  const r = await bid(B, lot, 47000, "max");
  assert.equal(r.price, 41000);
  assert.equal(r.leading, true);
  const r2 = await bid(A, lot, 45000);
  assert.equal(r2.price, 46000);
  assert.equal(r2.leading, false);
  assert.equal((await lotRow(lot)).leader_paddle, B.paddle);
});

test("ties go to whoever committed first", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(B, lot, 47000, "max");
  await bid(A, lot, 47000);
  const l = await lotRow(lot);
  assert.equal(l.current_bid, 47000);
  assert.equal(l.leader_paddle, B.paddle);
  const steps = await ladder(lot);
  assert.deepEqual(steps.slice(-2).map(s => [s.amount, s.paddle]), [[47000, A.paddle], [47000, B.paddle]]);
});

test("two max bids: the higher wins one step above the other", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(B, lot, 47000, "max");
  assert.equal((await lotRow(lot)).current_bid, 40000);
  const r = await bid(C, lot, 60000, "max");
  assert.equal(r.price, 48000);
  const steps = await ladder(lot);
  assert.deepEqual(steps.map(s => [s.amount, s.paddle]), [[40000, B.paddle], [47000, B.paddle], [48000, C.paddle]]);
});

test("equal max bids: the earlier one leads at that amount", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(B, lot, 52000, "max");
  await bid(C, lot, 52000, "max");
  const l = await lotRow(lot);
  assert.equal(l.current_bid, 52000);
  assert.equal(l.leader_paddle, B.paddle);
});

test("a max bid can win by less than a full step", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(B, lot, 50500, "max");
  await bid(A, lot, 50000);
  const l = await lotRow(lot);
  assert.equal(l.current_bid, 50500);
  assert.equal(l.leader_paddle, B.paddle);
});

test("raising your own max bid keeps the price; lowering it is refused", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(A, lot, 40000);
  await bid(A, lot, 50000, "max");
  assert.equal((await lotRow(lot)).current_bid, 40000);
  await expectError(bid(A, lot, 45000, "max"), "max_not_higher:50000");
  await bid(A, lot, 60000, "max");
  assert.equal((await lotRow(lot)).current_bid, 40000);
  const r = await bid(B, lot, 55000);
  assert.equal(r.price, 57500); // steps are 2,500 from 50,000
  assert.equal((await lotRow(lot)).leader_paddle, A.paddle);
});

test("a max bid above the reserve jumps straight to the reserve (pure sale)", async () => {
  const lot = await makeLot(await makeAuction(), { start: 40000, reserve: 46000 });
  const r = await bid(A, lot, 50000, "max");
  assert.equal(r.price, 46000);
  assert.equal(r.pure, true);
  assert.equal((await lotRow(lot)).reserve_met, true);
});

test("a max bid below the reserve does not reach it", async () => {
  const lot = await makeLot(await makeAuction(), { start: 40000, reserve: 46000 });
  await bid(A, lot, 44000, "max");
  const l = await lotRow(lot);
  assert.equal(l.current_bid, 40000);
  assert.equal(l.reserve_met, false);
});

test("a straight bid that meets the reserve makes it a pure sale", async () => {
  const lot = await makeLot(await makeAuction(), { start: 40000, reserve: 46000 });
  await bid(A, lot, 40000);
  assert.equal((await bid(B, lot, 45000)).pure, false);
  assert.equal((await bid(A, lot, 46000)).pure, true);
});

test("sudden death: no bids once the timer has ended", async () => {
  const lot = await makeLot(await makeAuction());
  await db.query("update lots set ends_at = now() + interval '30 seconds' where id = $1", [lot]);
  await bid(A, lot, 40000);
  await closeLot(lot);
  await expectError(bid(B, lot, 41000), "lot_closed");
  await expectError(staffBid(S, lot, 41000, { ig: "late_bidder" }), "lot_closed");
});

test("only staff can type in bids or run the block", async () => {
  const lot = await makeLot(await makeAuction());
  await expectError(staffBid(A, lot, 40000, { ig: "someone" }), "staff_only");
  await expectError(action(A, lot, "block"), "staff_only");
  await expectError(as(A.id, () => db.query("select finalize_lot($1)", [lot])), "staff_only");
});

test("Instagram bids: unknown handles stay as handles; a handle can't outbid itself", async () => {
  const lot = await makeLot(await makeAuction());
  const r = await staffBid(S, lot, 40000, { ig: "@Watch.Fan" });
  assert.equal(r.leader_paddle, null);
  const l = await lotRow(lot);
  assert.equal(l.leader_via, "instagram");
  const h = await all("select ig_handle, entered_by from bids where lot_id = $1", [lot]);
  assert.equal(h[0].ig_handle, "watch.fan");
  assert.equal(h[0].entered_by, S.id);
  await expectError(staffBid(S, lot, 41000, { ig: "watch.fan" }), "already_leading");
  await expectError(staffBid(S, lot, 41000, { paddle: 99999, via: "phone" }), "unknown_paddle");
  await expectError(staffBid(S, lot, 50000, { ig: "watch.fan", kind: "max" }), "max_needs_paddle");
});

test("a confirmed Instagram handle is credited to that bidder's paddle", async () => {
  await db.query("update profiles set instagram = 'a.collector', instagram_confirmed = true where id = $1", [A.id]);
  const lot = await makeLot(await makeAuction());
  const r = await staffBid(S, lot, 40000, { ig: "@A.Collector" });
  assert.equal(r.leader_paddle, A.paddle);
  await expectError(bid(A, lot, 41000), "already_leading");
});

test("website max bids answer Instagram bids", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(B, lot, 45000, "max");
  const r = await staffBid(S, lot, 42000, { ig: "fast.fingers" });
  assert.equal(r.price, 43000);
  assert.equal((await lotRow(lot)).leader_paddle, B.paddle);
});

test("suspended bidders can't bid and their max bids stop counting", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(C, lot, 70000, "max");
  await db.query("update profiles set suspended = true where id = $1", [C.id]);
  await expectError(bid(C, lot, 50000), "account_suspended");
  await bid(A, lot, 41000);
  assert.equal((await lotRow(lot)).leader_paddle, A.paddle);
  await db.query("update profiles set suspended = false where id = $1", [C.id]);
});

test("live controls: block, start, one live lot at a time, hammer, reopen", async () => {
  const auc = await makeAuction();
  const lot1 = await makeLot(auc, { noReserve: true });
  const lot2 = await makeLot(auc);
  await expectError(action(S, lot1, "start"), "not_on_block");
  await action(S, lot1, "block");
  const started = await action(S, lot1, "start");
  const secs = (new Date(started.ends_at) - Date.now()) / 1000;
  assert.ok(secs > 170 && secs <= 181, `timer was ${secs}s`);
  await expectError(action(S, lot1, "start"), "timer_already_used");
  await expectError(action(S, lot2, "block"), "another_lot_live");
  await action(S, lot1, "stop");
  assert.equal((await lotRow(lot1)).ends_at, null);
  await action(S, lot1, "start");
  await action(S, lot1, "restart");
  await bid(A, lot1, 40000);
  await action(S, lot1, "hammer");
  await expectError(bid(B, lot1, 41000), "lot_closed");
  await action(S, lot2, "block");
  await action(S, lot2, "clear");
  assert.equal((await one("select block_lot_id from auctions where id = $1", [auc])).block_lot_id, null);
});

test("timers: settings default, then the auction's, then the lot's own; never changed while running", async () => {
  const auc = await makeAuction();
  const [l1, l2, l3, l4] = [await makeLot(auc), await makeLot(auc), await makeLot(auc), await makeLot(auc)];
  const near = (r, s) => assert.ok(Math.abs(secsLeft(r) - s) < 3, `expected about ${s}s, got ${secsLeft(r)}s`);

  await db.query("update settings set timer_seconds = 150 where id = 1");
  await action(S, l1, "block");
  near(await action(S, l1, "start"), 150);
  await action(S, l1, "hammer");

  await db.query("update auctions set timer_seconds = 120 where id = $1", [auc]);
  await action(S, l2, "block");
  near(await action(S, l2, "start"), 120);
  await expectError(action(S, l2, "set_timer", 300), "timer_running");
  near(await action(S, l2, "restart", 90), 90);
  assert.equal((await lotRow(l2)).timer_seconds, 90);
  await action(S, l2, "hammer");

  await action(S, l3, "block", 45);
  assert.equal((await lotRow(l3)).timer_seconds, 45);
  await action(S, l3, "set_timer", 60);
  near(await action(S, l3, "start"), 60);
  await action(S, l3, "hammer");

  await action(S, l4, "block");
  await expectError(action(S, l4, "set_timer", 5), "invalid_timer");
  await expectError(action(S, l4, "start", 7200), "invalid_timer");
  await action(S, l4, "set_timer", 200);
  await action(S, l4, "set_timer", null);
  near(await action(S, l4, "start"), 120);
  await action(S, l4, "hammer");
  await expectError(as(A.id, () => one("select staff_lot_action($1, 'set_timer', 60)", [l4])), "staff_only");
  await expectError(db.query("update auctions set timer_seconds = 5 where id = $1", [auc]), "new row for relation");
  await db.query("update settings set timer_seconds = 180 where id = 1");
});

test("invoices: created once for sold lots, due in working days from the day it's sent", async () => {
  // Saturday 26 September 2026: three working days later is Wednesday 30th.
  assert.equal((await one("select add_working_days('2026-09-26', 3)::text d")).d, "2026-09-30");
  const auc = await makeAuction();
  const lot = await makeLot(auc, { reserve: 46000 });
  await bid(A, lot, 40000);
  await bid(B, lot, 47000);
  // Won on 26 September, invoice sent today: the deadline counts from today.
  await db.query("update lots set ends_at = '2026-09-26 16:05:00+04' where id = $1", [lot]);
  const id1 = (await one("select finalize_lot($1) id", [lot])).id;
  const id2 = (await one("select finalize_lot($1) id", [lot])).id;
  assert.ok(id1);
  assert.equal(id1, id2);
  const inv = await one("select number, amount, bidder_id, due_date::text due, status, length(pay_token) tl from invoices where id = $1", [id1]);
  assert.equal(inv.amount, 47000);
  assert.equal(inv.bidder_id, B.id);
  const expected = (await one("select add_working_days((now() at time zone 'Asia/Dubai')::date, 3)::text d")).d;
  assert.equal(inv.due, expected);
  assert.equal(inv.status, "unpaid");
  assert.equal(inv.tl, 48);
  assert.match(inv.number, /^TS-\d{3}-\d{3}$/);
});

test("no invoice when the reserve isn't met; making it a pure sale sells it", async () => {
  const auc = await makeAuction();
  const lot = await makeLot(auc, { reserve: 46000 });
  await bid(A, lot, 40000);
  await closeLot(lot);
  assert.equal((await one("select finalize_lot($1) id", [lot])).id, null);
  const lot2 = await makeLot(auc, { reserve: 46000 });
  await bid(A, lot2, 40000);
  await action(S, lot2, "pure");
  assert.equal((await lotRow(lot2)).made_pure, true);
  await closeLot(lot2);
  assert.ok((await one("select finalize_lot($1) id", [lot2])).id);
});

test("no-reserve lots sell at any price; Instagram winners are invoiced by handle", async () => {
  const lot = await makeLot(await makeAuction(), { start: 3500, noReserve: true });
  await staffBid(S, lot, 3500, { ig: "@Bargain.Hunter" });
  await closeLot(lot);
  const ids = (await all("select finalize_due_lots() id")).map(r => r.id);
  assert.ok(ids.length >= 1);
  const inv = await one("select bidder_id, ig_handle, amount from invoices where lot_id = $1", [lot]);
  assert.equal(inv.bidder_id, null);
  assert.equal(inv.ig_handle, "bargain.hunter");
  assert.equal(inv.amount, 3500);
});

test("reopening voids an unpaid invoice; a paid one blocks reopening", async () => {
  const auc = await makeAuction();
  const lot = await makeLot(auc, { noReserve: true });
  await bid(A, lot, 40000);
  await action(S, lot, "block");
  await action(S, lot, "hammer");
  const inv = (await one("select finalize_lot($1) id", [lot])).id;
  await action(S, lot, "reopen");
  assert.equal((await one("select status from invoices where id = $1", [inv])).status, "void");
  assert.equal((await lotRow(lot)).ends_at, null);
  await bid(B, lot, 41000);
  await action(S, lot, "hammer");
  const inv2 = (await one("select finalize_lot($1) id", [lot])).id;
  assert.notEqual(inv2, inv);
  await db.query("update invoices set status = 'paid' where id = $1", [inv2]);
  await expectError(action(S, lot, "reopen"), "invoice_paid");
});

test("my_status reports verification for the signed-in bidder only", async () => {
  const s = await as(A.id, () => one("select my_status() s")).then(x => x.s);
  assert.equal(s.paddle, A.paddle);
  assert.equal(s.verified, true);
  assert.equal((await as(null, () => one("select my_status() s"))).s, null);
});

test("privacy: browsers read public lots but never reserves, max bids, bids or invoices", async () => {
  const pub = await makeAuction();
  const draft = await makeAuction({ status: "draft" });
  const lot = await makeLot(pub);
  await makeLot(draft);
  await bid(B, lot, 45000, "max");
  await db.exec("set role anon");
  try {
    const lots = await all("select id, auction_id from lots");
    assert.ok(lots.some(l => l.id === lot));
    assert.ok(!lots.some(l => l.auction_id === draft));
    assert.equal((await all("select * from lot_private")).length, 0);
    assert.equal((await all("select * from max_bids")).length, 0);
    assert.equal((await all("select * from bids")).length, 0);
    assert.equal((await all("select * from invoices")).length, 0);
    assert.equal((await all("select * from profiles")).length, 0);
    const hist = await all("select * from lot_bid_history($1)", [lot]);
    assert.equal(hist.length, 1);
    assert.deepEqual(Object.keys(hist[0]).sort(), ["amount", "created_at", "is_auto", "paddle", "via"]);
    await expectError(db.query("insert into bids (lot_id, amount, paddle, via, bidder_id) values ($1, 999999, 1, 'web', $2)", [lot, A.id]), "permission denied");
    await expectError(db.query("update lots set current_bid = 1 where id = $1", [lot]), "permission denied");
  } finally {
    await db.exec("reset role");
  }
});

test("privacy: a signed-in bidder sees only their own bids, max bids and profile", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 90000 });
  await bid(A, lot, 40000);
  await bid(B, lot, 50000, "max");
  await db.query("select set_config('test.uid', $1, false)", [A.id]);
  await db.exec("set role authenticated");
  try {
    const bids = await all("select bidder_id from bids where lot_id = $1", [lot]);
    assert.ok(bids.length >= 1 && bids.every(b => b.bidder_id === A.id));
    assert.equal((await all("select * from max_bids where lot_id = $1", [lot])).length, 0);
    const profs = await all("select id from profiles");
    assert.deepEqual(profs.map(p => p.id), [A.id]);
    await expectError(db.query("update profiles set role = 'admin' where id = $1", [A.id]), "permission denied");
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('test.uid', '', false)");
  }
});

test("staff can read private lot data through row security", async () => {
  const lot = await makeLot(await makeAuction(), { reserve: 77000 });
  await db.query("select set_config('test.uid', $1, false)", [S.id]);
  await db.exec("set role authenticated");
  try {
    const p = await one("select reserve from lot_private where lot_id = $1", [lot]);
    assert.equal(p.reserve, 77000);
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('test.uid', '', false)");
  }
});

// ───────────── back office (0006) ─────────────

test("back office: staff-only tables, bidders see nothing and nobody writes from the browser", async () => {
  const c = await one("insert into customers (code, instagram, full_name) values ('B9001', 'test.buyer', 'Test Buyer') returning id");
  await db.query("insert into ledger (kind, customer_id, invoice_no, method, amount) values ('Payment', $1, 'TS001-B9001', 'Cash', 500)", [c.id]);
  for (const [uid, sees] of [[A.id, 0], [S.id, 1]]) {
    await db.query("select set_config('test.uid', $1, false)", [uid]);
    await db.exec("set role authenticated");
    try {
      assert.equal((await all("select id from customers where code = 'B9001'")).length, sees);
      assert.equal((await all("select id from ledger where invoice_no = 'TS001-B9001'")).length, sees);
      assert.equal((await all("select id from office_settings")).length, sees);
      await expectError(db.query("insert into ledger (kind, method, amount) values ('Deposit', 'Cash', 1)"), "permission denied");
      await expectError(db.query("update customers set full_name = 'x'"), "permission denied");
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('test.uid', '', false)");
    }
  }
});

test("back office: checks on amounts and kinds; workbook rows are matched, not doubled", async () => {
  await expectError(db.query("insert into ledger (kind, method, amount) values ('Payment', 'Cash', 0)"), "new row for relation \"ledger\" violates check constraint");
  await expectError(db.query("insert into ledger (kind, method, amount) values ('Gift', 'Cash', 5)"), "new row for relation \"ledger\" violates check constraint");
  const up = "insert into ledger (import_ref, kind, method, amount) values ('wb:pay:7', 'Deposit', 'Cash', $1) on conflict (import_ref) do update set amount = excluded.amount";
  await db.query(up, [100]);
  await db.query(up, [150]);
  const rows = await all("select amount from ledger where import_ref = 'wb:pay:7'");
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].amount), 150);
  const s = await one("select brand_name, fee_pct, hours_to_pay, card_fee_methods from office_settings where id = 1");
  assert.equal(s.brand_name, "DXB Watch × The Time Souk");
  assert.equal(Number(s.fee_pct), 7.5);
  assert.deepEqual(s.card_fee_methods, ["Card link (Ziina)"]);
  assert.equal((await one("select kind from sellers where code = 'TS'")).kind, "own");
});

test("back office: 0006 can be run again safely", async () => {
  const sql = readFileSync(new URL("0006_back_office.sql", migrationsDir), "utf8");
  await db.exec(sql.replace(/^notify pgrst.*$/m, ""));
  await db.exec(sql.replace(/^notify pgrst.*$/m, ""));
  assert.equal((await one("select count(*)::int n from office_settings")).n, 1);
  assert.equal((await one("select count(*)::int n from sellers where code = 'TS'")).n, 1);
  assert.equal((await one("select count(*)::int n from customers where code = 'B9001'")).n, 1);
});

// ───────────── accounting (0007) ─────────────

const post = (entry, lines) => one("select acct_post($1::jsonb, $2::jsonb) as id", [JSON.stringify(entry), JSON.stringify(lines)]).then(r => r.id);

test("accounting: balanced entries only, from known accounts", async () => {
  const id = await post({ entry_date: "2026-10-20", kind: "expense", memo: "Courier", payee: "Aramex" }, [
    { account_code: "6010", debit: 95.24 },
    { account_code: "1300", debit: 4.76 },
    { account_code: "1020", credit: 100 }
  ]);
  const lines = await all("select account_code, debit::float, credit::float from acct_lines where entry_id = $1 order by id", [id]);
  assert.equal(lines.length, 3);
  assert.equal((await one("select kind from acct_entries where id = $1", [id])).kind, "expense");
  await expectError(post({ entry_date: "2026-10-20" }, [{ account_code: "6010", debit: 10 }, { account_code: "1020", credit: 9 }]), "acct: debits");
  await expectError(post({ entry_date: "2026-10-20" }, [{ account_code: "6010", debit: 10 }]), "acct: an entry needs");
  await expectError(post({ entry_date: "2026-10-20" }, [{ account_code: "9999", debit: 10 }, { account_code: "1020", credit: 10 }]), "acct: account 9999");
  await expectError(post({ entry_date: "2026-10-20" }, [{ account_code: "6010", debit: 10, credit: 10 }, { account_code: "1020", credit: 10 }]), "acct: each line");
  await expectError(post({ entry_date: "2026-10-20", kind: "gift" }, [{ account_code: "6010", debit: 10 }, { account_code: "1020", credit: 10 }]), "new row for relation \"acct_entries\" violates check constraint");
  // nothing half-saved from the failures
  assert.equal((await one("select count(*)::int n from acct_entries")).n, 1);
});

test("accounting: closed books refuse new and voided entries on or before the date", async () => {
  const id = await post({ entry_date: "2026-09-30" }, [{ account_code: "3100", debit: 500 }, { account_code: "1010", credit: 500 }]);
  await db.query("update office_settings set acct_lock_date = '2026-09-30' where id = 1");
  try {
    await expectError(post({ entry_date: "2026-09-30" }, [{ account_code: "6010", debit: 1 }, { account_code: "1020", credit: 1 }]), "acct: the books are closed");
    await expectError(db.query("select acct_void($1, 'x')", [id]), "acct: the books are closed");
    await post({ entry_date: "2026-10-01" }, [{ account_code: "6010", debit: 1 }, { account_code: "1020", credit: 1 }]);
  } finally {
    await db.query("update office_settings set acct_lock_date = null where id = 1");
  }
  await db.query("select acct_void($1, 'typed twice')", [id]);
  assert.equal((await one("select void from acct_entries where id = $1", [id])).void, true);
});

test("accounting: staff read, bidders see nothing, nobody posts from the browser", async () => {
  for (const [uid, sees] of [[A.id, 0], [S.id, 1]]) {
    await db.query("select set_config('test.uid', $1, false)", [uid]);
    await db.exec("set role authenticated");
    try {
      assert.equal((await all("select code from acct_accounts where code = '1020'")).length, sees);
      assert.equal((await all("select id from acct_entries limit 1")).length, sees);
      await expectError(post({ entry_date: "2026-10-21" }, [{ account_code: "6010", debit: 1 }, { account_code: "1020", credit: 1 }]), "permission denied");
      await expectError(db.query("insert into acct_accounts (code, name, type) values ('7777', 'x', 'expense')"), "permission denied");
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('test.uid', '', false)");
    }
  }
  const s = await one("select acct_methods->>'Cash' cash, acct_payout_default from office_settings where id = 1");
  assert.equal(s.cash, "1010");
  assert.equal(s.acct_payout_default, "1020");
});

test("accounting: 0007 can be run again safely", async () => {
  const sql = readFileSync(new URL("0007_accounting.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  assert.equal((await one("select count(*)::int n from acct_accounts where code = '1100'")).n, 1);
  assert.ok((await one("select count(*)::int n from acct_entries")).n >= 2);
});

// ───────────── Instagram-only, demo auction, direct payments (0008) ─────────────

test("0008: can be run again safely, and adds its columns", async () => {
  const sql = readFileSync(new URL("0008_office_extras.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  const cols = await all(
    `select table_name || '.' || column_name c from information_schema.columns
      where (table_name, column_name) in (('auctions','instagram'), ('auctions','demo'), ('customers','demo'), ('sellers','demo'), ('ledger','paid_to_seller_id'), ('lot_private','payout_amount'))`
  );
  assert.equal(cols.length, 6);
});

test("0008: an Instagram-only auction stays off the website; a demo auction can never be published", async () => {
  const a = await makeAuction({ status: "draft" });
  await db.query("update auctions set instagram = true where id = $1", [a]);
  const lot = await makeLot(a);
  // bidders see neither the auction nor its lots; staff see both
  for (const [uid, sees] of [[A.id, 0], [S.id, 1]]) {
    await db.query("select set_config('test.uid', $1, false)", [uid]);
    await db.exec("set role authenticated");
    try {
      const seen = await one("select (select count(*)::int from auctions where id = $1) a, (select count(*)::int from lots where id = $2) l", [a, lot]);
      assert.deepEqual([seen.a, seen.l], [sees, sees]);
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('test.uid', '', false)");
    }
  }
  await expectError(bid(A, lot, 1000), "bidding_not_open");
  // the demo auction
  const d = (await one(
    `insert into auctions (number, sale_date, prebid_opens_at, live_starts_at, status, demo)
     values (999, current_date, now() - interval '1 day', now() + interval '1 hour', 'draft', true) returning id`
  )).id;
  await expectError(db.query("update auctions set status = 'published' where id = $1", [d]), "new row for relation \"auctions\" violates check constraint \"auctions_demo_draft\"");
  await db.query("delete from auctions where id = $1", [d]);
});

test("0008: a payment to the seller directly names the seller, who can't be deleted while it exists", async () => {
  const s = (await one("insert into sellers (code, name, kind) values ('S900', 'Test consignor', 'consignment') returning id")).id;
  const c = (await one("insert into customers (code, instagram) values ('B9801', 'direct.buyer') returning id")).id;
  await db.query(
    "insert into ledger (kind, customer_id, invoice_no, method, amount, paid_to_seller_id) values ('Payment', $1, 'TS050-B9801', 'Paid to seller directly', 4000, $2)",
    [c, s]
  );
  await expectError(db.query("delete from sellers where id = $1", [s]), "update or delete on table \"sellers\" violates");
  await db.query("delete from ledger where customer_id = $1", [c]);
  await db.query("delete from customers where id = $1", [c]);
  await db.query("delete from sellers where id = $1", [s]);
});

test("the lots → auctions link has the name the back office's queries use (lots and auctions are linked twice)", async () => {
  const r = await all("select conname from pg_constraint where conrelid = 'public.lots'::regclass and confrelid = 'public.auctions'::regclass");
  assert.deepEqual(r.map(x => x.conname), ["lots_auction_id_fkey"]);
  const back = await all("select conname from pg_constraint where conrelid = 'public.auctions'::regclass and confrelid = 'public.lots'::regclass");
  assert.equal(back.length, 1); // block_lot_id: why a plain auctions(...) embed is ambiguous
});

test("deleting an auction takes its lots with it; intake watches stay, ready for another auction", async () => {
  const a = await makeAuction({ status: "draft" });
  const lot = await makeLot(a);
  const s = (await one("insert into sellers (code, name) values ('S950', 'Delete test') returning id")).id;
  const it = (await one("insert into intake_items (receipt_no, item_id, position, seller_id, brand) values ('CR-0950', 'CR-0950-01', 1, $1, 'Rolex') returning id", [s])).id;
  await db.query("update lot_private set intake_item_id = $1, seller_id = $2 where lot_id = $3", [it, s, lot]);
  await db.query("delete from auctions where id = $1", [a]);
  const left = await one("select (select count(*)::int from lots where id = $1) l, (select count(*)::int from lot_private where lot_id = $1) p, (select count(*)::int from intake_items where id = $2) i", [lot, it]);
  assert.deepEqual([left.l, left.p, left.i], [0, 0, 1]);
  await db.query("delete from intake_items where id = $1", [it]);
  await db.query("delete from sellers where id = $1", [s]);
});

test("a test auction's cancelled website invoices (and their payment attempts) can go before the auction does", async () => {
  const a = await makeAuction({ status: "draft" });
  const lot = await makeLot(a);
  const inv = (await one("insert into invoices (number, lot_id, auction_id, amount, due_date, status, void_reason) values ('T-99-1', $1, $2, 1000, current_date, 'void', 'Rehearsal reset') returning id", [lot, a])).id;
  await db.query("insert into payments (invoice_id, provider, amount) values ($1, 'ziina', 1000)", [inv]);
  await expectError(db.query("delete from auctions where id = $1", [a]), "update or delete on table \"auctions\" violates");
  await db.query("delete from invoices where auction_id = $1", [a]);
  await db.query("delete from auctions where id = $1", [a]);
  const left = await one("select (select count(*)::int from lots where id = $1) l, (select count(*)::int from payments p join invoices i on i.id = p.invoice_id where i.auction_id = $2) p", [lot, a]);
  assert.deepEqual([left.l, left.p], [0, 0]);
});

test("0009: seller settlements can be run again, staff read them, nobody writes them from the browser", async () => {
  const sql = readFileSync(new URL("0009_seller_settlements.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  const s = (await one("insert into sellers (code, name) values ('S960', 'Settle test') returning id")).id;
  await db.query("insert into seller_settlements (seller_id, amount, account_code) values ($1, -1000, '1020')", [s]);
  await expectError(db.query("insert into seller_settlements (seller_id, amount) values ($1, 0)", [s]), "new row for relation \"seller_settlements\" violates check constraint");
  await expectError(db.query("delete from sellers where id = $1", [s]), "update or delete on table \"sellers\" violates");
  for (const [uid, sees] of [[A.id, 0], [S.id, 1]]) {
    await db.query("select set_config('test.uid', $1, false)", [uid]);
    await db.exec("set role authenticated");
    try {
      assert.equal((await all("select id from seller_settlements where seller_id = $1", [s])).length, sees);
      await expectError(db.query("insert into seller_settlements (seller_id, amount) values ($1, 5)", [s]), "permission denied");
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('test.uid', '', false)");
    }
  }
  await db.query("delete from seller_settlements where seller_id = $1", [s]);
  await db.query("delete from sellers where id = $1", [s]);
});

test("0010: fee scales can be run again; the standard scale defaults to none, a seller's to not set", async () => {
  const sql = readFileSync(new URL("0010_fee_scales.sql", migrationsDir), "utf8").replace(/^notify pgrst.*$/m, "");
  await db.exec(sql);
  await db.exec(sql);
  assert.deepEqual((await one("select fee_scale from office_settings where id = 1")).fee_scale, []);
  const s = (await one("insert into sellers (code, name) values ('S961', 'Scale test') returning id, fee_scale"));
  assert.equal(s.fee_scale, null);
  const scale = { from: "2026-11-01", bands: [{ upTo: 5000, pct: 0, fixed: 300 }, { upTo: null, pct: 5, fixed: 0 }] };
  await db.query("update sellers set fee_scale = $1 where id = $2", [JSON.stringify(scale), s.id]);
  assert.deepEqual((await one("select fee_scale from sellers where id = $1", [s.id])).fee_scale, scale);
  await db.query("delete from sellers where id = $1", [s.id]);
});

test("0016: private inventory can be run again; nobody reads it from a browser; the owner is set from the SQL editor only", async () => {
  const sql = readFileSync(new URL("0016_private_inventory.sql", migrationsDir), "utf8");
  await db.exec(sql);
  await db.exec(sql);
  assert.equal((await one("select count(*)::int n from inv_settings")).n, 1);
  await expectError(db.query("insert into inv_settings (id) values (2)"), "new row for relation \"inv_settings\" violates check constraint");

  // owner by email; an unknown email says so
  assert.match((await one("select inventory_owner('nobody@test.ae') r")).r, /^No account with the email/);
  assert.match((await one("select inventory_owner('A@Test.ae') r")).r, /^Inventory owner: /);
  assert.equal((await one("select owner_id from inv_settings")).owner_id, A.id);
  // the same owner keeps the password; a new owner chooses their own and old unlocked browsers stop working
  await db.query("update inv_settings set password_hash = 'scrypt$x'");
  await db.query("insert into inv_sessions (token_hash, owner_id, expires_at) values ('t1', $1, now() + interval '1 hour')", [A.id]);
  await db.query("select inventory_owner('a@test.ae')");
  assert.equal((await one("select password_hash from inv_settings")).password_hash, "scrypt$x");
  assert.equal((await one("select count(*)::int n from inv_sessions")).n, 1);
  await db.query("select inventory_owner('b@test.ae')");
  assert.equal((await one("select password_hash from inv_settings")).password_hash, null);
  assert.equal((await one("select count(*)::int n from inv_sessions")).n, 0);
  await db.query("update inv_settings set password_hash = 'scrypt$y', failed = 3");
  assert.match((await one("select inventory_reset_password() r")).r, /^Inventory password cleared/);
  const st = await one("select password_hash, failed from inv_settings");
  assert.deepEqual([st.password_hash, st.failed], [null, 0]);

  // records: kinds, amounts, people in use can't be deleted
  const inv = (await one("insert into inv_people (name, kind, share_pct) values ('Investor One', 'investor', 50) returning id")).id;
  await expectError(db.query("insert into inv_people (name, kind) values ('investor one', 'investor')"), "duplicate key value");
  await db.query("insert into inv_people (name, kind) values ('Investor One', 'other')");
  const w = (await one("insert into inv_items (code, watch, cost, investor_id, investor_amount, investor_pct) values ('W9001', 'Rolex test', 20000, $1, 20000, 50) returning id", [inv])).id;
  await db.query("insert into inv_money (kind, person_id, item_id, amount) values ('dividend', $1, $2, 500)", [inv, w]);
  await expectError(db.query("insert into inv_money (kind, person_id, amount) values ('gift', $1, 5)", [inv]), "new row for relation \"inv_money\" violates check constraint");
  await expectError(db.query("insert into inv_money (kind, person_id, amount) values ('lent', $1, 0)", [inv]), "new row for relation \"inv_money\" violates check constraint");
  await expectError(db.query("delete from inv_people where id = $1", [inv]), "update or delete on table \"inv_people\" violates");

  // staff, bidders and visitors see nothing and can't run the owner functions
  for (const [uid, role] of [[S.id, "authenticated"], [A.id, "authenticated"], ["", "anon"]]) {
    await db.query("select set_config('test.uid', $1, false)", [uid]);
    await db.exec(`set role ${role}`);
    try {
      for (const t of ["inv_settings", "inv_sessions", "inv_people", "inv_items", "inv_money"]) {
        await expectError(db.query(`select * from ${t}`), "permission denied");
      }
      await expectError(db.query("select inventory_owner('staff@test.ae')"), "permission denied");
      await expectError(db.query("select inventory_reset_password()"), "permission denied");
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('test.uid', '', false)");
    }
  }
  await db.exec("delete from inv_money; delete from inv_items; delete from inv_people; update inv_settings set owner_id = null");
});

test("0017: the Instagram form puts bidders in Buyers without an account, and never takes over a handle", async () => {
  const sql = readFileSync(new URL("0017_instagram_form.sql", migrationsDir), "utf8");
  await db.exec(sql);
  await db.exec(sql);
  const reg = async (o = {}) => (await one(
    "select ig_register($1, $2, $3, $4, $5, $6, $7) r",
    [o.name ?? "Form Bidder", o.ig ?? "@Form.Bidder", o.phone ?? "+971501112233", o.country ?? "United Arab Emirates", o.city ?? "Dubai", o.address ?? "Villa 9, Street 4, Barsha", o.lang ?? "en"]
  )).r;

  // every field is required
  for (const [k, v, err] of [["name", " ", "name_required"], ["ig", "@@", "instagram_required"], ["phone", "", "phone_required"], ["phone", "0501", "bad_phone"],
    ["country", "", "country_required"], ["city", " ", "city_required"], ["address", "x", "address_required"]]) {
    await expectError(reg({ [k]: v }), err);
  }

  // a new handle: a new buyer with the next code, handle not checked, UAE kept blank
  const r1 = await reg();
  assert.equal(r1.status, "new");
  const c1 = await one("select * from customers where id = $1", [r1.id]);
  assert.deepEqual([c1.code, c1.instagram, c1.phone, c1.area, c1.country, c1.ig_unchecked, c1.email, c1.profile_id], [r1.code, "form.bidder", "+971501112233", "Dubai", "", true, "", null]);
  assert.ok(c1.ig_form_at);

  // the same handle and number again (typed differently): their details are updated, same buyer
  await db.query("update customers set phone = '050 111 2233' where id = $1", [r1.id]);
  const r2 = await reg({ address: "Apartment 12, Marina Tower", city: "Dubai Marina", lang: "ar" });
  assert.deepEqual([r2.status, r2.code], ["updated", r1.code]);
  const c2 = await one("select address, area, lang from customers where id = $1", [r1.id]);
  assert.deepEqual([c2.address, c2.area, c2.lang], ["Apartment 12, Marina Tower", "Dubai Marina", "ar"]);

  // the same handle with another number: nothing changes, staff check it
  const r3 = await reg({ phone: "+966500000001", name: "Someone Else", address: "Riyadh street 1", country: "Saudi Arabia", city: "Riyadh" });
  assert.equal(r3.status, "review");
  assert.equal(r3.code, undefined);
  assert.equal((await one("select phone from customers where id = $1", [r1.id])).phone, "050 111 2233");
  const e = await one("select * from ig_form_entries where status = 'open' order by created_at desc limit 1");
  assert.deepEqual([e.instagram, e.phone, e.customer_id, e.country], ["form.bidder", "+966500000001", r1.id, "Saudi Arabia"]);

  // a buyer staff added from an Instagram win, with no details: filled in, handle not checked
  const bare = (await one("insert into customers (code, instagram) values ('Q9001', 'live.winner') returning id")).id;
  const r4 = await reg({ ig: "Live.Winner", phone: "+971509998877" });
  assert.deepEqual([r4.status, r4.code], ["filled", "Q9001"]);
  const c4 = await one("select phone, ig_unchecked, full_name from customers where id = $1", [bare]);
  assert.deepEqual([c4.phone, c4.ig_unchecked, c4.full_name], ["+971509998877", true, "Form Bidder"]);

  // only the website's server can call it or read the entries
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    try {
      await expectError(db.query("select ig_register('a b', 'x', '+971500000000', 'Oman', 'Muscat', 'Street 1 house 2', 'en')"), "permission denied");
      await expectError(db.query("select * from ig_form_entries"), "permission denied");
    } finally {
      await db.exec("reset role");
    }
  }

  // a flood is stopped
  await db.query("update customers set ig_form_at = now() where code like 'B%'");
  await db.query("insert into ig_form_entries (instagram) select 'x' || g from generate_series(1, 60) g");
  await expectError(reg({ ig: "another.one", phone: "+971501234000" }), "too_many");
  await db.exec("delete from ig_form_entries; delete from customers where code = 'Q9001' or id = '" + r1.id + "'; update customers set ig_form_at = null, ig_unchecked = false");
});

test("0018: a buyer's other Instagram handles find the same buyer (form, website sign-up), and can't be another buyer's", async () => {
  const sql = readFileSync(new URL("0018_buyer_aliases.sql", migrationsDir), "utf8");
  await db.exec(sql);
  await db.exec(sql);
  const main = (await one("insert into customers (code, instagram, full_name, phone, email) values ('Q7001', 'main.handle', 'Alias Owner', '+971507770001', 'owner@test.ae') returning id")).id;
  const other = (await one("insert into customers (code, instagram) values ('Q7002', 'someone.else') returning id")).id;
  await db.query("insert into customer_aliases (handle, customer_id) values ('@Second.Handle', $1)", [main]);
  assert.equal((await one("select handle from customer_aliases where customer_id = $1", [main])).handle, "second.handle");
  // one owner per handle, and never another buyer's own handle
  await expectError(db.query("insert into customer_aliases (handle, customer_id) values ('second.handle', $1)", [other]), "duplicate key");
  await expectError(db.query("insert into customer_aliases (handle, customer_id) values ('someone.else', $1)", [main]), "alias_is_a_buyer");
  assert.equal((await one("select buyer_for_handle('second.handle') id")).id, main);
  assert.equal((await one("select buyer_for_handle('main.handle') id")).id, main);
  assert.equal((await one("select buyer_for_handle('nobody.here') id")).id, null);

  // the Instagram form with the other handle and the same number: the same buyer
  const r = (await one("select ig_register('Alias Owner', '@second.handle', '+971507770001', 'United Arab Emirates', 'Dubai', 'Villa 3, Street 7, Jumeirah', 'en') r")).r;
  assert.deepEqual([r.status, r.code], ["updated", "Q7001"]);
  // …with another number: staff check it, on that buyer
  const r2 = (await one("select ig_register('Other Person', 'second.handle', '+971509990000', 'United Arab Emirates', 'Dubai', 'Villa 4, Street 8, Jumeirah', 'en') r")).r;
  assert.equal(r2.status, "review");
  assert.equal((await one("select customer_id from ig_form_entries where instagram = 'second.handle'")).customer_id, main);

  // a website sign-up with the other handle and the buyer's verified email joins that buyer; its handle doesn't move
  const u = await makeUser("owner@test.ae");
  await db.query("update profiles set instagram = 'second.handle' where id = $1", [u.id]);
  assert.equal((await one("select sync_customer($1) code", [u.id])).code, "Q7001");
  const c = await one("select profile_id, instagram from customers where id = $1", [main]);
  assert.deepEqual([c.profile_id, c.instagram], [u.id, "main.handle"]);

  await db.exec(`delete from ig_form_entries; update customers set profile_id = null where id = '${main}'; delete from customers where id in ('${main}', '${other}')`);
  assert.equal((await one("select count(*)::int n from customer_aliases")).n, 0);
});

test("0018: merging the same person's two buyers moves the wins and invoice changes, and refuses when money is recorded", async () => {
  const keep = (await one("insert into customers (code, instagram, full_name, phone) values ('Q8001', 'real.one', 'Same Person', '+971501230000') returning id")).id;
  const dup = (await one("insert into customers (code, instagram, address, area) values ('Q8002', 'second.acct', 'Villa 5, Street 2', 'Dubai') returning id")).id;
  await db.query("insert into customer_aliases (handle, customer_id) values ('third.acct', $1)", [dup]);
  const a = await makeAuction();
  const no = (await one("select number from auctions where id = $1", [a])).number;
  const pad = String(no).padStart(3, "0");
  const l1 = await makeLot(a);
  const l2 = await makeLot(a);
  await db.query("update lot_private set winner_customer_id = $1, hammer = 1000 where lot_id = $2", [keep, l1]);
  await db.query("update lot_private set winner_customer_id = $1, hammer = 2000 where lot_id = $2", [dup, l2]);
  await db.query("insert into invoice_adjustments (invoice_no, delivery_fee, note) values ($1, 0, 'pickup')", [`TS${pad}-Q8002`]);

  // refused while the duplicate has money recorded, or a website account
  const pay = (await one("insert into ledger (kind, customer_id, invoice_no, method, amount) values ('Payment', $1, $2, 'Cash', 100) returning id", [dup, `TS${pad}-Q8002`])).id;
  await expectError(db.query("select merge_buyers($1, $2)", [keep, dup]), "dup_has_money");
  await db.query("delete from ledger where id = $1", [pay]);
  await expectError(db.query("select merge_buyers($1, $1)", [keep]), "same_buyer");

  const r = (await one("select merge_buyers($1, $2) r", [keep, dup])).r;
  assert.deepEqual([r.moved, r.auctions, r.dropped], [1, [no], []]);
  assert.equal((await one("select winner_customer_id from lot_private where lot_id = $1", [l2])).winner_customer_id, keep);
  assert.equal((await one("select note from invoice_adjustments where invoice_no = $1", [`TS${pad}-Q8001`])).note, "pickup");
  assert.equal((await one("select count(*)::int n from customers where id = $1", [dup])).n, 0);
  const k = await one("select full_name, phone, address, area, notes from customers where id = $1", [keep]);
  assert.deepEqual([k.full_name, k.phone, k.address, k.area], ["Same Person", "+971501230000", "Villa 5, Street 2", "Dubai"]);
  assert.match(k.notes, /Merged Q8002 \(@second\.acct\) into this buyer/);
  const handles = (await db.query("select handle from customer_aliases where customer_id = $1 order by handle", [keep])).rows.map(x => x.handle);
  assert.deepEqual(handles, ["second.acct", "third.acct"]);
  assert.equal((await one("select buyer_for_handle('second.acct') id")).id, keep);

  // only the website's server can merge
  await db.exec("set role authenticated");
  try {
    await expectError(db.query("select merge_buyers($1, $2)", [keep, keep]), "permission denied");
  } finally {
    await db.exec("reset role");
  }
  await db.exec(`update lot_private set winner_customer_id = null where winner_customer_id = '${keep}'; delete from invoice_adjustments where invoice_no like '%-Q8001'; delete from customers where id = '${keep}'`);
});
