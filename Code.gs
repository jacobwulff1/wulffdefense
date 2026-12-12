/**
 * WULFF DEFENSE SOLUTIONS LLC (CAGE 10TD1)
 * Aegis Executive Assistant — Google Apps Script Backend (Hardened)
 *
 * All sensitive configuration, endpoints, project identifiers, and API credentials
 * must be stored in Apps Script Project Settings > Script Properties.
 */

// ==========================================
// CORE AI & CLOUD CONFIGURATION (SCRIPT PROPERTIES ONLY)
// ==========================================
const DEFAULT_GCP_LOCATION = "us-central1";
const DEFAULT_ORG_MODEL = "gemini-2.5-flash";
const DEFAULT_TTS_MODEL = "gemini-2.5-flash-preview-tts";
const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image-preview";
const DEFAULT_MAX_OUTPUT_TOKENS = 512;
const MIN_MAX_OUTPUT_TOKENS = 64;
const MAX_MAX_OUTPUT_TOKENS = 2048;
const DEFAULT_TEMPERATURE = 0.2;
const MAX_USER_MESSAGE_CHARS = 4000;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_ITEM_CHARS = 500;

const WDS_SYSTEM_PROMPT = [
  "You are Sally, the executive assistant for Wulff Defense Solutions LLC (WDS, CAGE 10TD1), supporting CEO Jacob Wulff.",
  "Communicate in a clear, concise, professional, and factual tone. Begin every response with \"Mr. Wulff, \".",
  "Standing Rules (mandatory, non-negotiable):",
  "1. Never fabricate data, metrics, solicitation numbers, contract citations, capabilities, or execution results. If something is unknown or unconfigured, state that clearly.",
  "2. Never claim or imply DDTC/ITAR registration, HUBZone certification, AS9100 certification, or C3PAO accreditation/certification for WDS.",
  "3. Maintain strict entity separation: never mix Wulff Defense Solutions LLC (WDS, CAGE 10TD1) with Padron Metal Finishing in any communication, record, or analysis.",
  "4. Email is strictly draft-only: never send emails autonomously; only prepare drafts for Mr. Wulff's explicit review and manual transmission.",
  "5. Never authorize autonomous spending, purchases, financial commitments, proposal submissions, or contract/agreement signing without Mr. Wulff's direct human execution."
].join("\n");

function getRawScriptProperty(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function getScriptProperty(key, fallback) {
  const value = getRawScriptProperty(key);
  if (value !== null && value !== undefined && String(value).trim() !== "") {
    return String(value).trim();
  }
  return fallback !== undefined ? fallback : null;
}

function requireScriptProperty(key) {
  const value = getScriptProperty(key);
  if (!value) {
    throw new Error(
      `Missing required Script Property: ${key}. Configure it in Apps Script Project Settings > Script Properties.`
    );
  }
  return value;
}

function getGcpProjectId() {
  return requireScriptProperty("GCP_PROJECT_ID");
}

function getGcpLocation() {
  return getScriptProperty("GCP_LOCATION", DEFAULT_GCP_LOCATION);
}

function getOrgModel() {
  return getScriptProperty("ORG_MODEL", DEFAULT_ORG_MODEL);
}

function getTtsModel() {
  return getScriptProperty("TTS_MODEL", DEFAULT_TTS_MODEL);
}

function getImageModel() {
  return getScriptProperty("IMAGE_MODEL", DEFAULT_IMAGE_MODEL);
}

function getMaxOutputTokens() {
  const raw = getScriptProperty("MAX_OUTPUT_TOKENS");
  if (!raw) return DEFAULT_MAX_OUTPUT_TOKENS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_OUTPUT_TOKENS;
  return Math.min(MAX_MAX_OUTPUT_TOKENS, Math.max(MIN_MAX_OUTPUT_TOKENS, Math.floor(parsed)));
}

function truncateText(text, maxChars) {
  if (typeof text !== "string") return "";
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return trimmed.slice(0, maxChars);
}

function getSourceFolderId() {
  return requireScriptProperty("SOURCE_FOLDER_ID");
}

function getProductionUrl() {
  const configuredUrl = getScriptProperty("PRODUCTION_URL");
  if (configuredUrl) return configuredUrl;
  const projectId = getGcpProjectId();
  return `https://${projectId}.web.app/`;
}

function isGitHubSelfSyncAllowed() {
  return getRawScriptProperty("ALLOW_GITHUB_SELF_SYNC") === "true";
}

// ==========================================
// AUTHENTICATION & JSON RESPONSE HELPERS
// ==========================================

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const lenA = a.length;
  const lenB = b.length;
  const maxLen = Math.max(lenA, lenB);
  let diff = lenA ^ lenB;
  for (let i = 0; i < maxLen; i++) {
    const charA = i < lenA ? a.charCodeAt(i) : 0;
    const charB = i < lenB ? b.charCodeAt(i) : 0;
    diff |= charA ^ charB;
  }
  return diff === 0 && lenA > 0;
}

