# The Time Souk Auctions: setup guide

This guide takes you from the code on GitHub to a live auction site, one click at a time. Do the steps in order. Plan for about **3 hours of setup**, plus **waiting time** for WhatsApp, Tabby and Tamara approvals (start those today; see Part 0).

> **Golden rule for keys and passwords.** Every key goes straight from the service's dashboard into **Vercel → Settings → Environment Variables** (or into Supabase where this guide says so). Never paste a key into a chat, an email, a WhatsApp message or a file in GitHub. If a key ever leaks, delete it in that service's dashboard and make a new one.

**What you'll set up**

| Service | What it does | Cost (Oct 2026) |
|---|---|---|
| **GitHub** | Stores the code. Every change you push redeploys the site. | Free |
| **Vercel Pro** | Runs the website and the every-minute job that closes lots and sends payment links. **Pro is required**: Hobby is for non-commercial use and only allows a once-a-day job. | $20/month |
| **Supabase** | Database, sign-in codes by email, live updates, lot photos. | Free to start; **Pro $25/month recommended** before launch (free projects pause after a week of inactivity and have no backups) |
| **Resend** | Sends every email (sign-in codes, payment links, receipts). | Free plan is 100 emails/day; **Pro $20/month** (50,000/month) once you have real bidders |
| **Twilio** | Phone codes (WhatsApp or SMS) and WhatsApp payment links. | Pay per message |
| **Ziina** | Card payments by payment link. | Per-transaction fees |
| **Tabby / Tamara** | Pay-later options. | Per-transaction fees |

---

## Part 0 · Start the slow things today

These involve approvals by other companies. Start them now and carry on with the rest while you wait.

1. **WhatsApp sender (Meta approval: hours to 2 weeks).** In Twilio, register the WhatsApp number you'll send from (Part 4, step 1). Meta business verification can take 1 to 2 weeks.
2. **WhatsApp message templates (approval: minutes to 2 days).** Submit them as soon as your sender exists (Part 4, step 4).
3. **Tabby live keys.** For a custom integration like this one, Tabby gives you **test keys first** and issues **live keys after their team tests your checkout**. Email your Tabby account manager (or partner@tabby.ai) now to ask for test keys, your merchant code, and a QA slot.
4. **Tamara sandbox access.** Ask your Tamara contact for **sandbox** access to the Partner Portal, plus the live portal for later.
5. **Ziina.** Nothing to wait for; you'll generate a key in Part 5.

---

## Part 1 · Supabase (database and sign-in)

