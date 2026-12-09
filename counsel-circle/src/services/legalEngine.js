'use strict';
// The built-in legal "engine": keyword triage of a problem description,
// the weighted lawyer-matching formula and the offline legal Q&A replies.
// Pure functions: no HTTP, no database.

// --- AI Intake & Legal Triage Engine (Simulated Specialized LLM) ---
function analyzeLegalIntake(problemText, city = 'Bengaluru', userBudget = 3000) {
  const text = (problemText || '').toLowerCase();
  
  let categoryId = 'consumer-complaints';
  let urgency = 'medium';
  let caseType = 'Consumer Protection & Dispute';
  let statutoryBasis = 'Consumer Protection Act 2019';
  let typicalNoticeDays = 30;
  
  // Keyword-based intelligence for category detection
  if (text.includes('rent') || text.includes('deposit') || text.includes('landlord') || text.includes('tenant') || text.includes('flat') || text.includes('evict') || text.includes('lease')) {
    categoryId = 'tenant-disputes';
    caseType = text.includes('deposit') ? 'Security Deposit Withholding Dispute' : 'Tenancy Agreement Breach & Eviction Defense';
    statutoryBasis = 'State Rent Control Act & Model Tenancy Act principles';
    typicalNoticeDays = 15;
  } else if (text.includes('cheque') || text.includes('check') || text.includes('bounce') || text.includes('138') || text.includes('dishonour') || text.includes('debt') || text.includes('unpaid invoice')) {
    categoryId = 'cheque-bounce';
    caseType = 'Section 138 Negotiable Instruments Act Cheque Dishonour';
    statutoryBasis = 'Section 138, Negotiable Instruments Act 1881';
    typicalNoticeDays = 30;
    urgency = 'high'; // Cheque bounce has strict 30-day statutory limitation window
  } else if (text.includes('salary') || text.includes('termination') || text.includes('fired') || text.includes('gratuity') || text.includes('employer') || text.includes('workplace')) {
    categoryId = 'employment-labor';
    caseType = 'Employment Law & Wrongful Severance Claim';
    statutoryBasis = 'Industrial Disputes Act & Payment of Gratuity Act';
    typicalNoticeDays = 15;
  } else if (text.includes('property') || text.includes('builder') || text.includes('possession') || text.includes('deed') || text.includes('land') || text.includes('rera')) {
    categoryId = 'property-disputes';
    caseType = 'Property Rights & RERA Consumer Representation';
    statutoryBasis = 'Real Estate (Regulation and Development) Act (RERA) 2016';
    typicalNoticeDays = 45;
  }

  // Urgency Detection
  if (text.includes('today') || text.includes('urgent') || text.includes('police') || text.includes('notice received') || text.includes('threat') || text.includes('court tomorrow')) {
    urgency = 'urgent';
  } else if (text.includes('bounced') || text.includes('evict within') || text.includes('deadline')) {
    urgency = 'high';
  }

  // Monetary extraction
  const moneyMatch = text.match(/(?:rs\.?|₹|inr)\s?([\d,]+)/i) || text.match(/([\d,]+)\s?(?:rupees|lakh|thousand|k)/i);
  let estimatedAmount = 'Undisclosed';
  if (moneyMatch) {
    estimatedAmount = '₹' + moneyMatch[1];
  }

  // Synthesize Key Facts
  const keyFacts = [
    `Primary grievance identified under ${caseType}.`,
    `Jurisdiction location designated as ${city}.`,
    `Statutory limitation timeframe requires formal demand notice within ${typicalNoticeDays} calendar days.`,
    `Estimated stake or financial impact: ${estimatedAmount}.`,
    `Initial client description captured in intake session.`
  ];

  // Timeline synthesis
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const timeline = [
    { date: 'Initial Dispute Origin', event: 'Occurrence of grievance described by client.' },
    { date: dateStr, event: 'AI Legal Triage conducted on Counsel Circle platform.' },
    { date: `Next ${typicalNoticeDays} Days`, event: 'Statutory demand notice issuance recommended.' }
  ];

  const evidenceNeeded = [
    'Written contract, lease agreement, or invoice copy',
    'Bank account statement showing transaction or dishonour memo',
    'Prior communication trail (WhatsApp, Emails, or SMS records)',
    'Proof of identity and address'
  ];

  const plainLanguageExplanation = `In simple terms, when facing this situation, the Indian legal procedure mandates issuing a formal legal demand notice granting the opposing party a statutory window (typically ${typicalNoticeDays} days) to cure the default or refund the monies before criminal or civil court petitions can be formally instituted. Most parties settle immediately upon receiving an advocate's formal letterhead notice.`;

  return {
    categoryId,
    urgency,
    caseType,
    statutoryBasis,
    estimatedAmount,
    aiSummary: {
      caseType,
      keyFacts,
      timeline,
      evidenceList: evidenceNeeded,
      clientGoal: `Seek full financial restitution and statutory interest via formal advocate-drafted demand notice.`,
      statutoryBasis,
      plainExplanation: plainLanguageExplanation,
      disclaimer: "LEGAL NOTICE: This assessment is generated for informational and triage purposes only and does NOT constitute formal legal advice. No attorney-client relationship is formed until a licensed advocate reviews your brief and you execute an engagement agreement."
    }
  };
}