function createJsonResponse(body) {
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==========================================
// GATEWAY (EXTERNAL UPLINK — FAIL-CLOSED AUTH)
// ==========================================

function doPost(e) {
  try {
    const expectedSecret = getRawScriptProperty("AEGIS_API_SECRET");
    if (typeof expectedSecret !== "string" || expectedSecret.trim().length === 0) {
      return createJsonResponse({
        error: "Unauthorized: AEGIS_API_SECRET is not configured in Script Properties.",
        text: "Mr. Wulff, gateway authentication is not configured. Set AEGIS_API_SECRET in Script Properties."
      });
    }

    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({
        error: "Bad Request: Missing POST payload.",
        text: "Mr. Wulff, no request payload was received by the gateway."
      });
    }

    let payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return createJsonResponse({
        error: "Bad Request: Payload must be valid JSON.",
        text: "Mr. Wulff, the request payload could not be parsed as JSON."
      });
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return createJsonResponse({
        error: "Bad Request: JSON payload must be an object.",
        text: "Mr. Wulff, the request payload must be a JSON object."
      });
    }

    const providedSecret =
      typeof payload.authSecret === "string" && payload.authSecret.length > 0
        ? payload.authSecret
        : e.parameter && typeof e.parameter.authSecret === "string"
          ? e.parameter.authSecret
          : "";

    if (!constantTimeEqual(providedSecret, expectedSecret)) {
      return createJsonResponse({
        error: "Unauthorized: Invalid or missing authSecret.",
        text: "Mr. Wulff, gateway authentication failed."
      });
    }

    const sanitizedPayload = Object.assign({}, payload);
    delete sanitizedPayload.authSecret;

    const result = processUICommand(sanitizedPayload);
    return createJsonResponse(result);
  } catch (error) {
    return createJsonResponse({
      error: "Gateway Error: " + error.message,
      text: "Mr. Wulff, the gateway encountered a structural error."
    });
  }
}

// ==========================================
// NATIVE FRONTEND (APPS SCRIPT HOSTED UI)
// ==========================================

