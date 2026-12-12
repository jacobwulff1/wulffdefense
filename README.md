# Wulff Defense Solutions — Aegis Command Interface (`wulffdefense`)

Hardened Google Apps Script (`Code.gs`) backend and static web frontend (`public/index.html`) for **Wulff Defense Solutions LLC (CAGE `10TD1`)**.

## Security Hardening Summary

- **Fail-closed `doPost` authentication (`Code.gs`)**: Every POST request must supply a shared secret (`authSecret` in the JSON body or request parameter) matching the `AEGIS_API_SECRET` Script Property using constant-time comparison. Requests fail closed if `AEGIS_API_SECRET` is unset or mismatched.
- **No hardcoded cloud IDs, URLs, or API keys**:
  - Removed the hardcoded GCP project fallback and placeholder folder ID from `Code.gs`; both `GCP_PROJECT_ID` and `SOURCE_FOLDER_ID` are now required via Apps Script Properties and fail cleanly when unconfigured.
  - Removed the hardcoded Apps Script Web App deployment URL, Firebase Web API key, and Firebase project identifiers from `public/index.html` and cleared `.firebaserc`.
  - Added an in-app **Settings** modal in `public/index.html` that stores gateway and optional Firebase configuration strictly in browser `sessionStorage` for the active tab.
- **Updated Vertex AI model and safety defaults (`Code.gs`)**:
  - Replaced the deprecated Gemini 2.0 default model with `gemini-2.5-flash` (overridable via the `ORG_MODEL` Script Property).
  - Removed prompt-override instructions and disabled safety threshold overrides so Vertex AI runs with standard safety defaults.
  - Enforced Wulff Defense Solutions LLC (`10TD1`) standing rules in the system prompt: never fabricate data, never claim DDTC/ITAR/HUBZone/AS9100 certification/C3PAO status, never mix WDS with Padron Metal Finishing, keep email strictly draft-only, and prohibit autonomous spending or contract signing.
- **Guarded GitHub self-sync (`Code.gs`)**: `syncSelfToGitHub` and `pushToGitHub` are disabled by default and only execute when `ALLOW_GITHUB_SELF_SYNC` is explicitly set to `'true'` in Script Properties.
- **Usage & token optimizations (`Code.gs`, `public/index.html`)**:
  - **Opt-in Gemini TTS**: `sendCommand()` only invokes `TTS_MODEL` when `includeAudio === true` (or when microphone `audioBase64` input is provided and `includeAudio !== false`), eliminating unnecessary TTS API calls on typed text commands. Both `public/index.html` and the Apps Script `doGet()` UI include a **Voice Reply (TTS)** toggle that defaults to **OFF** for typed commands and auto-enables for microphone commands.
  - **Bounded Vertex AI output & input tokens**: `callVertexAI()` caps `generationConfig.maxOutputTokens` at `512` by default (configurable via `MAX_OUTPUT_TOKENS`, clamped to `[64, 2048]`) with `temperature: 0.2` while preserving caller-specified `generationConfig` fields. `sendCommand()` bounds `userMessage` to 4,000 characters and keeps at most the last 6 history turns truncated to 500 characters each.
  - **Lowest-cost model option**: Set `ORG_MODEL` to `gemini-2.5-flash-lite` in Script Properties for the lowest per-token Vertex AI cost (defaults to `gemini-2.5-flash`).
- **Repository hygiene**: Removed committed `.DS_Store` and stray `undefined` files, and added `.DS_Store` rules to `.gitignore`.

## Required Configuration

### 1. Google Apps Script (`Code.gs`)

Configure the following keys in **Apps Script Project Settings > Script Properties**:

| Script Property | Required | Default | Purpose |
| --- | --- | --- | --- |
| `AEGIS_API_SECRET` | Yes (for `doPost`) | None | Shared secret required to authenticate POST requests |
| `GCP_PROJECT_ID` | Yes (for Vertex AI / Firestore) | None | Google Cloud project ID |
| `GCP_LOCATION` | No | `us-central1` | Vertex AI region |
| `ORG_MODEL` | No | `gemini-2.5-flash` | Vertex AI Gemini model ID (set `gemini-2.5-flash-lite` for lowest-cost operation) |
| `MAX_OUTPUT_TOKENS` | No | `512` | Vertex AI max output tokens per call (clamped to `[64, 2048]`) |
| `SOURCE_FOLDER_ID` | Yes (when folder workflows run) | None | Google Drive folder ID |
| `GEMINI_API_KEY` | Optional (TTS / image generation) | None | Gemini API key for audio/image endpoints |
| `TTS_MODEL` | No | `gemini-2.5-flash-preview-tts` | Gemini TTS model ID |
| `IMAGE_MODEL` | No | `gemini-2.5-flash-image-preview` | Gemini image generation model ID |
| `PRODUCTION_URL` | No | `https://<GCP_PROJECT_ID>.web.app/` | Hosted frontend URL |
| `ALLOW_GITHUB_SELF_SYNC` | No | Off (`false`) | Must be `'true'` to permit `pushToGitHub` / `syncSelfToGitHub` |
| `GITHUB_TOKEN` | Only if self-sync enabled | None | GitHub token for repository sync |
| `GITHUB_REPO` | Only if self-sync enabled | None | Target repository (`owner/repo`) |

### 2. Static Frontend (`public/index.html`)

1. Open the page and click **Settings** (or **Configure Session**).
2. Enter your deployed Google Apps Script Web App `/exec` URL and matching `AEGIS_API_SECRET`.
3. Optionally provide Firebase Web App fields if you use the Firestore Liquid Shell listener.
4. Click **Save to Session**. Configuration stays in `sessionStorage` and is cleared when the tab closes.

If deploying via Firebase CLI locally, bind a project without committing live identifiers:

```bash
firebase use <your-project-id>
```

## Required Manual Follow-Up Steps (Action Required for Jacob)

Because previously committed endpoints and identifiers still exist in public git history, complete the following manual steps:

1. **Disable and redeploy the previously exposed Apps Script Web App**:
   - In Google Apps Script, archive/disable the previously committed Web App deployment so the old `/exec` URL stops accepting requests.
   - Set `AEGIS_API_SECRET` and `GCP_PROJECT_ID` in Script Properties, then publish a brand-new Web App deployment.
2. **Rotate exposed credentials and audit cloud rules (if still active)**:
   - Rotate or restrict the previously committed Firebase/GCP Web API key (API restrictions + HTTP referrer restrictions) and audit Firestore security rules and IAM permissions on that GCP project.
   - Rotate any `GITHUB_TOKEN` or `GEMINI_API_KEY` stored in Apps Script Properties if there is any chance of prior exposure or unauthorized invocations through the previously unauthenticated `doPost` endpoint.
3. **Review repository visibility and lifecycle**:
   - Consider changing `jacobwulff1/wulffdefense` to **Private** or **Archiving** it if this repository has been superseded by `Wulffdefense124`.
   - If the repository must remain public, purge historical commits containing prior secrets/endpoints before continuing to use it.
