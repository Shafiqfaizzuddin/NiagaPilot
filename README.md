# NiagaPilot AI

Licensed under the [MIT License](LICENSE).

NiagaPilot AI is a mobile-friendly financial workspace for Malaysian microbusiness owners. Firebase Email/Password authentication and user-scoped Firestore records support business setup, Sales, Expenses, and a dashboard. The **hosted deployment contains only the React web app**. AI and server-side financial analysis run in a local companion service on the same computer as the browser and Ollama.

## Hackathon feature record

Git history before **11 November 2026** establishes the baseline. Commit `8071315` (28 October 2026) contains Firebase authentication, business setup, manual expenses, and the expense dashboard. Commit `4beb3bf` (29 October 2026) adds Sales, deterministic financial observations, saved AI briefings, and the original Nemotron/Nebius integration.

Work begun **16 November 2026** added receipt capture and review, duplicate warnings, receipt expense provenance, and a verified spending impact panel. A Firebase AI Logic hybrid inference implementation was developed in the working tree. The current working tree replaces its AI calls and Nemotron with a local Ollama vision-language model. Historical Nemotron briefings remain readable. These working-tree changes are not public until committed and pushed. A real local Ollama text request and a synthetic receipt image passed the model and schema check on 29 November 2026. An authenticated hosted-browser flow has not been live-verified.

## Architecture