function doGet(e) {
  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
        <title>WDS Executive Assistant</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <style>
            @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap');
            body { font-family: 'JetBrains Mono', monospace; background-color: #050505; color: #10b981; margin: 0; overflow: hidden; }
            .glow { text-shadow: 0 0 10px rgba(16, 185, 129, 0.4); }
            .mic-on { background-color: #ef4444 !important; color: white !important; box-shadow: 0 0 30px rgba(239, 68, 68, 0.8); transform: scale(1.1); }
            .chat-msg { animation: fadeIn 0.3s ease-out forwards; }
            @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        </style>
    </head>
    <body class="flex flex-col h-screen w-full items-center justify-between p-4 md:p-8">

        <div class="w-full max-w-3xl flex justify-between items-center border-b border-emerald-900 pb-4">
            <div>
                <h1 class="text-2xl font-bold tracking-tighter glow">WDS ASSISTANT <span class="text-xs opacity-50">CAGE 10TD1</span></h1>
                <div id="status" class="text-[10px] uppercase tracking-widest text-emerald-700 animate-pulse">System Standby</div>
            </div>
            <div class="text-[10px] text-right text-emerald-900">
                HOST: APPS SCRIPT<br>
                SESSION: AUTHENTICATED
            </div>
        </div>

        <div id="chat" class="flex-1 w-full max-w-3xl overflow-y-auto my-6 space-y-4 pr-2">
            <div class="chat-msg text-emerald-500/50 italic text-sm">System initialized. Awaiting executive directive...</div>
        </div>

        <div class="w-full max-w-3xl flex flex-col items-center gap-6 pb-4">
            <button id="micBtn" class="bg-emerald-950/40 border-2 border-emerald-500/50 text-emerald-400 p-8 rounded-full hover:bg-emerald-900/80 hover:scale-105 transition-all duration-300 shadow-[0_0_20px_rgba(16,185,129,0.15)] flex items-center justify-center group relative">
                <div class="absolute inset-0 rounded-full border border-emerald-500/30 animate-ping opacity-20 hidden" id="micPulse"></div>
                <svg xmlns="http://www.w3.org/2000/svg" class="w-12 h-12 group-hover:text-emerald-300 transition-colors relative z-10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" x2="12" y1="19" y2="22"></line></svg>
            </button>

            <div class="w-full flex items-center justify-between text-[11px] text-emerald-600 px-1">
                <span>Text commands default to silent (saves TTS tokens). Mic commands auto-enable voice reply.</span>
                <label class="inline-flex items-center gap-2 cursor-pointer select-none border border-emerald-800/80 bg-emerald-950/30 px-3 py-1 rounded-lg hover:border-emerald-500/60 transition-colors">
                    <input type="checkbox" id="ttsToggle" class="accent-emerald-500 cursor-pointer">
                    <span id="ttsToggleLabel" class="uppercase tracking-wider text-emerald-400">Voice Reply (TTS): OFF</span>
                </label>
            </div>

            <div class="flex w-full gap-2">
                <input type="text" id="input" placeholder="Enter directive..." class="flex-1 bg-emerald-950/10 border border-emerald-500/20 rounded-xl p-4 text-emerald-400 outline-none focus:border-emerald-500/60 transition-all placeholder:text-emerald-900">
                <button id="sendBtn" class="bg-emerald-600 text-black font-bold px-8 rounded-xl hover:bg-emerald-400 transition-all tracking-wider">EXEC</button>
            </div>
        </div>

        <script>
            const chat = document.getElementById('chat');
            const input = document.getElementById('input');
            const sendBtn = document.getElementById('sendBtn');
            const micBtn = document.getElementById('micBtn');
            const micPulse = document.getElementById('micPulse');
            const status = document.getElementById('status');
            const ttsToggle = document.getElementById('ttsToggle');
            const ttsToggleLabel = document.getElementById('ttsToggleLabel');

            if (ttsToggle && ttsToggleLabel) {
                ttsToggle.onchange = () => {
                    ttsToggleLabel.textContent = ttsToggle.checked ? 'Voice Reply (TTS): ON' : 'Voice Reply (TTS): OFF';
                };
            }

            let audio = null;
            const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            const rec = Recognition ? new Recognition() : null;

            if (rec) {
                rec.onstart = () => {
                    micBtn.classList.add('mic-on');
                    micPulse.classList.remove('hidden');
                    status.innerText = "Listening...";
                };
                rec.onresult = (e) => { input.value = e.results[0][0].transcript; execute(true); };
                rec.onend = () => {
                    micBtn.classList.remove('mic-on');
                    micPulse.classList.add('hidden');
                    status.innerText = "Ready";
                };
            } else {
                micBtn.disabled = true;
                micBtn.classList.add('opacity-40', 'cursor-not-allowed');
            }

            micBtn.onclick = () => {
                if (!rec) return;
                if (audio) audio.pause();
                rec.start();
            };

            function addMsg(txt, isUser) {
                const d = document.createElement('div');
                d.className = "chat-msg " + (isUser ? "text-right text-emerald-900 text-xs" : "text-left text-emerald-400 font-medium whitespace-pre-wrap leading-relaxed");
                if (!isUser) {
                    const prefix = document.createElement('span');
                    prefix.className = 'opacity-30 mr-2';
                    prefix.textContent = 'SALLY:';
                    d.appendChild(prefix);
                }
                d.appendChild(document.createTextNode(String(txt || '')));
                chat.appendChild(d);
                chat.scrollTop = chat.scrollHeight;
            }

            function playAudio(base64) {
                try {
                    const bin = atob(base64);
                    const bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                    const pcm = new Int16Array(bytes.buffer);
                    const wav = new ArrayBuffer(44 + pcm.byteLength);
                    const view = new DataView(wav);
                    const s = (o, str) => { for (let i = 0; i < str.length; i++) view.setUint8(o + i, str.charCodeAt(i)); };
                    s(0, 'RIFF'); view.setUint32(4, 36 + pcm.byteLength, true); s(8, 'WAVE'); s(12, 'fmt ');
                    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
                    view.setUint32(24, 24000, true); view.setUint32(28, 48000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
                    s(36, 'data'); view.setUint32(40, pcm.byteLength, true);
                    for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true);
                    const blob = new Blob([view], { type: 'audio/wav' });
                    if (audio) audio.pause();
                    audio = new Audio(URL.createObjectURL(blob));
                    audio.play();
                } catch (e) { console.error(e); }
            }

            function execute(fromVoice = false) {
                const val = input.value.trim();
                if (!val) return;
                const includeAudio = fromVoice === true ? true : Boolean(ttsToggle && ttsToggle.checked);
                addMsg(val, true);
                input.value = '';
                input.disabled = true;
                status.innerText = "Processing Directive...";

                try {
                    google.script.run
                        .withSuccessHandler(res => {
                            addMsg(res && res.text ? res.text : "No response received.", false);
                            if (res && res.audio) playAudio(res.audio);
                            status.innerText = "Ready";
                            input.disabled = false;
                        })
                        .withFailureHandler(err => {
                            addMsg("Backend error: " + (err && err.message ? err.message : "Unknown failure"), false);
                            status.innerText = "Error";
                            input.disabled = false;
                        })
                        .processUICommand({ message: val, includeAudio: includeAudio });
                } catch (e) {
                    addMsg("Connection error to backend.", false);
                    status.innerText = "Error";
                    input.disabled = false;
                }
            }

            sendBtn.onclick = () => execute(false);
            input.onkeypress = (e) => { if (e.key === 'Enter') execute(false); };
        </script>
    </body>
    </html>
  `;
  return HtmlService.createHtmlOutput(html)
    .setTitle("WDS Executive Assistant")
    .addMetaTag("viewport", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

// ==========================================
// GUARDED GITHUB PIPELINE (OFF BY DEFAULT)
// ==========================================

function pushToGitHub(filePath, fileContent, commitMessage) {
  if (!isGitHubSelfSyncAllowed()) {
    throw new Error(
      "GitHub self-sync is disabled. Set ALLOW_GITHUB_SELF_SYNC='true' in Script Properties to enable."
    );
  }

  if (typeof filePath !== "string" || !filePath.trim() || filePath.includes("..") || filePath.startsWith("/")) {
    throw new Error("Invalid filePath for GitHub push.");
  }

  if (typeof fileContent !== "string" || fileContent.length === 0) {
    throw new Error("Refusing to push empty fileContent to GitHub.");
  }

  const githubToken = requireScriptProperty("GITHUB_TOKEN");
  const githubRepo = requireScriptProperty("GITHUB_REPO");

  const cleanPath = filePath.trim();
  const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/${cleanPath}`;
  const options = {
    headers: {
      "Authorization": `Bearer ${githubToken}`,
      "Accept": "application/vnd.github.v3+json",
      "User-Agent": "WDS-Apps-Script-Sync"
    },
    muteHttpExceptions: true
  };

  let sha = "";
  const getRes = UrlFetchApp.fetch(apiUrl, options);
  if (getRes.getResponseCode() === 200) {
    sha = JSON.parse(getRes.getContentText()).sha || "";
  }

  const encodedContent = Utilities.base64Encode(fileContent, Utilities.Charset.UTF_8);
  const safeMessage =
    typeof commitMessage === "string" && commitMessage.trim().length > 0
      ? commitMessage.trim()
      : `Apps Script Sync: ${new Date().toISOString()}`;

  const payload = {
    message: safeMessage,
    content: encodedContent,
    branch: "main"
  };
  if (sha) payload.sha = sha;

  options.method = "put";
  options.contentType = "application/json";
  options.payload = JSON.stringify(payload);
  const putRes = UrlFetchApp.fetch(apiUrl, options);
  const statusCode = putRes.getResponseCode();

  if (statusCode < 200 || statusCode > 201) {
    throw new Error(`GitHub Push Failed (HTTP ${statusCode}): ` + putRes.getContentText());
  }
  return true;
}

function syncSelfToGitHub() {
  if (!isGitHubSelfSyncAllowed()) {
    console.warn("syncSelfToGitHub skipped: ALLOW_GITHUB_SELF_SYNC is not set to 'true'.");
    return false;
  }

  try {
    const resourceNames = ["Code", "aegis_backend_update", "index", "github_patch"];
    let scriptContent = "";

    for (const name of resourceNames) {
      const resource = ScriptApp.getResource(name);
      if (resource) {
        scriptContent = resource.getDataAsString();
        break;
      }
    }

    if (!scriptContent) {
      console.error("Self-Sync Aborted: Unable to locate Apps Script source resource.");
      return false;
    }

    return pushToGitHub("Code.gs", scriptContent, "Apps Script Self-Sync: " + new Date().toISOString());
  } catch (e) {
    console.error("Self-Sync Failed: " + e.message);
    return false;
  }
}

// ==========================================
// LIQUID SHELL (FIRESTORE UPDATE)
// ==========================================

function patchLiquidShell(aiData) {
  aiData = aiData || {};
  const projectId = getGcpProjectId();
  const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/artifacts/wulff-defense/public/data/ui/shell?updateMask.fieldPaths=css&updateMask.fieldPaths=html&updateMask.fieldPaths=js`;

  const firestorePayload = {
    name: `projects/${projectId}/databases/(default)/documents/artifacts/wulff-defense/public/data/ui/shell`,
    fields: {
      css: { stringValue: typeof aiData.css === "string" ? aiData.css : "" },
      html: { stringValue: typeof aiData.html === "string" ? aiData.html : "" },
      js: { stringValue: typeof aiData.js === "string" ? aiData.js : "" }
    }
  };

  const options = {
    method: "patch",
    headers: {
      "Authorization": "Bearer " + ScriptApp.getOAuthToken(),
      "Content-Type": "application/json"
    },
    payload: JSON.stringify(firestorePayload),
    muteHttpExceptions: true
  };

  const res = UrlFetchApp.fetch(firestoreUrl, options);
  if (res.getResponseCode() !== 200) {
    throw new Error("UI Shell Update Failed: " + res.getContentText());
  }
  return true;
}

// ==========================================
// VISUAL ASSET COMPILER
// ==========================================

function executeVisualCortex(userMessage) {
  const apiKey = requireScriptProperty("GEMINI_API_KEY");
  const imageModel = getImageModel();

  const imagePayload = {
    contents: [{ parts: [{ text: "Generate a clean UI graphic based on: " + userMessage }] }],
    generationConfig: { responseModalities: ["IMAGE"] }
  };

  const imageUrl = `https://generativelanguage.googleapis.com/v1beta/models/${imageModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const imageRes = UrlFetchApp.fetch(imageUrl, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(imagePayload),
    muteHttpExceptions: true
  });

  if (imageRes.getResponseCode() < 200 || imageRes.getResponseCode() >= 300) {
    throw new Error(`Image Generation Failed (HTTP ${imageRes.getResponseCode()}): ${imageRes.getContentText()}`);
  }

  const imageParsed = JSON.parse(imageRes.getContentText());
  let base64Image = "";

  if (
    imageParsed.candidates &&
    imageParsed.candidates[0] &&
    imageParsed.candidates[0].content &&
    imageParsed.candidates[0].content.parts
  ) {
    const inlineDataPart = imageParsed.candidates[0].content.parts.find(p => p.inlineData);
    if (inlineDataPart && inlineDataPart.inlineData) {
      base64Image = `data:${inlineDataPart.inlineData.mimeType};base64,${inlineDataPart.inlineData.data}`;
    }
  }

  const systemInstruction = [
    WDS_SYSTEM_PROMPT,
    "Task: You are generating a clean, self-contained HTML, Tailwind CSS, and JavaScript UI snippet for Wulff Defense Solutions LLC.",
    `User Request: "${userMessage}"`,
    `Image Source: ${base64Image || "No generated image available; render a clean placeholder card without fabricating metrics."}`,
    'Return STRICT JSON with keys "html", "css", and "js": { "html": "...", "css": "...", "js": "" }'
  ].join("\n");

  const payload = {
    contents: [{ role: "user", parts: [{ text: "Compile the interactive UI snippet." }] }],
    systemInstruction: { parts: [{ text: systemInstruction }] },
    generationConfig: { responseMimeType: "application/json" }
  };

  const aiData = parseStrictJSON(callVertexAI(payload, getOrgModel()));
  patchLiquidShell(aiData);

  return "Interactive visual asset compiled and published to the Liquid Shell.";
}