// --- Smart Weighted Matching Engine (Section 7 Formula) ---
function calculateLawyerMatches(caseData, store) {
  const lawyers = store.lawyers.filter(l => l.verificationStatus === 'verified' && l.acceptingCases);
  const clientCategory = caseData.categoryId;
  const clientBudget = Number(caseData.budget || 3000);
  const clientCity = (caseData.city || 'Bengaluru').toLowerCase();
  const clientLanguage = (caseData.language || 'English').toLowerCase();

  const scoredLawyers = lawyers.map(lawyer => {
    let score = 0;
    const reasons = [];

    // 1. Category and sub-category fit (30%)
    if (lawyer.categories.includes(clientCategory)) {
      score += 30;
      reasons.push("Specializes in your exact legal category");
    } else {
      score += 5; // General civil practice fallback
    }

    // 2. Budget fit (20%)
    const minPkg = lawyer.packages && lawyer.packages.length > 0 ? Math.min(...lawyer.packages.map(p => p.price)) : lawyer.consultationFee;
    if (minPkg <= clientBudget) {
      score += 20;
      reasons.push(`Packages start from ₹${minPkg.toLocaleString('en-IN')}, within your budget`);
    } else if (minPkg <= clientBudget * 1.3) {
      score += 12;
      reasons.push(`Slightly above budget (starts at ₹${minPkg.toLocaleString('en-IN')})`);
    } else {
      score += 5;
    }

    // 3. Location and court jurisdiction (15%)
    if (lawyer.city.toLowerCase() === clientCity) {
      score += 15;
      reasons.push(`Local advocate in ${lawyer.city} (practices in ${lawyer.courts[0] || 'Local Courts'})`);
    } else {
      score += 8;
      reasons.push("Available for remote virtual consultation and digital notice drafting");
    }

    // 4. Language fit (10%)
    const langs = lawyer.languages.map(l => l.toLowerCase());
    if (langs.includes(clientLanguage)) {
      score += 10;
      reasons.push(`Fluent in ${caseData.language || 'English'}`);
    } else {
      score += 5;
    }

    // 5. Rating and completed cases (15%)
    const ratingScore = Math.min(15, (lawyer.rating / 5) * 12 + Math.min(3, lawyer.completedCases / 30));
    score += Math.round(ratingScore);
    if (lawyer.rating >= 4.8) {
      reasons.push(`Top-rated (${lawyer.rating}★ across ${lawyer.completedCases} cases)`);
    }

    // 6. Response time and availability (10%)
    if (lawyer.responseTimeMinutes <= 20) {
      score += 10;
      reasons.push(`Lightning fast responder (~${lawyer.responseTimeMinutes} mins avg)`);
    } else if (lawyer.responseTimeMinutes <= 45) {
      score += 8;
      reasons.push(`Quick responder (~${lawyer.responseTimeMinutes} mins)`);
    } else {
      score += 5;
    }

    return {
      lawyer,
      matchScore: Math.min(99, Math.max(50, Math.round(score))),
      reasons
    };
  });

  // Sort descending by matchScore
  scoredLawyers.sort((a, b) => b.matchScore - a.matchScore);
  return scoredLawyers;
}

