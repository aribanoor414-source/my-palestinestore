# mypalestine.co.uk — Website + Stripe Payments (Netlify ready)

Poora system ek hi jagah deploy hota hai: **Netlify**.
Website ka design, structure aur saare products bilkul pehle jaise hain.
Stripe backend **Netlify Functions** me chalta hai — secret key server par safe
rehti hai, browser me kabhi nahi jaati.

## Kya kya hai

- Website: `public/index.html` (same design, same products, sab kuch same).
- Online payment: "Pay Securely Online" button → Stripe Checkout
  (Card, Apple Pay, Google Pay, Link).
- Prices server par dobara verify hoti hain (Firebase product list / bundled
  catalog) — koi browser se price change karke sasta nahi khareed sakta.
- Har order automatically Firebase `store/orders` me save hota hai — aapke
  admin panel me dikhega (`Awaiting Payment` → `Paid`).
- Cash on Delivery pehle ki tarah kaam karta hai.
- Payment cancel hone par basket safe rehta hai.

## Products add / edit karna (Admin Panel)

Site me **pehle se Admin Panel** hai — products Firebase me save hote hain, is liye
ek dafa add/edit karo aur **har device** (mobile/laptop/tablet) par turant update ho
jata hai. Koi code nahi likhna:

1. Site kholo aur address ke aakhir me `?admin=1` lagao, jaise
   `https://AAPKI-SITE.netlify.app/?admin=1` → login box khud aa jayega.
2. Admin account ka password dalo (Firebase Authentication me
   `enlightedpices@gmail.com` wala account).
3. Admin Panel me:
   - **Naya product:** naam, price, category, description, photos (kam az kam 2),
     sizes + har size ka price, colors — form bhar ke **Save**.
   - **Edit:** product list me **Edit** dabao → tabdeeli karo → **Save**.
   - **Delete:** usi list se **Delete**.
4. Saved hone par "Products saved. All connected devices will receive the update."
   message aata hai — sab customers ko naya product dikhne lagta hai.
5. **Online payment me naya product khud aa jata hai** — server har order par
   price Firebase se khud check karta hai (taqreeban 1 minute me refresh).

⚠️ **Backup:** Admin Panel me **Backup** dabao → product list ki JSON file
download ho gi. Galti ho jaye to **Restore** se wapis aa jati hai.
Password bhool jayein? Firebase Console → Authentication → user → Reset password.

## Deploy kaise karein (Netlify — recommended)

Netlify par **drag & drop sirf static site** deta hai — payments ke liye
GitHub se connect karna zaroori hai (is se Netlify Functions bhi deploy hoti
hain). Ek dafa ka setup hai:

### 1) GitHub par upload
1. github.com → account → **New repository** → naam e.g. `mypalestine-store` → Create.
2. Repo me **"uploading an existing file"** → laptop ka folder
   `7681decf-upload` kholo → us ka **poora content** (Ctrl+A) select kar ke
   drag karo. Bas ye 5 cheezein jani chahiye:
   - `netlify.toml`, `README.md`
   - `lib` folder
   - `netlify` folder (functions pehle se bundled hain)
   - `public` folder
3. ⚠️ `.env`, `node_modules`, **aur `package.json` / `package-lock.json`
   upload na karein** — deploy ko npm install ki zaroorat nahi (is liye build
   kabhi fail nahi hota). Ye folder me rakhe hi nahi gaye, is liye ghalti ka
   koi chance nahi.
4. Commit.

### 2) Netlify par site banao
1. [app.netlify.com](https://app.netlify.com) → sign in (GitHub se).
2. **Add new site → Import an existing project → GitHub** → apna repo select karo.
3. Settings khud `netlify.toml` se aa jayengi (publish `public`, functions
   `netlify/functions`, koi build command nahi). **Deploy site** dabao.
4. Link milega jaise `https://mypalestine-store.netlify.app` — **har laptop,
   mobile par khulega**. 🎉

> Purana deploy "Failed" dikh raha ho to ghabrana nahi: naya commit aane par
> Netlify khud fresh deploy karta hai. Zabardasti retry ke liye
> **Deploys → Trigger deploy → Clear cache and deploy site**.

### 3) Stripe key daalo (payments ON)
Netlify → apni site → **Site configuration → Environment variables → Add**:

| Key | Value |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe Dashboard → Developers → API keys → **Secret key** (`sk_live_...` ya `sk_test_...`; restricted key `rk_...` bhi chalegi) |

Save → **Deploys → Trigger deploy → Deploy site**. Bas — "Pay Securely Online"
button live ho jayega.

Publishable key (`pk_...`) ki zaroorat **nahi** hai.

### 4) Webhook (optional, recommended)
Stripe → Developers → Webhooks → **Add endpoint**:
- URL: `https://AAPKI-SITE.netlify.app/api/stripe-webhook`
- Event: `checkout.session.completed`

Jo **Signing secret** (`whsec_...`) mile → Netlify Environment variables me
`STRIPE_WEBHOOK_SECRET` ke naam se add karo → redeploy.

(Webhook ke bina bhi order paid mark hota hai — success page verify karta hai.)

## Apne laptop par dekhna / test karna

**Files kahan hain:** `C:\Users\enlig\Documents\Qoder\2026-12-07\7681decf`

**Options:**
1. **Sirf design dekhna:** `public/index.html` par double-click.
2. **Poori site (backend ke sath):**
   - Ek dafa Node.js LTS install karo: https://nodejs.org
   - **`START-WEBSITE.bat`** par double-click → browser khud khulega
     `http://localhost:4242`
   - Black window khuli rakho (band = site band).
3. Stripe testing: `.env` me `STRIPE_SECRET_KEY=sk_test_...` dalo aur test card
   `4242 4242 4242 4242`, koi future date, koi CVC use karo.

## Zaroori baatein

- **`.env` / secret key** kabhi GitHub, Netlify ke public files, ya kisi ko
  na bhejein. Key sirf Netlify Environment variables me (ya local `.env`) rehni
  chahiye.
- Client ke **apne Stripe account** ki key use karein. Live payments ke liye
  Stripe account activate hona zaroori hai.
- Netlify Functions free plan is store ke liye kaafi hain (125k calls/month).

## Project files

```
public/index.html      Aapki website (same design & products)
server.js              Local dev server (same API as Netlify functions)
lib/store.js           Shared: pricing, validation, Firebase orders
lib/stripe.js          Stripe client + key detection
lib/http.js            Function request/response helpers
lib/products-fallback.json  Saare products ka server-side price snapshot
netlify/functions/*    ★ Deploy hone wali PRE-BUNDLED functions (self-contained)
netlify/functions-src/*  Functions ka editable source (future changes ke liye)
netlify.toml           Netlify settings + /api/* -> functions rewrites
package.json           Sirf LOCAL dev ke liye — GitHub par upload na karein
.env                   ★ Local settings (Stripe key yahan, GitHub par na jaye)
START-WEBSITE.bat      One-click local preview (sirf local)
```