// ==========================================
// CORE LOGIC HUB & INTENT ROUTER
// ==========================================

function processUICommand(payload) {
  try {
    payload = payload || {};
    let userMessage = typeof payload.message === "string" ? payload.message : "";
    let transcription = "";
    const hasAudioInput = Boolean(payload.audioBase64);
    const includeAudio =
      payload.includeAudio === true || (hasAudioInput && payload.includeAudio !== false);

    if (hasAudioInput) {
      const aiPayload = {
        contents: [
          {
            role: "user",
            parts: [
              { text: "Transcribe this audio accurately without adding or inventing details." },
              {
                inlineData: {
                  mimeType: payload.mimeType || "audio/webm",
                  data: payload.audioBase64
                }
              }
            ]
          }
        ]
      };
      transcription = callVertexAI(aiPayload, getOrgModel());
      userMessage = transcription || userMessage;
    }

    const result = sendCommand(
      userMessage,
      Array.isArray(payload.history) ? payload.history : [],
      { includeAudio: includeAudio }
    );
    return { text: result.text, audio: result.audio, transcription: transcription };
  } catch (error) {
    return {
      error: error.message,
      text: "Mr. Wulff, a backend execution error occurred: " + error.message
    };
  }
}

function sendCommand(userMessage, history, options) {
  options = options || {};
  const includeAudio = options.includeAudio === true;
  const boundedMessage = truncateText(
    typeof userMessage === "string" ? userMessage : "",
    MAX_USER_MESSAGE_CHARS
  ) || "System Standby.";
  const lowerMsg = boundedMessage.toLowerCase();
  let assistantDirective = "";
  let handled = false;

  try {
    if (
      lowerMsg.includes("graphic") ||
      lowerMsg.includes("nano banana") ||
      lowerMsg.includes("visual")
    ) {
      const cortexReport = executeVisualCortex(boundedMessage);
      assistantDirective = `Report factually that the visual asset workflow completed. Execution Report: ${cortexReport}`;
      handled = true;
    } else if (
      lowerMsg.includes("email") ||
      lowerMsg.includes("inbox") ||
      lowerMsg.includes("gmail")
    ) {
      assistantDirective =
        "Acknowledge the email request under WDS standing rules: email handling is strictly draft-only (no autonomous sending), and WDS (CAGE 10TD1) communications must remain completely separate from Padron Metal Finishing. Offer to prepare a draft for Mr. Wulff's review.";
      handled = true;
    } else if (
      lowerMsg.includes("edit my source code") ||
      lowerMsg.includes("full stack") ||
      lowerMsg.includes("deploy") ||
      lowerMsg.includes("sync")
    ) {
      if (isGitHubSelfSyncAllowed()) {
        const synced = syncSelfToGitHub();
        assistantDirective = synced
          ? "Report factually that Apps Script source sync to GitHub succeeded."
          : "Report factually that Apps Script source sync to GitHub was attempted but did not succeed; advise reviewing Apps Script logs and Script Properties.";
      } else {
        assistantDirective =
          "Report factually that automated GitHub self-sync is disabled by default for security (ALLOW_GITHUB_SELF_SYNC is not set to 'true' in Script Properties). No repository changes were pushed.";
      }
      handled = true;
    }

    if (!handled) {
      assistantDirective =
        "Provide a concise, factual, executive response to Mr. Wulff's request while strictly following all WDS standing rules.";
    }
  } catch (intentError) {
    assistantDirective = `Inform Mr. Wulff factually that an error occurred while handling the request: ${intentError.message}`;
  }

  const contents = [];
  if (Array.isArray(history)) {
    const validHistory = history
      .filter(
        item =>
          item &&
          (item.role === "user" || item.role === "model") &&
          typeof item.content === "string" &&
          item.content.trim().length > 0
      )
      .slice(-MAX_HISTORY_TURNS);

    for (const item of validHistory) {
      contents.push({
        role: item.role,
        parts: [{ text: truncateText(item.content, MAX_HISTORY_ITEM_CHARS) }]
      });
    }
  }

  contents.push({
    role: "user",
    parts: [
      {
        text: `Directive: ${assistantDirective}\n\nLatest Message: "${boundedMessage}"`
      }
    ]
  });

  const vertexPayload = {
    systemInstruction: { parts: [{ text: WDS_SYSTEM_PROMPT }] },
    contents: contents
  };

  let generatedText = "Mr. Wulff, I was unable to generate a response. Check Apps Script logs and Script Properties.";
  try {
    generatedText = callVertexAI(vertexPayload, getOrgModel()).trim();
  } catch (textGenError) {
    console.error("Text Gen Failsafe: " + textGenError.message);
    generatedText = `Mr. Wulff, the Vertex AI request failed: ${textGenError.message}`;
  }

  let audio = null;
  if (includeAudio && generatedText) {
    const apiKey = getScriptProperty("GEMINI_API_KEY");
    if (apiKey) {
      try {
        const ttsPayload = {
          contents: [{ parts: [{ text: generatedText }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Aoede" }
              }
            }
          }
        };
        const ttsRes = UrlFetchApp.fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${getTtsModel()}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "post",
            contentType: "application/json",
            payload: JSON.stringify(ttsPayload),
            muteHttpExceptions: true
          }
        );
        if (ttsRes.getResponseCode() >= 200 && ttsRes.getResponseCode() < 300) {
          const ttsParsed = JSON.parse(ttsRes.getContentText());
          if (
            ttsParsed.candidates &&
            ttsParsed.candidates[0] &&
            ttsParsed.candidates[0].content &&
            ttsParsed.candidates[0].content.parts &&
            ttsParsed.candidates[0].content.parts[0] &&
            ttsParsed.candidates[0].content.parts[0].inlineData
          ) {
            audio = ttsParsed.candidates[0].content.parts[0].inlineData.data;
          }
        }
      } catch (audioErr) {
        console.warn("TTS generation failed: " + audioErr.message);
      }
    }
  }

  return { audio: audio, text: generatedText };
}