// Built-in Indian Legal Knowledge Triage Engine (Fallback when GEMINI_API_KEY is not provided or offline)
function generateLegalAssistantResponse(message, history = [], userRole = 'guest') {
  const text = (message || '').toLowerCase();

  // 1. Tenancy / Security Deposit / Eviction
  if (text.includes('deposit') || text.includes('rent') || text.includes('landlord') || text.includes('tenant') || text.includes('evict') || text.includes('lease') || text.includes('flat')) {
    return `### 🏛️ Tenancy & Security Deposit Dispute Guidance

In India, security deposit retention and tenancy terms are governed by **Model Tenancy Act** principles and relevant State Rent Control Acts (such as Karnataka Rent Act, Maharashtra Rent Control Act).

#### Key Legal Rights & Principles:
- **Mandatory Return Window:** A landlord must refund the security deposit within **30 days** of vacating the property and handing over vacant possession.
- **Permissible Deductions:** Deductions are strictly limited to unpaid utility arrears or actual, documented physical damage beyond normal wear and tear. Arbitrary painting charges without agreement are legally disputable.
- **Unlawful Eviction:** Landlords cannot cut utilities (water/power) or lock premises without a formal court decree from the Rent Tribunal.

#### Recommended Action Plan:
1. **Send a 15-Day Statutory Legal Demand Notice:** Issued through a verified advocate demanding refund with statutory interest (9-12% p.a.). Over 70% of deposit disputes resolve at this stage.
2. **Compile Documentary Proof:** Tenancy agreement, bank transfer proofs, handover inspection photos/videos, and communication history.
3. **Escalate to Rent Tribunal / Small Causes Court:** If unpaid, your advocate can file a summary recovery proceeding under Order 37 CPC.

💡 *Next Step:* Click **"Start Case Intake"** on Counsel Circle to generate a structured AI Case Brief and get matched with verified tenancy advocates through milestone escrow.`;
  }

  // 2. Cheque Dishonour / Section 138 NI Act
  if (text.includes('cheque') || text.includes('check') || text.includes('bounce') || text.includes('138') || text.includes('dishonour') || text.includes('debt') || text.includes('unpaid invoice')) {
    return `### ⚖️ Cheque Dishonour (Section 138, Negotiable Instruments Act 1881)

Cheque bounce for insufficient funds or "stop payment" is a **cognizable quasi-criminal offense** with strict statutory limitation windows under Indian law.

#### Strict 4-Step Statutory Limitation Timeline:
1. **Bank Return Memo:** Ensure the cheque was deposited within its 3-month validity and obtain the Bank Memo stating reasons (e.g., *"Funds Insufficient"*).
2. **Mandatory 30-Day Legal Demand Notice:** You MUST issue a formal statutory notice through an advocate within **30 days** from the exact date you received the bank return memo.
3. **15-Day Cure Period:** The drawer has **15 calendar days** from receipt of your legal notice to pay the full cheque amount.
4. **1-Month Window to File Criminal Complaint:** If they fail to pay within 15 days, the cause of action arises. You must file a criminal complaint under Section 138 before the competent Judicial Magistrate within **30 days**.

#### Potential Penalties:
- Imprisonment up to **2 years**, or fine up to **twice the cheque amount**, or both.
- Interim compensation up to **20%** of the cheque value under Section 143A NI Act.

⚠️ *Urgent Advisory:* Verify the date on your Bank Return Memo immediately. If you are close to the 30-day notice deadline, initiate your case intake right away.`;
  }

  // 3. Consumer Protection / Defective Goods / Deficiency of Service
  if (text.includes('consumer') || text.includes('refund') || text.includes('defective') || text.includes('warranty') || text.includes('service') || text.includes('e-commerce') || text.includes('product') || text.includes('flight') || text.includes('cancelled')) {
    return `### 🛍️ Consumer Dispute & Redressal (Consumer Protection Act 2019)

Under the **Consumer Protection Act, 2019**, consumers have statutory protection against unfair trade practices, misleading advertisements, and deficiency in goods or services.

#### Your Entitlements:
- **Full Refund & Replacement:** For defective products, counterfeit items, or unrendered services.
- **Product Liability:** Compensation for financial loss, mental harassment, or damage caused by defective products.
- **Jurisdiction:** You can file a complaint electronically via **e-Daakhil** or at the District Consumer Commission having jurisdiction over your place of residence.

#### Standard Procedural Steps:
1. **Pre-Litigation Statutory Notice:** Send a formal 15 to 30 days notice to the vendor/company demanding a full refund and damages.
2. **Maintain Documentation:** Keep tax invoices, warranty cards, customer care grievance tickets, and photographic proof.
3. **Consumer Commission Filing:** If unresolved, file an e-complaint before the District Consumer Disputes Redressal Commission (DCDRC).`;
  }

  // 4. Milestone Escrow & Platform Security
  if (text.includes('escrow') || text.includes('fee') || text.includes('pricing') || text.includes('safe') || text.includes('payment') || text.includes('money') || text.includes('refund')) {
    return `### 🛡️ How Milestone Escrow Works on Counsel Circle

Counsel Circle eliminates financial risk for both clients and advocates through a **Milestone-Based Escrow Model**:

1. **Upfront Clarity:** When you engage an advocate, the scope of work is divided into transparent milestones (e.g. *Milestone 1: Notice Drafting & Strategy (₹1,500)* $\\rightarrow$ *Milestone 2: Notice Dispatch & Proof of Service (₹1,500)*).
2. **Escrow Funding:** The client deposits milestone funds into Counsel Circle's escrow. The funds are securely locked—the advocate cannot withdraw them prematurely.
3. **Review & Approval:** The advocate uploads the drafted deliverable (e.g. Legal Notice PDF) to your shared case workspace for your review.
4. **Client-Controlled Release:** Funds are released to the advocate **only after you click "Approve Deliverable & Release Escrow"**.
5. **Admin Dispute Mediation:** If an advocate fails to deliver or a dispute arises, the Compliance Desk reviews the case log and can refund or arbitrate escrow funds.`;
  }

  // 5. Advocate Verification & Bar Council ID
  if (text.includes('lawyer') || text.includes('advocate') || text.includes('bar council') || text.includes('verified') || text.includes('credential') || text.includes('qualification')) {
    return `### 👨‍⚖️ Verified Advocates & Bar Council ID Integrity

On Counsel Circle, every practicing legal practitioner undergoes rigorous verification:

- **Bar Council ID Verification:** Advocates must provide their official State Bar Council Enrollment Number (e.g., \`KAR/1842/2015\`, \`MAH/2104/2012\`) and proof of active practice.
- **Independent Compliance Review:** Our Chief Compliance Desk inspects credentials before an advocate is granted the **"Verified Advocate"** badge.
- **No Commission Slicing:** Transparent fixed packages with direct milestone-based legal deliverables.
- **Client Feedback:** Real client reviews and case resolution track records ensure high service quality.`;
  }

  // 6. Greetings & General Inquiries
  return `### 👋 Welcome to Counsel Circle AI Legal Assistant

I can assist you with preliminary legal triage, statutory timelines, and navigating our verified advocate marketplace.

#### How I can help you today:
- 🏢 **Tenancy & Landlord Disputes:** Security deposit withholding, eviction notices, and tenant rights.
- 📜 **Section 138 Cheque Bounce:** 30-day statutory notice requirements, bank memos, and criminal complaint procedures.
- 🛍️ **Consumer Protection:** Refunds, defective goods, and e-commerce service deficiency.
- 🛡️ **Milestone Escrow:** How payments are locked and only released upon your approval.
- ⚖️ **Finding an Advocate:** Matching with verified State Bar Council legal practitioners.

What dispute or question would you like help with? You can describe your situation in plain English.`;
}

module.exports = {
  analyzeLegalIntake,
  calculateLawyerMatches,
  generateLegalAssistantResponse
};
