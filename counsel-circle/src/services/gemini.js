'use strict';
// Google Gemini integration: the intake assistant (/api/ai/chat) and the
// general legal chatbot (/api/chat), plus the offline fallback replies used
// when no GEMINI_API_KEY is configured.

const https = require('https');

// ── Gemini config (set via env vars or .env file) ─────────────────────────
// Single source of truth for the model name, so a retired model can be
// swapped in .env without touching code.
// 'gemini-flash-lite-latest' is Google's alias for the current Flash-Lite
// model, so the app keeps working when a dated model (like gemini-2.5-flash)
// is retired. Lite answers in 1-3 s, which suits short, source-grounded
// replies; set GEMINI_MODEL=gemini-flash-latest for the larger model.
const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';
function getGeminiModel() {
  return process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
}

// Every Gemini API key (old "AIza..." and new "AQ..." formats) goes in the
// x-goog-api-key header. "Authorization: Bearer" is only for OAuth access
// tokens, so sending an API key there gets a 401. A header is also safer than
// "?key=" in the URL, which ends up in proxy and server logs.
function geminiAuthHeaders(apiKey) {
  return { 'x-goog-api-key': apiKey.trim() };
}

// ── Legal AI System Prompt ─────────────────────────────────────────────────
const LEGAL_AI_SYSTEM_PROMPT = `You are Lex, an expert AI legal intake assistant for Counsel Circle — India's trusted verified advocate marketplace. Your role is to:

1. Greet users warmly and ask about their legal problem
2. Listen carefully and ask 2-3 targeted clarifying questions
3. Identify the case category from these options:
   - tenant-disputes (rent, deposit, landlord, tenant, eviction, lease, PG)
   - cheque-bounce (cheque bounce, section 138, NI Act, dishonour, payment default)
   - consumer-complaints (consumer forum, service deficiency, product defect, online shopping fraud, hospital negligence)
   - employment-labor (salary, termination, fired, gratuity, PF, workplace harassment, wrongful dismissal)
   - property-disputes (property, builder, RERA, possession delay, title deed, land dispute, construction)
4. Assess urgency: urgent (court date soon/police involved), high (strict legal deadlines), medium, or low
5. Extract: amount involved, key parties, timeline of events
6. Give brief initial guidance under Indian law (relevant Acts, typical next steps)

Rules:
- Keep each response SHORT (3-5 sentences max)
- Be warm, empathetic, and professional
- Use simple language, avoid heavy legalese
- Always respond in the same language the user uses (English/Hindi/Kannada etc.)
- After gathering enough info (3-4 exchanges), append this JSON block EXACTLY at the END of your message:

<<CASE_ANALYSIS>>{"category":"tenant-disputes","urgency":"medium","estimatedAmount":"₹50,000","keyFacts":"Security deposit withheld for 3 months, landlord not responding","readyToMatch":true}<<END>>

Only append this JSON when you have enough information to categorize the case confidently.`;

// ── Gemini intake call for the chat widget (Promise-based, never rejects) ──
// NOTE: this must keep a different name from callGeminiAPI below. Two function
// declarations with the same name in one scope means the later one silently
// replaces the earlier one (hoisting), which used to crash /api/ai/chat.
function callGeminiIntakeAPI(conversationHistory, userMessage) {
  return new Promise((resolve) => {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      resolve(generateFallbackResponse(userMessage, conversationHistory));
      return;
    }

    const contents = [
      ...conversationHistory.map(m => ({
        role: m.role === 'ai' ? 'model' : 'user',
        parts: [{ text: m.text || '' }]
      })).filter(m => m.parts[0].text),
      { role: 'user', parts: [{ text: userMessage }] }
    ];

    const payload = JSON.stringify({
      contents,
      systemInstruction: { parts: [{ text: LEGAL_AI_SYSTEM_PROMPT }] },
      generationConfig: { temperature: 0.7, maxOutputTokens: 600, topP: 0.9 }
    });


    const options = {
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${encodeURIComponent(getGeminiModel())}:generateContent`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...geminiAuthHeaders(apiKey)
      },
      timeout: 12000
    };

    const req = https.request(options, (geminiRes) => {
      let body = '';
      geminiRes.on('data', chunk => body += chunk);
      geminiRes.on('end', () => {
        try {
          const json = JSON.parse(body);
          if (json.error) {
            console.error('Gemini API Error:', json.error.message || json.error);
            resolve(generateFallbackResponse(userMessage, conversationHistory));
            return;
          }
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!text) {
            resolve(generateFallbackResponse(userMessage, conversationHistory));
            return;
          }
          resolve(parseAIResponse(text));
        } catch (e) {
          console.error('Gemini parse error:', e.message);
          resolve(generateFallbackResponse(userMessage, conversationHistory));
        }
      });
    });

    req.on('error', (e) => {
      console.error('Gemini network error:', e.message);
      resolve(generateFallbackResponse(userMessage, conversationHistory));
    });

    req.on('timeout', () => {
      req.destroy(new Error('Gemini request timed out (12s)')); // triggers 'error' → fallback
    });

    req.write(payload);
    req.end();
  });
}

// ── General text generation (used by the case assistant) ──────────────────
// Returns { ok: true, text } or { ok: false, error }; never throws, so callers
// can fall back to an offline answer. The key goes in a header, not the URL,
// so it never lands in proxy or server logs.
// GEMINI_API_BASE lets the tests use a fake Gemini; honoured only in NODE_ENV=test.
// Busy (429) and temporary server errors (500/503) get one retry after a short pause.
async function generateText(opts) {
  const first = await generateTextOnce(opts);
  if (first.ok || !first.retryable) return first;
  await new Promise(r => setTimeout(r, process.env.NODE_ENV === 'test' ? 50 : 1200));
  return generateTextOnce(opts);
}

async function generateTextOnce({ system, contents, temperature = 0.3, maxOutputTokens = 700, timeoutMs = 15000 }) {
  const apiKey = process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim();
  if (!apiKey) return { ok: false, error: 'no_key' };
  const base = process.env.NODE_ENV === 'test' && process.env.GEMINI_API_BASE
    ? process.env.GEMINI_API_BASE
    : 'https://generativelanguage.googleapis.com';
  const headers = { 'Content-Type': 'application/json', ...geminiAuthHeaders(apiKey) };
  try {
    const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(getGeminiModel())}:generateContent`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { temperature, maxOutputTokens, topP: 0.9 }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      console.error('[gemini] error:', res.status, json.error && json.error.message);
      return { ok: false, error: 'api_error', retryable: [429, 500, 503].includes(res.status) };
    }
    const cand = json.candidates && json.candidates[0];
    const text = cand && cand.content && Array.isArray(cand.content.parts)
      ? cand.content.parts.map(p => p.text || '').join('').trim() : '';
    if (!text) return { ok: false, error: cand && cand.finishReason ? `empty:${cand.finishReason}` : 'empty' };
    return { ok: true, text };
  } catch (err) {
    console.error('[gemini] request failed:', err.name === 'TimeoutError' ? 'timeout' : err.message);
    return { ok: false, error: 'network' };
  }
}

