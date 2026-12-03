# MainlyMoney Production Deployment & Subdomain Setup Guide

**Target Application Domain:** `https://app.orvane.in`  
**Root Domain Protection:** `orvane.in` (and `www.orvane.in`) hosts a live marketing site with active DNS records on Cloudflare. **Do NOT modify or delete root A/CNAME or MX/SPF email records.**

---

## 1. Cloudflare DNS Configuration for `app.orvane.in`

To route traffic to MainlyMoney without touching the live marketing site:

1. Log into your **Cloudflare Dashboard** and select the `orvane.in` zone.
2. Go to **DNS** -> **Records**.
3. Click **Add record**:
   - **Type:** `CNAME` (or `A` if using a static VPS IP)
   - **Name:** `app` (this creates `app.orvane.in`)
   - **Target:** `<your-docker-host-or-paas-domain>` (e.g., your Railway, Render, Fly.io, or VPS host)
   - **Proxy status:** Proxied (Orange Cloud enabled for free Cloudflare SSL, DDoS mitigation, and edge caching)
   - **TTL:** Auto
4. In **SSL/TLS**:
   - Set encryption mode to **Full** or **Full (strict)**.
5. In **Custom Rules / Page Rules** (optional):
   - You may enforce HTTPS on `app.orvane.in/*`.

---

## 2. Supabase PostgreSQL & Auth Setup

MainlyMoney uses Supabase for authentication, user profiles, approval states, and data storage:

1. Open your Supabase project dashboard at [supabase.com](https://supabase.com).
2. Navigate to the **SQL Editor**.
3. Open the file [`supabase/schema.sql`](file:///e:/MainlyMoney/supabase/schema.sql) in this repository.
4. Copy its entire contents and run it in the SQL Editor.
   - This creates:
     - `public.profiles` with `role='user'` and `status='pending'` by default
     - `public.transactions`, `public.budgets`, `public.savings_goals`, `public.user_preferences`
     - `public.ai_usage_logs` and `public.voice_sessions`
     - `public.system_settings` (kill switches and quotas)
     - Row Level Security (RLS) policies isolating each user's financial data
     - The automatic `handle_new_user()` registration trigger
5. In **Authentication** -> **URL Configuration**:
   - **Site URL:** `https://app.orvane.in`
   - **Redirect URLs:** `https://app.orvane.in/*` and `http://localhost:3000/*` (for local development).

---

## 3. Environment Variables Configuration

Create a `.env` file on your production host with the following keys (see [`.env.example`](file:///e:/MainlyMoney/.env.example)):

```bash
PORT=3000
NODE_ENV=production
APP_URL=https://app.orvane.in

# Supabase Credentials (keep SECRET_KEY server-side only)
SUPABASE_URL=https://rotjiixkzbyalzrlketd.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
SUPABASE_SECRET_KEY=your-supabase-secret-role-key

# Designate your Administrator account email
ADMIN_EMAIL=admin@orvane.in

# Google Gemini API
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-3.8-flash

# Bolna Voice (Optional Web Call SDK)
BOLNA_API_KEY=
BOLNA_AGENT_ID=
```

---

## 4. Bootstrapping Your First Administrator

1. Open `https://app.orvane.in` (or `http://localhost:3000` locally).
2. Click **Sign In / Register** in the top-right header.
3. Sign up with the exact email address specified in `ADMIN_EMAIL` (e.g. `admin@orvane.in`).
4. Upon authentication, the backend automatically verifies the email, elevates the account to `role='admin'`, sets `status='approved'`, and unlocks the **Admin Dashboard** tab in the navigation sidebar.

---

## 5. Gemini AI Safeguards & Spend Controls

The server enforces strict limits to protect your Gemini balance (~$15 balance safeguard):

- **Concurrency Lock:** Max 1 simultaneous Gemini request per user account.
- **Sliding-Window Rate Limiter:** Max 2 requests per minute per user.
- **Daily User Quota:** Max 10 requests per day per user (configurable in Admin Dashboard).
- **Monthly User Quota:** Max 150 requests per month per user.
- **Global Daily Spend Cap:** $0.50 / day.
- **Global Monthly Spend Cap:** $10.00 / month.
- **Emergency Kill Switches:** Global AI and Gemini Kill Switches toggleable in real time from the Admin Dashboard.
- **Zero UI Downtime:** If spend caps or rate limits trigger, clients seamlessly fall back to local mathematical calculations without throwing errors or breaking the interface.

---

## 6. Docker Deployment

Build and run the containerized application:

```bash
# Build the Docker image
docker build -t mainlymoney:latest .

# Run the container
docker run -d \
  --name mainlymoney-app \
  -p 3000:3000 \
  --env-file .env \
  mainlymoney:latest
```

Verify health:
```bash
curl http://localhost:3000/api/health
```
Expected output:
```json
{"ok":true,"aiConfigured":true,"supabaseConfigured":true,"model":"gemini-2.5-flash"}
```