### 1.1 Create the project
1. Go to **supabase.com → Dashboard → New project**.
2. **Name:** `time-souk-auctions`. **Database password:** click *Generate a password* and save it in your password manager (you won't need it day to day).
3. **Region: South Asia (Mumbai)**. It's the closest Supabase region to Dubai, and the website is already set to run in Mumbai to match. *(If you pick another region, tell whoever maintains the code so they change `regions` in `vercel.json`.)*
4. Leave the security options at their defaults (Data API on, public schema). Click **Create new project** and wait for it to finish (about 2 minutes).

### 1.2 Create the tables and the bidding engine (two files, each run once)
1. On GitHub, open `supabase/migrations/0001_init.sql` in the repository and click the **Copy raw file** button (top-right of the file).
2. In Supabase: **SQL Editor → New query**. Paste. Click **Run**. You should see **Success. No rows returned**.
3. Do the same with `supabase/migrations/0002_timers.sql` (adjustable timers). Run it **after** 0001.
   Then `supabase/migrations/0003_any_amount_cod_address.sql` (bid any amount, cash on delivery, delivery addresses). Run it **after** 0002.
   Then `supabase/migrations/0004_cod_uae_only.sql` (cash on delivery for UAE deliveries only). Run it **after** 0003.
   Then `supabase/migrations/0005_optional_estimates_zero_start.sql` (optional estimates, AED 0 starting bids, staff logins). Run it **after** 0004.
   Then `supabase/migrations/0006_back_office.sql` (the back office: buyers, sellers, intake, consolidated invoices, payments, card links). Run it **after** 0005.
   Then `supabase/migrations/0007_accounting.sql` (accounting: chart of accounts, entries, reconciliation, closing the books). Run it **after** 0006.
   Then `supabase/migrations/0008_office_extras.sql` (Instagram-only auctions, the demo auction for training, buyers who pay the consignor directly). Run it **after** 0007.
   Then `supabase/migrations/0009_seller_settlements.sql` (settling a consignor's account outside a payout). Run it **after** 0008.
   Then `supabase/migrations/0010_fee_scales.sql` (seller fee scales by sold price). Run it **after** 0009.
   Then `supabase/migrations/0011_several_admins.sql` (lets you give staff full admin access). Run it **after** 0010.
   Then `supabase/migrations/0012_card_fees.sql` (a separate card fee for international buyers). Run it **after** 0011.
   Then `supabase/migrations/0013_intl_delivery.sql` (AED 150 delivery added to international orders). Run it **after** 0012.
   Then `supabase/migrations/0014_private_sales.sql` (private sales: invoices for watches sold outside the auctions). Run it **after** 0013.
   Then `supabase/migrations/0015_buyer_accounts.sql` (buyer accounts: required details, passwords, every website account a buyer in the back office, fee-free card deposits from the website). Run it **after** 0014.
   Then `supabase/migrations/0016_private_inventory.sql` (your private, password-locked Inventory: see 13.7). Run it **after** 0015.
   Then `supabase/migrations/0017_instagram_form.sql` (the Instagram registration link: see 13.8). Run it **after** 0016.
   Then `supabase/migrations/0018_buyer_aliases.sql` (a buyer's other Instagram handles, and merging the same person's two buyers: see 13.2). Run it **after** 0017.
4. Check **Table Editor**: you should see tables such as `auctions`, `lots`, `bids`, `invoices`, `profiles`.

> Run 0001 **only once** per project. If it shows an error, don't run it again on top: copy the error message (not any keys) and send it to whoever maintains the code. 0002 to 0018 are safe to run again. If Supabase shows **Potential issues detected** before running one, that's expected: the "destructive" lines only remove an old rule and add it straight back, and no data is deleted. Press **Run and enable RLS**.

### 1.3 Copy the API keys into Vercel later
You'll need these three values in Part 3. Find them in **Project Settings → API Keys** (and **Project Settings → Data API** for the URL):

| Vercel variable | Where in Supabase |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL, like `https://abcd1234.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The **publishable** key (`sb_publishable_…`), or the legacy **anon** key |
| `SUPABASE_SERVICE_ROLE_KEY` | The **secret** key (`sb_secret_…`), or the legacy **service_role** key. **Keep this one secret.** It can read everything. |

Don't copy them anywhere else; leave this tab open and paste them straight into Vercel in Part 3.

### 1.4 Sign-in by email code
1. **Authentication → Sign In / Providers → Email**: make sure **Email** is enabled and **Allow new users to sign up** is on. Set **Email OTP expiration** to `600` seconds (10 minutes) and leave **Email OTP length** at `6`. Save.
2. **Authentication → URL Configuration**: set **Site URL** to your website address (for now your `…vercel.app` address from Part 3; change it to `https://www.yourdomain.com` when your domain is connected). Add `https://www.yourdomain.com/**` under **Redirect URLs**.
3. **Authentication → Emails → Templates** (do this after Part 2.3: since June 2026 Supabase only lets new free projects edit these once custom SMTP is saved). The site signs people in with a **6-digit code**, not a link, so two templates must show the code. Edit **both "Confirm signup" and "Magic Link"**:
   - **Subject:** `Your Time Souk code · رمز تايم سوق`
   - **Body** (replace everything):

```html
<div style="font-family:Arial,sans-serif;max-width:480px">
  <img src="https://www.yourdomain.com/brand/logo-email.png" width="120" alt="The Time Souk" style="display:block;margin:0 0 16px">
  <p>Your sign-in code is:</p>
  <p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:8px 0">{{ .Token }}</p>
  <p style="color:#555">It expires in 10 minutes. If you didn't ask for it, you can ignore this email.</p>
  <hr style="border:none;border-top:1px solid #ddd;margin:20px 0">
  <div dir="rtl" style="text-align:right">
    <p>رمز الدخول الخاص بك:</p>
    <p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:8px 0">{{ .Token }}</p>
    <p style="color:#555">ينتهي الرمز خلال 10 دقائق. إذا لم تطلب هذا الرمز، يمكنك تجاهل هذه الرسالة.</p>
  </div>
</div>
```

   Replace `www.yourdomain.com` in the first line with your own address so your logo shows at the top.
4. Custom email sending (so codes come from your domain and aren't capped at a few per hour) is set up in **Part 2.3**, after Resend.

### 1.5 Upgrade to Pro before launch (recommended)
**Organization → Billing → Upgrade to Pro.** Free projects pause after a week without activity and have no automatic backups. You don't want either on auction day.

---

## Part 2 · Resend (email)

### 2.1 Verify your domain
1. **resend.com → Domains → Add domain** → enter `yourdomain.com` → region **EU (Ireland)** or the default.
2. Resend shows 3 or 4 DNS records (MX and TXT on a `send` subdomain, and a DKIM TXT record). Add them **exactly** at your domain registrar's DNS page. They don't affect your normal company email.
3. Back in Resend, click **Verify**. It can take from a few minutes to a few hours. Wait for **Verified**.

### 2.2 Create an API key (for the website)
**API Keys → Create API key** → name `time-souk-website`, permission **Sending access**, domain **yourdomain.com** → **Add**. Copy it straight into Vercel as `RESEND_API_KEY` (Part 3). Resend shows it only once.

### 2.3 Let Supabase send its sign-in codes through Resend
1. Create a **second** Resend key named `supabase-auth` (same settings).
2. Supabase → **Authentication → Emails → SMTP Settings → Enable custom SMTP**:
   - Sender email: `auctions@yourdomain.com` · Sender name: `The Time Souk`
   - Host: `smtp.resend.com` · Port: `465`
   - Username: `resend` · Password: *paste the `supabase-auth` key here*
   - **Save**.
3. **Authentication → Rate Limits**: raise **emails sent per hour** to `200` so a busy auction day of sign-ups isn't throttled. Save.

---

## Part 3 · Vercel (the website)

### 3.1 Upgrade and import
1. **vercel.com → your team → Settings → Billing → upgrade to Pro.** (The every-minute job won't deploy on Hobby.)
2. **Add New… → Project → Import Git Repository**. If `Timesouk/time-souk-auctions` isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to that repository.
3. Framework preset: **Next.js** (detected automatically). Leave the build settings as they are.
4. Click **Deploy**. With no settings yet, the site opens in **preview mode** with sample watches. That's expected and lets you see it immediately.

### 3.2 Add the settings (environment variables)
Go to **Project → Settings → Environment Variables**. For each line below, click **Add**, enter the **Key** and **Value**, tick **Production** and **Preview**, and save. Paste each value directly from the service's dashboard.

| Key | Value |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Your address with no slash at the end. For now the `https://….vercel.app` address; later `https://www.yourdomain.com` |
| `NEXT_PUBLIC_SUPABASE_URL` | From Supabase (Part 1.3) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | From Supabase (Part 1.3) |
| `SUPABASE_SERVICE_ROLE_KEY` | From Supabase (Part 1.3). Mark it **Sensitive** |
| `CRON_SECRET` | A random string you make up: use your password manager to generate 40 letters and numbers. Vercel sends it to the every-minute job so nobody else can trigger it |
| `RESEND_API_KEY` | From Resend (Part 2.2) |
| `EMAIL_FROM` | `The Time Souk <auctions@yourdomain.com>` |
| `STAFF_EMAIL` | Where staff alerts go (new consignments, payments). Several addresses: separate with commas |
| `OFFICE_LINK_SECRET` | Optional. Another random string (40 letters and numbers). It signs the private invoice and receipt links buyers and sellers get on WhatsApp. If you change it later, links already sent stop working |

Twilio and payment keys get added in Parts 4 and 5.

**After adding or changing variables, always redeploy:** **Deployments →** the top deployment's **⋯ → Redeploy**. Settings only take effect on a new deployment.

### 3.3 Connect your domain
1. **Project → Settings → Domains → Add** `www.yourdomain.com`. Accept Vercel's suggestion to redirect `yourdomain.com` to it.
2. Vercel shows the DNS records to add. Add them at your registrar. When both show **Valid Configuration**, you're connected (HTTPS is automatic).
3. Change `NEXT_PUBLIC_SITE_URL` to `https://www.yourdomain.com`, update Supabase's **Site URL** (Part 1.4), then **Redeploy**.

---

## Part 4 · Twilio (phone codes and WhatsApp)

### 4.1 WhatsApp sender
1. **Twilio Console → Messaging → Senders → WhatsApp senders → Create new sender.** Follow the Meta sign-up: connect or create your Meta Business account and register the number you'll send from (a number that is **not** currently used in the WhatsApp app, or migrate it). Set the display name to **The Time Souk**.
2. **Messaging → Services → Create Messaging Service** named `Time Souk WhatsApp`. Add the WhatsApp sender to it. You'll need this service for WhatsApp codes.

### 4.2 Phone codes (Twilio Verify)
1. **Verify → Services → Create new.** Friendly name: `Time Souk` (it appears in the code message). Turn on **SMS**.
2. Open the service → **WhatsApp** tab → choose the `Time Souk WhatsApp` Messaging Service. *(Twilio requires your own sender for WhatsApp codes.)*
3. In Vercel add:

| Key | Value |
|---|---|
| `TWILIO_ACCOUNT_SID` | Console home page, **Account SID** (`AC…`) |
| `TWILIO_AUTH_TOKEN` | Console home page, **Auth Token** (Sensitive) |
| `TWILIO_VERIFY_SERVICE_SID` | The Verify service's **Service SID** (`VA…`) |
| `TWILIO_VERIFY_CHANNELS` | Start with `sms`. When WhatsApp codes work in your tests, change it to `whatsapp,sms` (bidders then choose) |
| `TWILIO_WHATSAPP_FROM` | `whatsapp:+9715XXXXXXXX` (your sender number) |

> Twilio trial accounts can only message numbers you've verified in the console. **Upgrade the Twilio account** (add a payment method) before inviting real bidders.

### 4.3 Test a code to your own phone
After redeploying, register on your site (Part 6). If the phone code doesn't arrive, see **Troubleshooting**.

### 4.4 WhatsApp payment-link templates
WhatsApp only lets businesses start a conversation with an **approved template**. Create them in **Messaging → Content Template Builder → Create new**: type **Text**, category **Utility**. Rules from Meta: a message can't start or end with a `{{…}}` variable.

The site fills in: `{{1}}` first name · `{{2}}` lot (e.g. *Lot 07 · Rolex Submariner*) · `{{3}}` amount · `{{4}}` due date · `{{5}}` payment link.

**`ts_invoice_en`** (English):
```
Hi {{1}}, congratulations! You won {{2}} at The Time Souk for {{3}} (no buyer's premium). Please pay by {{4}} using this secure link: {{5}} Thank you, The Time Souk.
```

**`ts_reminder_en`** (English):
```
Hi {{1}}, a friendly reminder that payment for {{2}} ({{3}}) is due by {{4}}. Pay securely here: {{5}} Thank you, The Time Souk.
```

**`ts_invoice_ar`** (Arabic, language *Arabic*):
```
مرحباً {{1}}، مبروك! فزت بـ {{2}} في تايم سوق بمبلغ {{3}} (بدون عمولة على المشتري). يرجى الدفع قبل {{4}} عبر هذا الرابط الآمن: {{5}} شكراً لك، تايم سوق.
```

**`ts_reminder_ar`** (Arabic):
```
مرحباً {{1}}، تذكير ودي بأن دفع {{2}} ({{3}}) مستحق قبل {{4}}. ادفع بأمان من هنا: {{5}} شكراً لك، تايم سوق.
```

Give each variable a sample value when asked (e.g. *Ahmed*, *Lot 07 · Rolex Submariner*, *AED 33,000*, *Wednesday 7 October*, *https://www.yourdomain.com/en/pay/abc*). Submit each for **WhatsApp approval**. When approved, copy each template's **Content SID** (`HX…`) into Vercel:

| Key | Template |
|---|---|
| `TWILIO_WA_TEMPLATE_INVOICE` | `ts_invoice_en` |
| `TWILIO_WA_TEMPLATE_REMINDER` | `ts_reminder_en` |
| `TWILIO_WA_TEMPLATE_INVOICE_AR` | `ts_invoice_ar` (optional: Arabic-speaking bidders get this one) |
| `TWILIO_WA_TEMPLATE_REMINDER_AR` | `ts_reminder_ar` (optional) |

Redeploy. If Meta re-categorises a template as *Marketing*, it still works; it just costs a little more per message.

---

## Part 5 · Payments (start in test mode)

Set everything up in **test/sandbox mode** first. No real money moves until you flip the switches in Part 9.

### 5.1 Ziina (card payment links)
1. Go to **ziina.com/business/connect**, choose **Other builder or custom**, confirm with your phone and email, and generate an access token.
2. In Vercel add:

| Key | Value |
|---|---|
| `ZIINA_API_KEY` | The token (Sensitive) |
| `ZIINA_WEBHOOK_SECRET` | A random string you make up (password manager, 40 characters) |
| `ZIINA_TEST_MODE` | `true` |

### 5.2 Tabby
From your Tabby account manager (Part 0) you'll have **test keys** (`pk_test_…` / `sk_test_…`) and a **merchant code**. Add to Vercel:

| Key | Value |
|---|---|
| `TABBY_SECRET_KEY` | The **secret** test key `sk_test_…` (Sensitive) |
| `TABBY_MERCHANT_CODE` | Your merchant code |
| `TABBY_WEBHOOK_SECRET` | A random string you make up |

### 5.3 Tamara
From the **sandbox** Partner Portal, copy the **API token** and the **notification token**. Add to Vercel:

| Key | Value |
|---|---|
| `TAMARA_API_URL` | `https://api-sandbox.tamara.co` |
| `TAMARA_API_TOKEN` | The API token (Sensitive) |
| `TAMARA_NOTIFICATION_TOKEN` | The notification token (Sensitive) |

Then in the Tamara Partner Portal: **Settings → General Settings → Webhooks → Add webhooks**. URL `https://www.yourdomain.com/api/webhooks/tamara`; events **order_approved**, **order_authorised**, **order_captured**.

### 5.4 Register Ziina and Tabby webhooks
**Redeploy**, then follow Part 7 to reach the admin and press **Register payment webhooks** (Website settings). It tells you whether Ziina and Tabby accepted the address.

> **Note on pay-later limits.** Tabby and Tamara approve each shopper up to their own limit. For expensive watches the buyer may be offered a lower amount or declined; card and bank transfer always remain available on the payment page.

---

## Part 6 · Make yourself the admin

1. Open your site and click **Register**. Enter your email, type the 6-digit code from your inbox, then fill in your details and choose a password. Skip the deposit. You get a paddle number (the first one is 101).
2. In Supabase: **SQL Editor → New query**, paste this with your own email, and **Run**:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@yourdomain.com';
   ```
3. Go to `https://www.yourdomain.com/admin`. You're in.

**Adding staff:** **Staff → Create a staff login**: their name, a staff ID (e.g. `ahmed`) and a password (**Make one** creates a strong one). Send them the details shown (the password is shown only once). They sign in at `https://www.yourdomain.com/admin` with the staff ID and password; no email or phone code. Forgotten password: type a new one on the Staff page and **Save password**. Someone leaving: **Turn off access**.

Staff run the live console and the back office day to day: lots, bidders, invoices, payments, payouts, intake and dispatch. **Admins** can also change **Settings** and fees, manage **Staff**, change roles, delete auctions and records, import the workbook, close the books and reset auctions.

**Giving someone full admin access** (needs `0011_several_admins.sql`): tick **Full admin access** when creating their login, or press **Make admin (full access)** next to an existing staff member on the Staff page (tap again to confirm). **Make staff (no admin access)** takes it back. Admins can change each other's access but never their own, so there's always at least one admin. Give it only to people you trust with money and settings.

---

## Part 7 · Admin settings

**Website settings** (in the sidebar under Setup):

1. **Auction rules and contact.** Seller fee `7.5`, working days to pay `3`, weekly lot target `100`, the WhatsApp number and Instagram handle shown to bidders, contact email, and your **bank transfer details** (only shown on winners' payment pages). Save.
2. **Default timer per lot.** Pick from the list (30 seconds to 10 minutes) or **Other length…** and type minutes and seconds (10 seconds to 60 minutes). Every auction uses it unless you set a different timer on that auction (Part 8). Save.
3. **Connections.** Every line should show ✓. A ✗ names the missing Vercel variable. Add it in Vercel, then redeploy.
4. Press **Send test email**. It should arrive in your inbox within a minute, with your logo at the top.
5. Press **Register payment webhooks** (Part 5.4).

---

## Part 8 · Your first auction

1. **Auctions & lots → New auction.** It's filled in for the next Sunday at `20:00` (8 pm Dubai time), with pre-bids opening the Tuesday before at 12:00; change any of it, and the timer per lot (leave **Default** to use the one in Settings). It's created as a **draft** (not published anywhere).
   - **To change the date, time or timer later** (even after publishing): open the auction; the **Date, time and timer** card is at the top. Change the auction date (any day; it warns you if it isn't a Sunday), live start, pre-bid opening or timer, then **Save changes**. The website, including the home-page countdown, updates straight away. The live console links here too (**Change date, time or timer**).
   - **Which timer a lot runs for:** the lot's own timer if you changed it in the live console, otherwise the auction's timer, otherwise the default in Settings.
2. **Add lots.** Two ways:
   - **Paste from Excel or Google Sheets:** on the auction page, **Paste lots from Excel → Copy header row**, and paste it into row 1 of a new sheet. The columns are:
     `Brand, Model, Ref, Year, Size mm, Case, Dial, Dial colour, Bezel, Shape, Hands, Bracelet, Box, Papers, Condition, Est low, Est high, Start bid, No reserve, Reserve, Source, Cost, Consignor, Consignor phone, Seller fee %, Photo link, Notes`.
     Fill one row per watch (Brand and Model are required). Estimates are optional: leave Est low and Est high empty and no estimate is shown. An empty Start bid means AED 0 (bidding opens at any amount). **Start every lot at AED 0** on the auction page sets all lots without bids to 0 at once. Select the rows **including the header**, copy, paste into the box, check the summary under it, then press the import button.
   - **One at a time:** **Add a lot** on the auction page.
   - **From a consignment request:** **Consignment requests → Create lot** copies the seller's details into a new lot.
3. **Photos.** Open each lot and drag photos onto the drop area. The first photo is the cover; use ← → to reorder. Photos are resized automatically. Until a lot has photos, the site shows a drawing of the watch.
4. **Reserves.** Set a reserve on every lot, or tick **No reserve**. The live console warns **NOT SET** for any lot without one. Reserves, costs and consignor details are never shown on the website.
5. When the catalogue is ready, publish it:
   - **Publish for Instagram only** while you run auctions on Instagram: the back office treats it as a real auction, and the website doesn't show it.
   - **Publish on the website and Instagram** when you're ready for website bidding (or **Publish on the website too** from Instagram only). Registered bidders can then place bids and maximum bids from the pre-bid opening time until each lot's timer ends on auction day. **Take off the website (Instagram only)** undoes it.

**Relisting unsold lots:** nothing carries over automatically. On next week's auction page, the **Unsold from earlier auctions** panel lists them: tick the ones the owners want offered again and press **Add to this auction**. Reserves and seller details come with them; old bids don't.

---

## Part 9 · Rehearse, then go live

### 9.1 Rehearsal (test mode, about 45 minutes)
Use a separate test auction, number **99**, with 3 or 4 lots. Do it with a colleague on a second phone.

- [ ] A new bidder registers: the email code arrives; name, Instagram, mobile, country, city and address are all required; they choose a password; the deposit page appears and **Skip for now** works.
- [ ] They appear in the back office under **Buyers** with a new buyer code. Sign out and sign back in with the email and password.
- [ ] **My account › Add a deposit:** the amount starts at AED 1,000 and moves in AED 1,000 steps with − and +; the deposit policy shows and must be ticked; paying with the Ziina test card shows the deposit under Deposits, on **Payments** and on the buyer's page, with no fee taken off.
- [ ] Pre-bid: place a normal bid and a maximum bid from the phone; a second account outbids it; the maximum bid answers automatically.
- [ ] Change the auction's live start time and check the home-page countdown moves.
- [ ] **Live console:** put lot 1 on the block. The website shows it big within a second or two.
- [ ] Change **Timer for this lot** to 1:00 and check the website shows 1:00.
- [ ] **Start timer.** Both screens count down together; the website timer turns red for the last 30 seconds.
- [ ] Record an "Instagram" bid in the console (amount + `@handle`); it appears on the website.
- [ ] A website bid lands while the timer runs; it appears in the console.
- [ ] When the bid reaches the reserve, the site shows **Pure sale**.
- [ ] At 0:00 the lot closes on its own. A bid after 0:00 is refused.
- [ ] Nothing is sent yet. Press **Send invoice** (tap twice): the winner gets the payment link by **email and WhatsApp**.
- [ ] On the payment page, type a delivery address, keep the country as **United Arab Emirates** and choose **Cash on delivery**: the total goes up by the cash on delivery charge (AED 10 by default, **Website settings**). Change the country to Oman: **Cash on delivery** greys out.
- [ ] Pay one test invoice each way: **Ziina** test card, **Tabby** test account, **Tamara** sandbox, and **bank transfer** (mark it paid in **Website winners**). Each shows **Paid** and the buyer gets a receipt.
- [ ] **Reopen:** close a lot, reopen it, record a missed bid, **Hammer now**, then **Send invoice**: it goes to the new winner.
- [ ] **Run it again?** Open auction 99 in **Auctions & lots**, scroll to **Reset for another rehearsal**, type `99` and press **Reset all lots**. Every lot goes back to its starting price (bids, timers and test invoices cleared). Admins only; never use it on a real auction.
- [ ] Afterwards: **Unpublish** auction 99 so it's hidden, and **Cancel** its test invoices in **Website winners** (or use the reset above).

### 9.2 Go-live switches
Change these in Vercel, then **Redeploy**:

- [ ] `ZIINA_TEST_MODE` → `false`
- [ ] `TABBY_SECRET_KEY` → your **live** secret key (after Tabby's QA), then press **Register payment webhooks** again
- [ ] `TAMARA_API_URL` → `https://api.tamara.co`, `TAMARA_API_TOKEN` and `TAMARA_NOTIFICATION_TOKEN` → **live** tokens; add the webhook in the **live** Tamara portal too (Part 5.3)
- [ ] Twilio account upgraded; both WhatsApp templates approved
- [ ] Supabase and Resend on paid plans
- [ ] Terms and privacy pages reviewed by your lawyer (see Part 12)

---

## Part 10 · Auction-day run of show

**Pace.** The sale length depends on the timer. For 100 lots, with about 45 seconds between lots, starting at 4:00 pm:

| Timer per lot | Sale length | Ends around |
|---|---|---|
| 1:00 | 2 h 55 min | 6:55 pm |
| 1:30 | 3 h 45 min | 7:45 pm |
| 2:00 | 4 h 35 min | 8:35 pm |
| 3:00 | 6 h 15 min | 10:15 pm |

**Morning**
- Website settings: all connections ✓.
- Check every lot has photos and a reserve (or "No reserve").

**3:30 pm**
- A staff member opens **Live console** on a laptop (keep it plugged in, on reliable internet).
- A second screen shows the public **/en/live** page so you see what bidders see.

**Each lot**
1. Press **Put lot 01 on the block** (later: **Next: lot 02**). The website shows it big.
2. Optional: change **Timer for this lot** under the yellow timer (pick a length, or **Other length…** then **Set**). The website shows the new length straight away. **Use [length] for all remaining lots** applies it to every lot still to come.
3. Present the watch on Instagram live.
4. **The moment you start the timer on Instagram, the staff member presses Start timer.**
5. While it runs, staff type every Instagram, WhatsApp or phone bid into **Record a bid** (amount plus `@instagram` or paddle number). Website bids appear by themselves.
6. When the site shows **Pure sale**, announce it on the live. To sell regardless of the reserve, press **Make pure sale**.
7. At **0:00** the lot closes. It's sudden death: a running timer can't be lengthened or shortened.
   - If an Instagram bid arrived **before 0:00** but wasn't typed in time: **Reopen lot → record the bid → Hammer now**.
   - **Restart timer** starts the lot's full timer again (use it if the Instagram timer and the site went out of step).
8. **Nothing goes to the winner on its own.** When you're sure no bid was missed, press **Send invoice** (tap it twice). Or press **Next** and send it later: every sold lot waits in **Sold · invoice not sent yet** on the right of the console (and in **Website winners**), with **Send all** for the end of the sale.
9. Press **Next**.

Bidders can bid **any amount** above the current bid (the quick buttons and max bids still use the usual steps). In **Record a bid** you can also type any amount above the current bid.

**After the sale**
- Send any invoices still waiting: **Live console → Sold · invoice not sent yet → Send all**, or one by one in **Website winners**.
- **Instagram winners without an account:** in **Website winners**, the invoice shows their `@handle`. Use **Copy pay link** to send it yourself, or once they register, enter their paddle number and press **Link & send payment link**.
- The day before each invoice is due, a reminder goes out automatically (between 10 am and 8 pm Dubai time). **Resend email & WhatsApp** sends the link again at any time.
- **Bank transfers:** when the money arrives, find the invoice → choose **Bank transfer** → **Mark paid**. The buyer gets a receipt.
- **Cash on delivery (UAE deliveries only):** the invoice shows *Cash on delivery · collect AED …* and the delivery address, and you get an email. Deliver, collect the cash, then choose **Cash on delivery** → **Mark paid**. Cash on delivery invoices never show as overdue and get no reminder.
- **Consignors:** each consigned lot shows the seller fee and what you owe the consignor. Press **Mark consignor paid** when you've paid them.
- **Website winners → Download CSV** gives your accountant every sale.

---

## Part 11 · Troubleshooting

| Problem | Fix |
|---|---|
| Site still shows sample watches | Supabase variables missing, or you didn't redeploy after adding them. |
| Site shows an error after connecting Supabase | Check all eighteen database files ran, in order: `0001` to `0018` (Part 1.2). |
| "Add handle" says to run a script first | Run `0018_buyer_aliases.sql` (Part 1.2). |
| The Instagram registration form says something went wrong | Run `0017_instagram_form.sql` (Part 1.2). |
| No **Inventory** in the menu | Only its owner sees it. Run `0016_private_inventory.sql`, then `select public.inventory_owner('your sign-in email');` in the SQL Editor (13.7), and reload. |
| Forgot the inventory password | SQL Editor: `select public.inventory_reset_password();` then open Inventory and choose a new one. Your records stay. |
| A buyer forgot their password | On **Sign in** they press **Sign in with an email code**, then choose a new password in **My account**. |
| A sign-up isn't under Buyers | Their Instagram handle belongs to a buyer you already have, with a different email and WhatsApp number. **Buyers › Website sign-ups to match**: check with them on Instagram, then **Link** if it's the same person. |
| Can't change the timer on a lot | Its timer is running. Sudden death: stop it, or let it end and Reopen. |
| No email code | Check Resend → **Logs**. Check Supabase SMTP settings (Part 2.3), and that the templates contain `{{ .Token }}`. Look in spam. |
| Email code says "invalid" | Codes expire after 10 minutes and only the newest code works. Ask for a new one. |
| No phone code by WhatsApp | Set `TWILIO_VERIFY_CHANNELS=sms` and redeploy, then check the Verify service's WhatsApp tab has your Messaging Service. Twilio trial accounts only reach verified numbers. |
| No WhatsApp payment link | **Website winners** shows the error on the invoice. Usually a template that isn't approved yet or a wrong `HX…` SID. Press **Resend email & WhatsApp** after fixing. |
| Lots don't close / links not sent | Vercel → Project → **Settings → Cron Jobs** should list `/api/cron/tick` running every minute. Needs Vercel Pro and `CRON_SECRET`. |
| A payment says "processing" for long | Open the invoice: the site re-checks with the provider when the buyer returns and on each webhook. Press **Register payment webhooks** again if needed. |
| Website timer seems off | The site syncs to the server clock. Check the laptop running the console has internet; refresh the page. |
| Someone can't bid | **Website bidders**: check email confirmed, phone verified, terms accepted, not suspended. |

---

## Part 12 · Before you launch publicly

- **Terms and privacy.** The site includes draft Terms of Sale and a Privacy Policy in English and Arabic. Have a UAE lawyer review them, especially: no buyer's premium, the 3-working-day payment rule, what happens if a winner doesn't pay, the seller fee, and data handling (your database is hosted in Mumbai).
- **Arabic copy.** Have a native speaker read the whole site in Arabic.
- **Licensing.** Confirm with Dubai Economy and Tourism that your trade license covers running auctions (online and on Instagram).
- **VAT and AML.** Ask your accountant how VAT applies to the seller fee and to own-stock sales, and your compliance adviser whether ID checks or reporting rules apply to high-value sales. **Website bidders** lets you note an ID check per bidder.

---

## Part 13 · The back office (the auction workbook, on the website)

The back office (everything under `/admin`) does everything the Excel file *Time Souk Auction Manager* did, for every staff member at once, from any computer or phone. It works alongside the live console and website bidding.

### 13.0 Finding your way around

- **The sidebar** lists every page in the order a week runs: **Home** and **Private sales** (outside the auctions, see 13.5); **Only you › Inventory** (its owner only, see 13.7); **Before the sale** (Intake, Consignment requests, Auctions & lots, Run sheet); **Sale day** (Live console, Lots & results, Sold slips); **After the sale** (Invoices, Payments, Card links, Website winners, Dispatch); **Sellers** (Sellers, Pay sellers, Statements); **Buyers** (Buyers, Website bidders); **Reports** (Auction summary, Accounting, Messages sent); **Setup** (Back office settings, Website settings, Staff, Import workbook). The page you're on is yellow. On a phone, the menu button at the top left opens it.
- **Home** shows the chosen auction stage by stage, left to right: Intake, Catalogue, Live sale, Results, Invoices, Payments, Dispatch, Pay sellers. Done stages have a tick; the next one to work on is yellow; red means something needs a look (a lot without a buyer, an overdue invoice). Click a stage to open its page. Under it: **Needs you now** for that auction, its money, and **Still open from any auction** so nothing from an earlier week is forgotten.
- **Quick search:** press **Ctrl K** (⌘K on a Mac), or **/**, or click *Search or jump to…* at the top of the sidebar. Type a few letters of a page or a task (*pay sellers*, *print invoices*, *record payment*) and press Enter. Typing a name, handle or watch also offers **Buyers matching…** and **Lots matching…**.
- **Choosing the auction:** pages that show one auction have an **Auction** button at the top right; click it and pick another. The choice is remembered as you move between pages.

### 13.1 Once

1. Run `supabase/migrations/0006_back_office.sql`, `0007_accounting.sql`, `0008_office_extras.sql`, `0009_seller_settlements.sql`, `0010_fee_scales.sql`, `0011_several_admins.sql`, `0012_card_fees.sql`, `0013_intl_delivery.sql`, `0014_private_sales.sql`, `0015_buyer_accounts.sql`, `0016_private_inventory.sql`, `0017_instagram_form.sql` and `0018_buyer_aliases.sql` (Part 1.2) if you haven't.
2. **Back office settings** (admin): check the company and bank details, the co-branded name (**DXB Watch × The Time Souk**), fees, hours to pay, delivery charges (UAE, and the standard international one), the cash on delivery charge, the card fees (UAE buyers, and international buyers), the WhatsApp language, and the text printed on documents. Have a lawyer review the intake declaration and seller declaration.
3. **Import workbook** (admin): save the workbook in Excel, then choose the `.xlsm` file. The page shows what's in it and what the invoices add up to per auction: compare with the Auctions sheet in Excel, then press **Import into the back office**. Auctions not yet on the website arrive as **Instagram only** (real auctions, not shown on the website). The Ziina key on the workbook's Settings sheet is never read. You can import again later with a newer copy: records are matched and updated, not doubled.
4. Card links: the back office uses the website's Ziina key (`ZIINA_API_KEY`, Part 5.1). Without it, paste links made in the Ziina app on each invoice's page.

### 13.2 Every auction

| When | Where | What |
|---|---|---|
| Seller arrives | **Intake → New intake** | Choose the seller (or add one), type the watches, save. Print the receipt for signing or **Send on WhatsApp** (the seller gets a private link to it). |
| Building the catalogue | **Intake** | Tick watches in stock, choose the auction, **Add to auction**. Own stock: **Lots & results → Add a lot**. Photos and descriptions: **Auctions & lots** as before. |
| Before the live | **Statements**, **Run sheet** | Consignment listings for each seller; the run sheet for the presenter. |
| During the live | **Lots & results → Live results** | Type the winner (@handle or buyer code) and hammer price, **Save** (Ctrl+S). A new handle becomes a new buyer. A buyer who wins a second lot gets a **tray** number automatically (the save message says which; it's in the Tray column and on the slips). **Print slip** prints the sold slip (80 mm) without leaving the page; **WhatsApp** sends the winner their price and how to pay. Lots run in the live console: **Home → Bring in website results**. |
| Seller fees by sold price | **Back office settings → Seller fee scale**, or a seller's page → **Fee** | Bands of sold price, each with a % of the price, a fixed fee, or both (e.g. up to AED 5,000: AED 300; up to 20,000: 7.5%; above: 5%). The band the price falls in sets the whole fee; the minimum fee still applies. Choose the first auction it applies to (earlier auctions keep their fee). A seller can have their own scale; a lot with its own fee keeps it. *Try a sold price* shows the fee before saving. |
| An intake receipt (or one watch on it) entered by mistake | **Intake →** the receipt | At the bottom, **Remove CR-…-01** for one watch or **Delete receipt CR-…** for all of it, then confirm (admin). A watch that's already a lot in an auction: delete that lot first. A seller whose only record was that receipt can then be deleted on their page. |
| A lot added by mistake | **Lots & results** | **Delete** on its row, then confirm. Only lots with no result, website bids or website invoice; a watch from intake goes back in stock. |
| An auction made by mistake | **Auctions & lots →** the auction | **Delete this auction** (admin), then confirm. Its lots go with it, and so do unpaid or cancelled website invoices from a live-console test run; intake watches go back in stock. Refused once it has results, payments or card links on its invoices, a paid website invoice, website bids, or is on the website. |
| After the live | **Invoices** | **Send** each invoice on WhatsApp (with a private link to the printable invoice). International orders (buyer's country outside the UAE) get the standard international delivery fee, AED 150, by themselves (**Back office settings → Standard international delivery**; it applies to auctions from the date set beside it, so earlier invoices keep what they had). For a different amount, type it as the delivery fee on the invoice's page. **UAE** / **International** above the list shows only local or only international orders, together with the other filters. |
| Print every invoice at once | **Invoices → Print all** (or **Home → Print all invoices**) | Every invoice of the auction opens on one page, one invoice per sheet. Press **Print all**, then pick the printer, or **Save as PDF** for a single file. Pick a filter first (Unpaid, Ready to ship, International…) and the button prints just those. |
| Buyer replies LINK | the invoice's page | **Make a card link**, then **Send link on WhatsApp**. Paid links are recorded on Payments by themselves. The card fee depends on the buyer's country (buyer's details): UAE buyers pay the UAE card fee (3%), buyers anywhere else the international one (5%), both set in **Back office settings**. To change it for one invoice (a UAE buyer with a foreign card, say), pick **UAE card** or **International card** above the button; **From buyer's country** goes back to automatic. The amount, the printed invoice and the WhatsApp messages follow the choice. Deposit links (**Card links**) carry no fee: the buyer pays exactly the deposit. A link already sent keeps its amount: after switching, make a new one. |
| Money arrives | the invoice's page | **Record payment** (full balance and the usual method are filled in), then **Send confirmation on WhatsApp**. Deposits: the buyer's page. |
| Buyer paid a consignor directly | the invoice's page | **Record payment**, method **Paid to seller directly**, choose the seller who got the money: the watch's own seller, or any other consignor the buyer knows (even for our own stock). The invoice counts it as paid. That seller holds the money for us: it comes off their next payout, or, with no payout coming, they pay it back (**Sellers →** the seller → **Settle up outside a payout**). |
| A buyer bids from more than one Instagram account | **Buyers →** the buyer → **Instagram handles** | Type their other handle and **Add handle**. From then on, a win typed (or bid in the live console) under any of their handles goes on this buyer, so on the same invoice. Buyers shows them as *also @…*, and searching finds them by any handle. If the other handle already became a buyer of its own (say B0051 won a lot under it), **Add handle** says so: an admin presses **Same person: merge B0051 into B…**. Its lots move to this buyer's invoice for that auction (trays are updated), its handle becomes one of this buyer's, its details fill in any empty ones here, and B0051 is deleted. Not possible while B0051 has payments, deposits, refunds, card links, private sales or a website account: move or cancel those first. If either invoice was already sent, send the merged one again. You can also type a buyer code instead of a handle to merge them. |
| A buyer or seller added by mistake | **Buyers →** the buyer, **Sellers →** the seller | **Delete** at the bottom (admin), then confirm. Only when they have no lots, payments, intake receipts or settlements. |
| Chasing payment | **Invoices → Unpaid** | **Remind** on each row; buyers reminded recently show the time instead. |
| Packing and delivery | **Dispatch**, **Invoices**, or the invoice's page | Whole orders at once: tick the invoices and press **Packed**, **With courier** or **Delivered** (**Collected** for pickups); every lot on each invoice changes together. Paid orders also have a **Delivered** button on their row, and the invoice's page has a **Delivery** panel (date, courier / AWB, undo). Handing over an unpaid order asks first. One lot on its own: **Lots & results → After the sale**. Print the dispatch list for the courier to sign. |
| Paying sellers | **Sellers →** the seller, or **Pay sellers** (also **Pay a whole auction** on Sellers) | **Pay sellers** lists every consignor of the auction with what to pay each: untick anyone not paid yet, choose the date and the account it was paid from, **Mark … sellers paid**. Use it too for auctions whose sellers were paid before the back office (the workbook's *Seller paid on* was empty, so they still show as owed): put the date you actually paid them. Only money this auction's buyers paid a seller directly by that date comes off (money from other auctions stays with those auctions), and a seller's own share of a watch whose buyer paid them is kept for that watch; untick *Take off…* if you paid them their full share. On a seller's page, money they hold from other auctions comes off only if you tick it. A payout flagged *taken from money they held from auction …* that was in fact paid in full: **Paid in full** under *Already marked paid* (admin) corrects it. Wrong date or lots: **Undo**, then mark again. On a seller's page: tick the lots paid for by their buyers, **Mark paid**: the amount already takes off any money the seller holds for us (buyers who paid them directly, for any watch). When the seller owes us instead, it reads **Mark settled · seller paid us**: press it once they've paid. **Account statement** shows their whole account, every auction, with a running balance; **Statements** shows one auction in three parts: their watches (sold for, our fee, their share, the buyer and whether they've paid, and when their money is due); any money buyers paid them directly, with what the invoice was for and how much of it is theirs and how much is ours (our fee, delivery, other watches); and what we owe them **now** (buyers who have paid) and **once every buyer has paid**. The seller's page and the sellers list show the same two figures. Choose **TS** on Statements for our own stock: hammer, cost and profit for that auction. |
| Returns and refunds | **Lots & results** (Exception: Returned by buyer / Withdrawn / Buyer defaulted), **Payments → Refunds to make** | The lot leaves the invoice; the money to give back is listed. **Refund** records it and offers the WhatsApp message. |

### 13.3 Accounting

**Accounting** keeps double-entry books. Sales, seller fees, the cost of own-stock watches sold, payments, deposits, refunds and seller payouts are booked **automatically** from the back office: nothing is typed twice. Only what the back office can't see is entered by hand, under **Money in & out**.

**Once**

1. Run `0007_accounting.sql` (Part 1.2).
2. **Accounting → Chart & settings** (admin): rename the accounts to suit (e.g. put your bank's name on *1020 Bank: current account*); check which account each payment method lands in (bank transfer → bank, cash → cash on hand, Ziina card links → *Ziina to receive*, and so on) and which account sellers are paid from.
3. **Accounting → Money in & out → Opening balances** (admin): choose the day the books start (e.g. 1 October 2026) and type what the business had and owed that day: bank and cash balances, the cost of watches in stock, anything owed to suppliers or the owners, the owners' capital. **Balance it** puts the difference in *3050 Opening balances*. Don't add buyers' invoices or consignors here: they're already in the back office.

**As things happen** (Money in & out)

| Happened | Tab | Example |
|---|---|---|
| A bill paid | **Expense** | Instagram ads, courier, rent, salaries. Category, amount, paid from; "5% VAT included" splits out the VAT if you're VAT-registered. |
| A watch bought for own stock | **Stock bought** | It goes into *Watches in stock* at cost. Also type the cost on its lot (Lots & results › Lot details) so the profit is right when it sells. |
| Ziina, Tabby or Tamara pays out | **Transfer** | From *Ziina to receive* to the bank: amount sent, fee deducted (→ *Payment processing fees*). |
| Cash banked, the courier hands over COD cash | **Transfer** | From *Cash on hand* / *Cash on delivery with the courier* to the bank. |
| An owner puts money in or takes it out | **Owners' money** (admin) | Capital, drawings, loans. |
| Anything else, or a correction | **Journal entry** (admin) | Any balanced lines. A wrong entry is **voided** (it stays on record, struck out) and entered again. |

When paying a seller (**Sellers →** the seller → **Mark paid**), choose the account it was paid from.

**Every month**

1. **Reconcile** each bank, cash and payment-provider account: open the statement, tick each line that's on it until the *ticked balance* equals the statement's closing balance, then **Finish reconciliation**. Lines on the statement but not in the books (bank charges, payout fees) are recorded first under Money in & out.
2. Check **Accounting → Overview → Worth a look**: own-stock lots sold without a cost, overseas invoices without a delivery fee, anything in *Suspense*.
3. Read the **Profit & loss** (month by month), **Balance sheet** and **Who owes what**.
4. **Chart & settings → Books closed up to** (admin): set it to the month's last day. Nothing dated on or before then can change any more (payments, results, payouts, entries). Clear it to reopen.
5. Send your accountant **Trial balance → Download the journal (CSV)**, and the **VAT** page each quarter if you're VAT-registered.

> Consigned watches are not income: only the seller fee is (the hammer price is money held for the seller, in *Owed to consignors*). Own-stock watches count their hammer price as sales and their cost as cost of sales. Have your accountant review the chart and the VAT treatment (pre-owned watches can sometimes use the profit-margin scheme, and exports can be zero-rated; neither is applied automatically).

### 13.4 Training staff: the demo auction

**Back office settings → Demo auction (training)** (admin) → **Make the demo auction**. It's auction **999**: ten made-up watches, demo sellers **DEMO-C** (consignment) and **DEMO-O** (own stock) and demo buyers **D0001–D0003**. Choose auction 999 in any back office page and practise everything: results, slips, trays, invoices, WhatsApp (give a demo buyer your own number), payments, a buyer paying the seller directly, dispatch, payouts, statements, and intake for the demo sellers.

- It never goes on the website and is left out of the accounts, the summary totals and the "every auction" lists.
- It only takes demo buyers and sellers: a new handle typed as a winner becomes a demo buyer (D0004…), and real buyers can't win demo lots. Card links are switched off.
- **Reset for the next session** clears what staff did and puts fresh lots in. **Remove the demo** deletes it with its demo buyers and sellers.

The back office remembers the auction you last chose, so moving between pages (or to Accounting and back) keeps it.

**Auction summary** shows every auction side by side (sales, profit, billed, collected, outstanding, owed to sellers). **Messages sent** lists every WhatsApp message opened from the back office. **Back office settings → WhatsApp wording** lets you change any message in English and Arabic.


### 13.5 Private sales (outside the auctions)

For a watch you sell to a customer outside an auction, our own or a consignor's. Needs `0014_private_sales.sql`.

1. **Private sales → New private sale**: choose the buyer (add new buyers on **Buyers** first) and the date. It gets its own number, **PS-0001**, **PS-0002**…
2. **Add a watch**:
   - **From intake**: a consigned watch in stock. It leaves stock, so it can't also go into an auction, and Intake shows it as *Sold privately · PS-…*.
   - **Our own stock**: type the watch, the price and what it cost us (for the profit).
   - **A consignor's watch** not on Intake: choose the consignor and type the watch.
   For a consignor's watch, either type **Agreed for the seller** (what they get; the rest is our fee) or leave it empty to use their usual fee, the same rule as auctions (their own %, scale, or the standard).
3. **Details**: delivery and charges work as on auction invoices (UAE AED 30, international AED 150 or a typed fee, pickup free, cash on delivery charge, discount, extra charge, note, card fee UAE / international, a *Pay by* date).
4. **Send invoice on WhatsApp**, **Print / save as PDF**, or **Copy buyer's link** (the buyer's private invoice page). **Make a card link** works as on auction invoices; a paid link is recorded on the sale by itself.
5. **Record payment** (or a refund), and **Delivery** (packed, with courier, delivered / collected).
6. **Paying the consignor**: once the buyer has paid, the watch is *Due to seller*. On **Sellers →** the seller, **Private sales** lists their privately sold watches: tick, choose the date and account, **Mark … paid** (admin: **Undo**). **Private sales statement** is their printable statement for these watches.
7. A sale made by mistake: **Cancel this sale** (admin; intake watches go back in stock; any money paid shows as a refund to make), or **Delete** it while it has no payments.

Private sales are kept apart: they're not on auction invoices, Payments, auction statements, sellers' auction balances (Due now / Once every buyer has paid), Pay sellers or the Auction summary. **Home → Still open** reminds you of unpaid ones. In **Accounting** they have their own lines: *1110 Private-sale buyers owe us*, *2110 Owed to consignors: private sales*, *4020 Private sales: own-stock watches*, *4120 … commission*, *4220 … delivery*, *4320 … cash on delivery*, *4420 … card fees*, *4520 … other charges*, *4620 … discounts*, *5020 … cost of own-stock watches sold*. Bank, Ziina, stock and VAT are shared with the auctions, because it's the same money and the same stock. **Who owes what** lists private sales separately.

---

### 13.6 Buyer accounts on the website

Needs `0015_buyer_accounts.sql`.

- **Registering:** email code, then name, Instagram handle, mobile (WhatsApp), country, city and address, all required, and a password. There's no text-message code any more. Then an optional deposit page (**Skip for now**).
- **Every website account is a buyer** under **Buyers**, with a buyer code, so their Instagram wins land on the same buyer and invoice. Changes they make in **My account** update their buyer details.
- **A handle you already have:** if someone registers with an Instagram handle that's already a buyer, they're joined to that buyer only when their (verified) email matches the buyer's. Otherwise they wait under **Buyers › Website sign-ups to match**: message the handle on Instagram, then press **Link** (same person) or **Keep separate** (they get their own buyer code without the handle). Nobody sees another buyer's invoices by typing their handle and number.
- **Checking new handles:** a handle typed at sign-up shows *handle not checked* on **Buyers** until you confirm it. When such a buyer wins on Instagram, the results warn you before invoicing: message the handle to make sure it's them, then press **Instagram checked: it's them** on the buyer's page. Until then, their account shows only what they won on the website themselves. If someone registered another person's handle first, the real owner waits under **Website sign-ups to match** and **The handle is theirs** moves the handle to them.
- **My account** shows their purchases from every auction (Instagram or website) and private sales, with a link to each invoice, plus their deposit and deposit history.
- **Deposits:** from AED 1,000, in steps of AED 1,000 (− and + buttons), paid by card on Ziina with **no fees**. They tick the deposit policy first (also section 7 of the bidding terms): no fees; it goes towards the watches they win; fully refundable if they buy nothing; forfeited if they win and don't complete the purchase. When Ziina confirms the payment it's recorded by itself (method *Card deposit (Ziina, no fee)*), shows in their account, on **Payments** and on their buyer page, and comes off their next invoice. Nothing to do by hand. Refunds are recorded on the buyer's page as before.
- **Passwords:** they sign in with email and password. Forgotten: **Sign in with an email code**, then **My account › Password**.

### 13.7 Your private inventory (only you)

Your own watches, investors' money, partners' money and who owes you, on one page that nobody else can open: not staff, not other admins. Needs `0016_private_inventory.sql`. It's separate from the back office: nothing in it shows on any other page, and auction results don't change it.

**Once**

1. Run `0016_private_inventory.sql` (Part 1.2).
2. Make yourself its owner. In **SQL Editor → New query**, with the email you sign in to the admin with:
   ```sql
   select public.inventory_owner('you@yourdomain.com');
   ```
   It answers *Inventory owner: your name*. Reload the admin: **Inventory** appears in the menu under **Only you**, for you alone.
3. Open it and choose the **inventory password**: a second password, different from your sign-in password. Keep it in your password manager.

**The lock.** The page asks for the inventory password each time, and locks itself after 30 minutes without use (12 hours at most); **Lock now** locks it straight away. Five wrong tries lock it for 15 minutes. Anyone else who opens the address gets *page not found*. Forgot it: `select public.inventory_reset_password();` in the SQL Editor, then choose a new one (your records stay). **Change inventory password** is at the bottom of the page.

**At a glance** (top of the page): **In stock** (at cost), **Sold** (and the profit), **Owed to you**, **Investors' money with you** (with the total taken from investors and dividends paid), **Partners took out**, and **Yours**: what you have (stock at cost + owed to you + cash and bank) less what's the investors' (their money with you + their profit not paid yet). Click a figure to jump to its list. Below: **What's yours** worked out line by line, then **In stock**, **Sold** (all time, this year, this month or last month), **Owed to you**, **Investors**, **Partners**, **Money history** and **People**.

**Typing things in** (the four buttons at the top)

| Happened | Button | What to type |
|---|---|---|
| You bought a watch | **+ Watch bought** | The watch and what it cost (the rest is optional). It gets the next number, W0001, W0002… If an investor's money bought it: **An investor's**, their name, how much of it is their money (empty = all of it) and their share of the profit. Tick *their money was already with me* when it's money from an earlier watch rolled into this one. |
| A watch sold | **Watch sold** (or **Sold** on its line) | What it sold for. If they haven't paid it all, what you received so far and who bought it: the rest shows under **Owed to you**. |
| Investor's or partner's money, a dividend, a loan | **Money in / out** | Choose what happened, the name, the amount. *Investor put money in* (pooled money), *Dividend paid to an investor*, *Investor's money given back*, *Partner put money in*, *Partner took money out*, *Someone owes me* (a loan, or anything they owe you), *Someone paid me back*. |
| Bank and cash | **Cash & bank** | What's in each account today. Until you update it, money typed on this page is added or taken off by itself; expenses aren't, so update it now and then. |

New names are added as you type them (**People** at the bottom to rename them, or give an investor their usual profit share).

**Investors on a particular watch.** When it sells, its line under **Sold** shows their share, and a blue note at the top says their profit isn't paid yet. **Pay or keep for them**: pay their profit (or keep it with you as more of their money), and give back their money from the watch, or leave it with you for the next one (it shows as **Free** on their line under **Investors**). A loss is shared the same way: their share of it comes off what's theirs.

**Mistakes.** **Edit** on a watch's line changes it (or **Delete watch**); **Edit sale → Not sold: back in stock** undoes a sale; **Delete** removes a money entry.

**Downloads.** **Download watches** and **Download money history** at the bottom give CSV files that open in Excel.

### 13.8 The Instagram registration link (no account)

For Instagram auctions: a short form with no account, no email and no password. Needs `0017_instagram_form.sql`. Registering on the website itself (**Register to bid**) stays the full account (13.6); the form isn't linked from the website's menus.

- **The link:** **Buyers → Instagram registration link**, in English (`…/en/join`) and Arabic (`…/ar/join`), with **Copy** and **QR code** (**Download QR code** to put it on screen during the live). Links typed in Instagram comments can't be tapped: put it in your bio, on a story with a link sticker, send it by DM, or show the QR code.
- **What they type:** name, Instagram handle, WhatsApp number, country, city and delivery address, all required, and they tick the bidding terms. They see their buyer code straight away, and can add a deposit (from AED 1,000, no fees, the same deposit policy; paid on Ziina and recorded under their buyer code by itself). No deposit is fine too.
- **In Buyers:** each one becomes a buyer with a buyer code, marked *handle not checked* (anyone could type someone else's handle). When they win, the results warn you before invoicing: message the handle on Instagram, then press **Instagram checked: it's them** on the buyer's page. **Instagram form** above the list shows everyone who registered this way.
- **A handle you already have:** with the same WhatsApp number, their details are updated. A buyer you added from a live win with no details yet gets the details from the form (still *handle not checked*). Any other number changes nothing and waits under **Buyers → Instagram form entries to check**: message the handle, then **Same person: update B…** or **Not them: drop it**.
- **If they later make a full account** on the website with the same handle, it waits under **Website sign-ups to match**: press **Link**.

## Updating the site later

Every change pushed to the `main` branch on GitHub deploys automatically. If a deployment fails, Vercel keeps the last working version live. You can roll back from **Deployments → ⋯ → Promote to Production** on an older deployment.