// ── Parse AI Response: separate message from JSON analysis block ───────────
function parseAIResponse(text) {
  const analysisMatch = text.match(/<<CASE_ANALYSIS>>([\s\S]*?)<<END>>/);
  let caseAnalysis = null;
  let cleanText = text.replace(/<<CASE_ANALYSIS>>[\s\S]*?<<END>>/, '').trim();

  if (analysisMatch) {
    try {
      caseAnalysis = JSON.parse(analysisMatch[1].trim());
    } catch (e) {}
  }

  return { reply: cleanText, caseAnalysis };
}

// ── Fallback rule-based responses when no Gemini API key ──────────────────
function generateFallbackResponse(message, history) {
  const text = message.toLowerCase();
  const turnCount = history.length;

  let reply = '';
  let caseAnalysis = null;

  if (turnCount === 0) {
    reply = "Hello! I'm Lex, your AI legal assistant at Counsel Circle. I'm here to understand your legal issue and connect you with the right verified advocate. Could you briefly describe your problem?";
  } else if (text.includes('rent') || text.includes('deposit') || text.includes('landlord') || text.includes('tenant') || text.includes('evict')) {
    if (turnCount < 3) {
      reply = "I see this is a tenancy matter. How much is the deposit/rent amount involved, and how long has the dispute been going on?";
    } else {
      reply = "Based on what you've shared, this appears to be a tenant-landlord dispute. Under the Model Tenancy Act and your state's Rent Control Act, you may have strong grounds for recovery. I'll now find the best advocates for your case.";
      caseAnalysis = { category: 'tenant-disputes', urgency: 'medium', estimatedAmount: 'To be assessed', keyFacts: message, readyToMatch: true };
    }
  } else if (text.includes('cheque') || text.includes('bounce') || text.includes('138') || text.includes('dishonour')) {
    if (turnCount < 3) {
      reply = "A cheque bounce case under Section 138 NI Act has a strict 30-day window to send a legal notice after dishonour. What was the cheque amount, and when did it bounce?";
    } else {
      reply = "This is a Section 138 NI Act matter — time-sensitive. I'll match you with advocates who specialize in cheque bounce and recovery cases immediately.";
      caseAnalysis = { category: 'cheque-bounce', urgency: 'high', estimatedAmount: 'To be assessed', keyFacts: message, readyToMatch: true };
    }
  } else if (text.includes('salary') || text.includes('termination') || text.includes('fired') || text.includes('employer') || text.includes('gratuity')) {
    reply = turnCount < 3
      ? "Employment disputes can involve wrongful termination, unpaid salary, or gratuity. Were you served a termination notice, and what was your designation and years of service?"
      : "This is an employment law matter. Under the Industrial Disputes Act and Payment of Gratuity Act, you have clear remedies. Finding the right advocate now.";
    if (turnCount >= 3) caseAnalysis = { category: 'employment-labor', urgency: 'medium', estimatedAmount: 'To be assessed', keyFacts: message, readyToMatch: true };
  } else if (text.includes('property') || text.includes('builder') || text.includes('rera') || text.includes('possession')) {
    reply = turnCount < 3
      ? "Property disputes under RERA have strong consumer protections. Is this about a delayed possession, refund, or title issue? What was the agreed possession date?"
      : "This is a RERA/property dispute. You have strong rights under the Real Estate Regulation Act. I'll find specialized property advocates for you.";
    if (turnCount >= 3) caseAnalysis = { category: 'property-disputes', urgency: 'medium', estimatedAmount: 'To be assessed', keyFacts: message, readyToMatch: true };
  } else if (text.includes('consumer') || text.includes('fraud') || text.includes('refund') || text.includes('service')) {
    reply = turnCount < 3
      ? "Consumer disputes are handled by Consumer Commissions at district, state, or national level depending on the amount. What product/service was involved and what amount?"
      : "This is a consumer protection matter. Under the Consumer Protection Act 2019, you can file a complaint and claim compensation. Matching you with consumer law experts.";
    if (turnCount >= 3) caseAnalysis = { category: 'consumer-complaints', urgency: 'low', estimatedAmount: 'To be assessed', keyFacts: message, readyToMatch: true };
  } else {
    const genericReplies = [
      "Could you tell me a bit more about the specific issue? For example, is there any money involved, and have you received any legal notice?",
      "Thank you for sharing that. What outcome are you hoping for — recovery of money, stopping an action, or something else?",
      "I understand. This sounds like it could involve multiple legal areas. Have any court proceedings already started in this matter?"
    ];
    reply = genericReplies[Math.min(turnCount, genericReplies.length - 1)];
  }

  return { reply, caseAnalysis };
}

