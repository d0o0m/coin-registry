# Setting up the coin registry on Cloudflare

Everything here is clicking in a web browser, roughly 30–40 minutes in total. You never run commands. Cloudflare renames menus now and then; if a label doesn't match exactly, look for the closest one, or send Claude a screenshot.

**What you send Claude:** only the **Database ID** in step 5, and "done" (or a screenshot if something's red) at the end. **Never** send passwords, card details, API keys, or the three secret values in step 9.

---

## Part A: before Phase 1a is merged

### 1. Make the GitHub repo private
1. Open github.com → your **coin-registry** repo → **Settings** (top right of the repo).
2. Stay on **General**, scroll right to the bottom to **Danger Zone**.
3. **Change visibility** → **Change to private** → confirm, following GitHub's prompts.

### 2. Create a free Cloudflare account
1. Go to **dash.cloudflare.com/sign-up**.
2. Enter your email and a strong password (save it in your password manager) → **Sign up**.
3. Open the verification email from Cloudflare and click the link.
4. If Cloudflare asks you to add a website or domain, **skip it**. You don't need one.

### 3. Turn on Zero Trust (this is the email login)
1. In the Cloudflare dashboard's left menu, click **Zero Trust**.
2. Choose a **team name**. It becomes part of the login address, so pick something that doesn't name you or the collection, e.g. `vault-7342`. Write it down.
3. Choose the **Free** plan (up to 50 users, $0).
4. Cloudflare asks for payment details. This is required even for the free plan, and **you will not be charged**. Enter them and finish.
5. Your **team domain** is `your-team-name.cloudflareaccess.com`. You'll need it in step 9.

### 4. Turn on R2 and create the photo bucket
1. Left menu → **Storage & databases** → **R2 Object Storage** (or just **R2**).
2. If asked, **enable / purchase R2**. It's the free tier (10 GB); the card from step 3 covers the sign-up, and nothing is charged inside the free limits.
3. **Create bucket**:
   - **Name:** `coin-photos` (exactly).
   - **Location:** Automatic.
   - **Default storage class:** Standard.
4. **Create bucket**. Don't turn on public access or a public domain. The photos must stay private.

### 5. Create the database and send Claude its ID
1. Left menu → **Storage & databases** → **D1 SQL Database** (or **D1**).
2. **Create** (or **Create database**):
   - **Name:** `coin-registry` (exactly).
   - **Location:** leave it as is.
3. **Create**. On the database's page, find **Database ID**, a long code like `a1b2c3d4-….`.
4. **Copy it and send it to Claude.** It isn't a secret. Claude puts it into the Phase 1a pull request.

Then tell Claude **"merge Phase 1a"** when you're ready.

---

## Part B: after Phase 1a is merged

### 6. Connect the repo so Cloudflare builds the app
1. Left menu → **Compute (Workers)** → **Workers & Pages** → **Create** (or **Create application**).
2. Choose **Import a repository** (sometimes **Connect to Git**) → **GitHub**.
3. GitHub asks you to install the **Cloudflare Workers and Pages** app:
   - Choose **Only select repositories** → pick **coin-registry** → **Install & Authorize**.
4. Back in Cloudflare, select **coin-registry** and fill in:
   - **Project name:** `coin-registry` (exactly. It has to match the app's settings.)
   - **Build command:** leave empty.
   - **Deploy command:** `npx wrangler deploy` (usually filled in already).
   - **Non-production branch deploy command:** `npx wrangler versions upload` (usually filled in already).
   - **Path / root directory:** leave as `/`.
5. **Create and deploy** (or **Save and Deploy**). Wait about two minutes for **Success**.
6. If you open the app's address now, it says **"Setup not finished"**. That's expected and correct: it stays locked until steps 7–9 are done.

### 7. Put the email login in front of the app
1. **Workers & Pages** → **coin-registry** → **Settings** → **Domains & Routes**.
2. On the **workers.dev** row, click **Enable Cloudflare Access**.
3. On the **Preview URLs** row, also click **Enable Cloudflare Access**. That locks the test versions Claude makes for each pull request.
4. Click **Manage Cloudflare Access** (on the workers.dev row). Make sure the policy allows **only your email address**. If any other address or "everyone" is listed, remove it. **Save**.

### 8. Copy the two "AUD" codes
1. Left menu → **Zero Trust** → **Access** (sometimes **Access controls**) → **Applications**.
2. Open the application for the worker (named like **coin-registry** or **coin-registry - Production**).
3. Find **Application Audience (AUD) Tag**, a long code. Copy it into a note on your phone or computer.
4. Go back to **Applications**, open the one for preview URLs (named like **Cloudflare Workers Preview URLs**), and copy its AUD tag too.

### 9. Add the three secrets to the app
1. **Workers & Pages** → **coin-registry** → **Settings** → **Variables and Secrets** → **Add**.
2. Add each of these with **Type: Secret** (not Text):

   | Variable name | Value |
   |---|---|
   | `TEAM_DOMAIN` | your team domain from step 3, e.g. `vault-7342.cloudflareaccess.com` |
   | `ACCESS_AUD` | the production AUD code, a comma, then the preview AUD code |
   | `OWNER_EMAILS` | your email address (the one you sign in with) |

3. **Deploy** (or **Save**). The app picks them up within a minute.

### 10. Try it
1. On your iPhone, open Safari and go to the app's address. It's shown on the worker's page in Cloudflare, like `https://coin-registry.your-name.workers.dev`.
2. Cloudflare's login page appears → enter your email → open the code it emails you → enter it.
3. The app should show **three green ticks**: Sign-in, Database, Photo storage. Next IDs should all start at 1 (`PB-001`, `ITM-00001`, …).
4. Add it to your home screen: **Share** → **Add to Home Screen** → **Add**.
5. Safety check: open a **private** Safari tab, go to the same address and try a **different** email. Cloudflare should refuse to send it a code, or the app should say the email isn't allowed.

Tell Claude **"done"**, or send a screenshot if anything is red.

---

## Later phases (no action yet)
- **Phase 2:** free accounts with Numista, a metals price service and Anthropic. Each key goes in **Variables and Secrets** as a Secret (`NUMISTA_API_KEY`, `METALS_API_KEY`, `ANTHROPIC_API_KEY`). Claude will add exact steps here.
- **Phase 4:** a read-only login for an executor: one more email in step 7's policy, plus `VIEWER_EMAILS`.

## If something goes wrong
- **"Setup not finished"** after step 9: a secret name is misspelled or set as Text instead of Secret. Check the three names exactly.
- **"Sign-in token is for a different app"**: the `ACCESS_AUD` value doesn't match. Copy the AUD tags again (step 8).
- **"This email is not allowed"**: `OWNER_EMAILS` doesn't exactly match the email you signed in with.
- **Build failed** in step 6: send Claude a screenshot of the build log (Workers & Pages → coin-registry → Deployments → the failed one).