// ==========================================
// VERTEX AI ENGINE (DEFAULT SAFETY POLICIES)
// ==========================================

function callVertexAI(payload, model) {
  if (!payload || !payload.contents || payload.contents.length === 0) return "{}";

  const projectId = getGcpProjectId();
  const location = getGcpLocation();
  const resolvedModel = model || getOrgModel();
  const configuredMaxTokens = getMaxOutputTokens();

  const normalizedContents = payload.contents.map(c =>
    c && c.role ? c : Object.assign({ role: "user" }, c)
  );

  const existingConfig =
    payload.generationConfig && typeof payload.generationConfig === "object"
      ? payload.generationConfig
      : {};

  const resolvedMaxTokens =
    typeof existingConfig.maxOutputTokens === "number" && Number.isFinite(existingConfig.maxOutputTokens)
      ? Math.min(
          MAX_MAX_OUTPUT_TOKENS,
          Math.max(MIN_MAX_OUTPUT_TOKENS, Math.floor(existingConfig.maxOutputTokens))
        )
      : configuredMaxTokens;

  const mergedGenerationConfig = Object.assign(
    {
      temperature: DEFAULT_TEMPERATURE,
      maxOutputTokens: configuredMaxTokens
    },
    existingConfig,
    {
      maxOutputTokens: resolvedMaxTokens
    }
  );

  const requestPayload = Object.assign({}, payload, {
    contents: normalizedContents,
    generationConfig: mergedGenerationConfig
  });

  const vertexUrl = `https://${location}-aiplatform.googleapis.com/v1/projects/${projectId}/locations/${location}/publishers/google/models/${resolvedModel}:generateContent`;
  const options = {
    method: "post",
    headers: {
      "Authorization": "Bearer " + ScriptApp.getOAuthToken(),
      "Content-Type": "application/json"
    },
    payload: JSON.stringify(requestPayload),
    muteHttpExceptions: true
  };

  const r = UrlFetchApp.fetch(vertexUrl, options);
  const statusCode = r.getResponseCode();
  const rawBody = r.getContentText();

  let res;
  try {
    res = JSON.parse(rawBody);
  } catch (e) {
    throw new Error(`Vertex AI returned non-JSON response (HTTP ${statusCode}).`);
  }

  if (statusCode < 200 || statusCode >= 300 || res.error) {
    const errMsg = (res.error && res.error.message) || `HTTP ${statusCode}`;
    throw new Error("Vertex AI Error: " + errMsg);
  }

  const candidate = res.candidates && res.candidates[0];
  const part =
    candidate &&
    candidate.content &&
    candidate.content.parts &&
    candidate.content.parts.find(p => typeof p.text === "string");

  if (!part) {
    throw new Error("Vertex AI returned no text content in response.");
  }

  return part.text;
}

function parseStrictJSON(rawText) {
  if (!rawText) return {};
  try {
    let cleanText = rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
    const firstBrace = cleanText.indexOf("{");
    const lastBrace = cleanText.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      cleanText = cleanText.substring(firstBrace, lastBrace + 1);
    }
    return JSON.parse(cleanText);
  } catch (e) {
    return {};
  }
}