- The Vercel build serves static Vite output from `dist/`. There are **no deployed AI Functions**. Browser Firebase configuration consists of the six public `VITE_FIREBASE_*` values.
- The hosted HTTPS page asks for permission to connect to `http://127.0.0.1:8787`, where `npm run ai:local` runs a Node companion server. This address is the **same computer as the browser**, not a remote server and not a phone's connection to a PC.
- The companion binds only to `127.0.0.1`, allows exact origins listed in `LOCAL_AI_ALLOWED_ORIGINS`, checks the loopback Host header, verifies Firebase ID tokens and business ownership, and rate limits AI calls. It reads/writes Firestore with Firebase Admin credentials stored only in ignored local `.env.local`.
- Ollama listens on `http://127.0.0.1:11434/`. The companion calls it for briefings, receipt extraction, and short spending explanations. Non-loopback Ollama URLs are rejected. Receipts default to [`qwen3.5:4b-q4_K_M`](https://ollama.com/library/qwen3.5:4b-q4_K_M); `OLLAMA_MODEL` remains the separate model for briefings and explanations. No Ollama API key is needed or used.

Business documents live under `users/{uid}/businesses/{businessId}`. Sales and expenses are user-scoped, with immutable business IDs and integer cents. Receipt images and raw model output are transient; they are never saved in Firestore or Firebase Storage. A confirmed receipt expense has `source: 'receipt'` and may have up to 20 `lineItems` (`name`, `quantityThousandths`, `unitPriceCents`) plus `taxAmountCents` (`null` if no tax amount was shown). `amountCents` remains the final amount paid, including any tax. Existing records do not need the new fields, and manual records retain `source: 'manual'`. Firestore rules validate expense writes and deny client writes to saved briefings.

The local financial engine calculates totals, comparisons, category shares, and deterministic observations from the active business's verified records. Briefing prompts contain aggregate metrics and observation IDs, never names, merchants, descriptions, notes, or images. Generated JSON is validated against server observations before saving under the owner's business. The cache key includes provider, model, language, period, and data fingerprint. Historical Nemotron briefings cannot be reused as Ollama results.

## Run on the same computer

1. Install Node.js 20.19+ on the Node 20 line, or Node 22/24 LTS, and run `npm ci`.
2. Copy `.env.example` to ignored `.env.local`. Fill in the six Firebase web settings and the **local-only** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` for the same Firebase project. The private key is one quoted value with literal `\n` line breaks. Never put it in `VITE_` variables or Vercel settings.
3. Install [Ollama](https://ollama.com/download), start it, and run `ollama pull qwen3.5:4b-q4_K_M` for receipt scans. Run `ollama pull qwen2.5vl:3b` if you use the default briefing model. Use `OLLAMA_BASE_URL=http://127.0.0.1:11434/`, `OLLAMA_RECEIPT_MODEL=qwen3.5:4b-q4_K_M`, and `OLLAMA_MODEL=qwen2.5vl:3b` locally. Keep Ollama bound to loopback. Restart `npm run ai:local` or `npm run dev:full` after a model setting change.
4. In Firebase Console, enable Authentication → Email/Password, create the default Cloud Firestore database, authorize the web app's domain for Authentication, and review/publish [firestore.rules](firestore.rules) to the intended Firebase project. Publishing rules is a separate action; this repository does not do it automatically.
5. Add the **exact** URL origin of the hosted site to local `LOCAL_AI_ALLOWED_ORIGINS`, alongside local development origins. Example: `http://localhost:5173,http://127.0.0.1:5173,https://your-site.vercel.app`. Do not use `*`, a path, or a trailing slash. Restart the companion after editing `.env.local`.
6. Run `npm run check:config`. Start `npm run ai:local` and leave it running. For local frontend development, run `npm run dev` in another terminal; `npm run dev:full` starts both commands together. `npm run check:config -- --provider` makes one real local Ollama text request.
7. Open the hosted HTTPS site **in a browser on that same computer**. On AI Insights, click **Connect local AI** and allow the browser's Loopback network access prompt. If permission was denied, re-enable Loopback network access for the site in browser settings and retry. The dashboard does not contact the companion before that action. Starting a receipt scan is also a user action that may request loopback permission.

Chrome's [Local Network Access guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) explains the permission prompt for public HTTPS pages calling loopback. Browser support varies; this hosted-browser path still needs a real browser check. If connection fails, confirm Ollama and `npm run ai:local` are running, the hosted origin exactly matches the allowlist, and the browser granted loopback access. The website cannot use local AI when the computer is off or the companion is stopped.

## Receipt and insight behavior

**Scan receipt** accepts one JPEG or PNG up to 3 MiB. Opening the scan dialog requests an authenticated local model preload and shows loading or retry before enabling Scan. The authenticated browser request then goes to the local companion, which checks image size and signature before passing it to the local VLM. The review form shows the temporary preview and editable description, merchant, date, category, final RM amount, payment method, notes, purchased item names, quantities, unit prices, and printed tax. Missing or uncertain fields are marked. Owners can add, edit, or remove item rows. Tax is detail within the final paid total and is never added again. Nothing is saved until confirmation. A matching merchant, date, and amount triggers a duplicate warning with an explicit **Save anyway** option.

If a scan reports that the local AI companion is out of date, restart `npm run ai:local` or `npm run dev:full` and refresh the page. `dev:full` watches local AI code changes. New browsers request receipt schema version 2; the companion keeps the earlier response shape for older web builds.

After save, the spending panel shows verified month and category totals from active-business records. The separate explanation endpoint re-reads owner-scoped expenses and passes aggregate figures only to Ollama. Generated text never replaces authoritative totals. The model may still misread a receipt despite valid JSON, so review every field before saving. AI calls are rate limited. Receipt requests use a 39-second browser deadline and 38-second Ollama deadline. The model is kept loaded for 30 minutes after a scan; initial model loading can take longer. Cancellation stops the browser waiting even if an accepted local request continues processing. A deadline is a limit, not a guarantee that every receipt will be extracted successfully.

To compare models locally, run `node scripts/benchmarkReceiptModel.mjs MODEL IMAGE_PATH` with a receipt you are allowed to process. It prints timing, schema validity, and extracted summary fields to your terminal; it does not save the image or model response. On this computer, `qwen3.5:4b-q4_K_M` processed the Giant sample in 33.5 seconds cold and 4.9 seconds warm, both with schema-valid output. These are direct Ollama times for one image, not full browser scan times or a representative latency distribution.

## Hosting only the web app

`vercel.json` builds the Vite app to `dist/`. The AI handlers are in `local-api/`, outside Vercel's `api/` Function directory. Set only the six Firebase **web** variables in Vercel's frontend environment. Keep Firebase Admin credentials, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, and `LOCAL_AI_ALLOWED_ORIGINS` on the computer that runs the companion. If the Vercel project still has old Firebase Admin, Nebius, or Ollama secrets from an earlier setup, remove them in Vercel Project Settings before treating the deployment as web-only.

For Preview, use the exact Preview origin in `LOCAL_AI_ALLOWED_ORIGINS` and Firebase Authentication authorized domains. Preview URLs can change between deployments; update the local allowlist accordingly. Confirm a deployment targets an existing project's Preview environment before deploying. A new Vercel project's first deployment can become Production. No deployment or Firestore rules publication is performed by these instructions.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite frontend locally |
| `npm run ai:local` | Start authenticated local AI companion on `127.0.0.1:8787` |
| `npm run ai:local:watch` | Restart the local companion when its code changes |
| `npm run dev:full` | Start both local processes |
| `npm run check:config` | Validate local Firebase and Ollama settings without printing secrets |
| `npm run check:config -- --online` | Verify Firebase Auth and Firestore connectivity |
| `npm run check:config -- --provider` | Make a real local Ollama text request using the briefing model |
| `npm run lint` | Run ESLint |
| `npm run test` | Run application and server unit tests |
| `npm run test:rules:emulator` | Run local Firestore rules tests (Java 21+ required) |
| `npm run build` | Build the static frontend into `dist/` |

The Firestore emulator uses demo project `demo-niagapilot` and port 8080. Its tests do not modify production data. On Windows, if Java reports a loopback or temp-directory error, set `TEMP`, `TMP`, and `JAVA_TOOL_OPTIONS=-Djava.io.tmpdir=<writable-directory>` for that test command.

## Limits

This same-computer setup does not provide AI to a phone or to someone browsing on another computer: its `127.0.0.1` points to that device. The MVP uses one active business per account. Financial figures reflect recorded transactions only; estimated cash-based surplus is not accounting net profit. Model recommendations require user judgment. The local model can be slow or return invalid JSON; the app reports an error rather than inventing fields or financial claims.
