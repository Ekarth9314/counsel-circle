# Counsel Circle (AI-Assisted Legal Help Platform)
> *"Where Legal Triage Meets Verified Advocacy"*

**Counsel Circle** is an AI-assisted legal intake and verified advocate matching marketplace designed to solve everyday civil, consumer, and tenancy disputes.

---

## 🏛️ Key Features

1. **AI Legal Triage & Guided Intake:**
   - Multi-step conversational intake in plain language (with simulated multilingual voice dictation).
   - Real-time classification of legal categories (Tenancy, NI Act 138 Cheque Dishonour, Consumer Redressal).
   - Dynamic **Case Brief** synthesizer: facts, dispute timeline, evidence checklist, client goals, and plain-language legal explanation.
   - Built-in compliance & statutory disclaimers ("Information only; not legal advice").

2. **Smart 6-Factor Weighted Matching Engine:**
   - Algorithmic scoring formula:
     $$\text{Score} = (0.30 \times \text{Category}) + (0.20 \times \text{Budget}) + (0.15 \times \text{Location}) + (0.10 \times \text{Language}) + (0.15 \times \text{Rating}) + (0.10 \times \text{Availability})$$
   - Matches clients with verified advocates and transparently explains why each advocate was chosen.

3. **Bar Council ID Verification & Portals:**
   - Bar Council Enrollment ID verification checks (e.g. `KAR/1842/2015`).
   - Lawyer portal with incoming AI-prepared case briefs, one-click Accept / Decline (with automatic re-routing).
   - Fixed-price packages and consultation scheduling.

4. **Shared Case Workspace & Live Pipeline Tracker:**
   - 5-Stage Live Visual Progress Pipeline:
     `Intake` $\rightarrow$ `Lawyer Engaged` $\rightarrow$ `Notice Drafted` $\rightarrow$ `Notice Dispatched/Served` $\rightarrow$ `Resolved & Closed`
   - Milestone-based escrow payments: clients fund milestones into escrow; release occurs only when client approves advocate deliverables.
   - Realistic advocate-drafted statutory demand notice document preview.
   - Verified post-case reviews and ratings.

5. **Admin Compliance & Dispute Desk:**
   - Review pending lawyer Bar Council credentials.
   - Mediate disputes and handle escrow refunds/releases.
   - Platform fee configuration & AI safety monitoring.

---

## 🚀 How to Run

1. Navigate to the `counsel-circle` directory:
   ```bash
   cd counsel-circle
   ```

2. Start the server (zero external dependencies required; uses Node.js standard library):
   ```bash
   npm start
   # or
   node server.js
   ```

3. Open your browser and visit:
   ```
   http://localhost:3000
   ```

---

## 👥 Switching Roles in the Interactive Prototype
Use the top demo bar on the website to switch between roles anytime:
- **Client 1:** Rahul Sharma (Bengaluru - Tenancy Deposit Dispute)
- **Client 2:** Priya Nair (Mumbai - Commercial Cheque Dishonour)
- **Lawyer 1:** Adv. Ananya Deshmukh (Verified Advocate - High Court of Karnataka)
- **Lawyer 2:** Adv. Rajesh K. Verma (Verified Advocate - Cheque Bounce Specialist)
- **Lawyer 5:** Adv. Harshvardhan Rao (Pending Bar ID Verification)
- **Admin:** Chief Compliance Desk (Approve Bar IDs & arbitrate escrow)

---

## 🤖 AI Legal Chatbot & API

Counsel Circle includes an interactive **AI Legal Guide** chatbot powered by Google Gemini with an offline statutory triage knowledge engine:

- **Floating Widget:** Accessible from any page via the bottom-right floating trigger button with quick chips for common disputes.
- **Backend API:** `POST /api/chat`
  ```bash
  curl -X POST http://localhost:3000/api/chat \
    -H "Content-Type: application/json" \
    -d '{"message": "My landlord withheld my security deposit", "history": [], "role": "client"}'
  ```
- **Free API Key Setup (Google Gemini):**
  1. Get a free API key at [Google AI Studio](https://aistudio.google.com/).
  2. Open `.env` in `counsel-circle/` and set:
     ```env
     GEMINI_API_KEY=your_gemini_api_key_here
     GEMINI_MODEL=gemini-flash-lite-latest
     ```
  3. Start or restart the server (`node server.js`).
  *Note:* If no API key is set, the chatbot automatically runs on the built-in Indian legal triage engine (handling tenancy, Section 138 NI Act cheque bounce, consumer disputes, and escrow guidance with zero errors).