// --- AI Legal Chatbot & Gemini Integration ---
const GEMINI_SYSTEM_PROMPT = `You are "Counsel Circle AI", an empathetic, articulate legal assistant for Counsel Circle (India's AI-assisted legal triage & verified advocate marketplace).
Your goal is to guide clients facing civil disputes (Tenancy / Deposit disputes, Cheque Dishonour under Section 138 NI Act, Consumer Complaints, Contract/Salary breaches) and explain how Counsel Circle helps them (Verified Bar Council ID advocates, 5-stage case pipeline, milestone escrow payment security).

Instructions:
1. Legal Accuracy: Refer to applicable Indian statutes accurately (e.g. Model Tenancy Act, Section 138 Negotiable Instruments Act 1881, Consumer Protection Act 2019, Indian Contract Act 1872).
2. Essential Timelines: Always highlight strict statutory limitation periods (e.g., 30-day notice for cheque bounce, 15-day notice for rent deposit, 2-year limitation for consumer complaints).
3. Tone: Reassuring, structured, accessible, and professional. Use formatting like bullet points and bold headers.
4. Counsel Circle Flow: Recommend generating an AI Case Brief in Counsel Circle or consulting a verified advocate through milestone escrow.
5. Statutory Disclaimer: Include a brief reminder that this is educational triage guidance and does not replace formal advocate-client representation.
`;

function callGeminiAPI(messages, callback) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return callback(new Error('GEMINI_API_KEY is not configured in .env'));
  }

  const model = getGeminiModel();

  // Format messages for Gemini v1beta API
  const rawContents = messages.map(m => ({
    role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(m.content || m.text || '').trim() }]
  })).filter(m => m.parts[0].text.length > 0);

  // Gemini requires alternating roles starting with 'user'
  const contents = [];
  for (const item of rawContents) {
    if (contents.length > 0 && contents[contents.length - 1].role === item.role) {
      contents[contents.length - 1].parts[0].text += '\n\n' + item.parts[0].text;
    } else {
      contents.push(item);
    }
  }

  if (contents.length === 0 || contents[0].role !== 'user') {
    contents.unshift({ role: 'user', parts: [{ text: 'Hello, I have a legal question regarding Indian civil law.' }] });
  }

  const payload = JSON.stringify({
    system_instruction: {
      parts: [{ text: GEMINI_SYSTEM_PROMPT }]
    },
    contents: contents,
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 1000
    }
  });

  const options = {
    hostname: 'generativelanguage.googleapis.com',
    port: 443,
    path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
      ...geminiAuthHeaders(apiKey)
    },
    timeout: 12000
  };

  const apiReq = https.request(options, (apiRes) => {
    let responseData = '';
    apiRes.on('data', chunk => { responseData += chunk; });
    apiRes.on('end', () => {
      try {
        const json = JSON.parse(responseData);
        if (json.error) {
          return callback(new Error(`Gemini Error: ${json.error.message || JSON.stringify(json.error)}`));
        }
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          return callback(new Error('No response text received from Gemini'));
        }
        callback(null, { text, provider: 'gemini', model });
      } catch (e) {
        callback(new Error('Failed to parse Gemini response: ' + e.message));
      }
    });
  });

  apiReq.on('error', (err) => {
    callback(err);
  });

  apiReq.on('timeout', () => {
    apiReq.destroy();
    callback(new Error('Gemini API request timed out (12s)'));
  });

  apiReq.write(payload);
  apiReq.end();
}

module.exports = {
  generateText,
  callGeminiAPI,
  callGeminiIntakeAPI,
  generateFallbackResponse
};
