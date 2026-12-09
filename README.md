# Counsel Circle (Legal Help Platform)
AI-assisted lawyer matching marketplace & case escrow management platform.

### Quick Start
Needs Node.js 22.13 or newer (it uses the built-in `node:sqlite`). There are no npm dependencies.
```bash
cd counsel-circle
cp .env.example .env    # then fill in the keys you need
node server.js
```
Then visit `http://localhost:3000` in your web browser. Run the tests with `npm test`.

See `counsel-circle/README.md` for full documentation and architecture details.

### Deploy (Render)
`render.yaml` describes the whole service on Render's free plan: a Node web service with a health check. The free plan has no persistent disk, so the database resets to the demo data on every restart; `render.yaml` shows the paid setup that keeps data.

1. In Render: **New + → Blueprint**, connect this GitHub repository.
2. Fill in the secrets Render asks for:
   - `ADMIN_PASSWORD`: the admin password (applied at every start)
   - `GEMINI_API_KEY`: AI features (they fall back to offline answers without it)
   - `SMTP_USER` / `SMTP_PASS`: Gmail address and App Password for email sign-in codes
   - `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`: payments (booking is refused in production without them)
3. After the first deploy, add the site's domain in Firebase → Authentication → Settings → Authorized domains, so Google sign-in works there.

In production, sample accounts that still use the public demo password cannot sign in.
