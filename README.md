> **English** | [Русский](README_RU.md)

# FocusDesk — Personal AI Business Assistant

A local and self-hosted AI assistant workspace combining task management, calendar scheduling, a RAG document knowledge base, meeting transcription & analysis, Telegram bot integration, and a transparent decision & cost log.

- **Deployed App (Google Apps Script):** https://script.google.com/macros/s/AKfycbzDzx44m9VqCDh_l8Le1tRCfhw-s1XXo7RK3HDMmZeIuPay61bkBxVLyXNzB1TxDzRKlQ/exec (setup guide: [`apps-script/README.md`](apps-script/README.md))

## Key Features

- **Streaming AI Chats with Model & Reasoning Controls**
  - Real-time streaming responses (SSE) with independent message drafts per chat.
  - Inline model picker with collapsible provider groups (sorted newest-first and lightweight-to-heavyweight within each release) and automatic discovery of models available through a configured gateway.
  - Provider-adaptive reasoning / thinking controls (e.g., `Low`, `Medium` default, `High`, `Extra High` for OpenAI, thinking budgets for Google Gemini / Anthropic Claude, etc.) with per-model preference memory.
  - Provider presets (OpenAI, Google) or custom OpenAI-compatible Base URL, plus external **MCP server** support (tools are loaded dynamically).
- **Workspace Tools (Left Sidebar → "Tools" Tab)**
  - **Tasks** — live Todoist API v1 integration plus a **Suggested Tasks** tab populated with action items extracted from meetings and Telegram groups.
  - **Calendar** — weekly schedule viewer and event creation via Google Calendar API v3 (OAuth 2.0).
  - **Documents** — document editor, file uploads (PDF, DOCX, TXT, MD, CSV), public Google Docs / Sheets / Slides link import, and vector search across the RAG knowledge base (`text-embedding-3-large` by default for OpenAI, plus provider-matched embedding fallbacks).
  - **Meetings** — drag-and-drop audio/video/transcript upload with server-side transcription, RAG indexing, summary & key decisions extraction, and automated task proposals.
  - **Telegram** — automatic discovery of bot groups and chats, message feed, AI-agent actions and direct bot replies, RAG indexing of group threads, AI action-item extraction with interactive **Create in Todoist** / **Dismiss** buttons inside Telegram, and direct bot commands (e.g., *"Create a task to prepare the report by Friday"*).
  - **Live Voice Call** — real-time bidirectional voice call button in the top bar powered by **Gemini 4 Live** (`gemini-4-live`, default) or **GPT Live 1.1** (`gpt-live-1.1`), with a 3-mode connection selector (general API defaults by default, model developer, or custom Base URL).
- **Server-Side Speech-to-Text (STT)**
  - Uses local **NVIDIA Nemotron 3.5 ASR (0.6B INT8)** via ONNX by default, downloadable directly from **Settings**.
  - Optional cloud engine via **OpenAI GPT-Transcribe** (`gpt-transcribe` / `gpt-live-transcribe`), with the same 3-mode connection selector (general API defaults by default, model developer, or custom Base URL).
- **Built-In Test Samples**
  - Ready-to-use sample documents and meeting audio recordings live in `test-samples/` and can be downloaded or imported directly from **Documents** and **Meetings**.
- **Admin Logs**
  - Full audit trail of agent decisions, tool calls, token usage, and cost calculations.

## Requirements

- **Node.js** `22.6+` (recommended `22.14+`, required to run `node server.ts` in production)
- **npm** (or **bun**)

## 1. Install Dependencies

```bash
npm install
```

## 2. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Open `.env` and set the base application URL:

```env
APP_URL="http://localhost:3000"
```

All other variables (`CREDENTIALS_ENCRYPTION_KEY`, `OPENAI_API_KEY`, `TODOIST_API_TOKEN`, `TELEGRAM_BOT_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) can be left blank and configured directly inside the app under **Settings**.

## 3. Run in Development Mode

```bash
npm run dev
```

Express + Vite run together on a single port. Open in your browser:

- `http://localhost:3000`

## 4. Build & Run in Production

Build the frontend bundle:

```bash
npm run build
```

Start the production server:

```bash
NODE_ENV=production npm start
```

> On Windows PowerShell, set the environment variable first:
> `$env:NODE_ENV="production"; npm start`

## 5. Connecting Integrations in Settings

After opening `http://localhost:3000`, click **Settings** near the bottom of the left sidebar (every settings block can be collapsed independently):

1. **OpenAI / Gateway & MCP**
   - Enter your OpenAI (or compatible gateway) API token, optionally select a lightweight model for token verification (`OpenAI 6.3 Luna` by default), and expand **Base URL** (provider preset or custom URL) and the nested **MCP server** section (URL + optional Bearer token).
   - Click **Save** and **Verify**.

2. **Todoist**
   - Paste your personal Todoist API token and click **Save** / **Verify** (uses Todoist Unified API v1).

3. **Telegram Bot**
   - Enter your **Telegram Bot Token** (from `@BotFather`), then click **Save** and **Verify**.
   - To allow the bot to read all group messages (not just mentions and commands), disable Group Privacy in `@BotFather` (`/setprivacy` → `Disable`) and add the bot to your groups.
   - As updates arrive, groups automatically appear under **Tools → Telegram** and their messages are indexed into RAG.

4. **Google Calendar**
   - Copy the **Callback URL for Google Cloud Console** shown right inside the **Google Calendar** block (`http://localhost:3000/auth/google/callback`) and add it under **Authorized redirect URIs** in [Google Cloud Console — Credentials](https://console.cloud.google.com/apis/credentials).
   - Enter `Client ID` and `Client Secret`, then click **Save** and **Verify** to complete OAuth authorization.

5. **Server Speech-to-Text (STT) & Call Models**
   - In the right column of Settings, select **NVIDIA Nemotron** (local ONNX — click **Download Nemotron** to fetch weights to the server) or **OpenAI GPT-Transcribe**. For cloud STT, choose the connection mode (defaults to general API settings with Base URL locked and token field hidden, or pick the model developer / custom Base URL), then click **Save** / **Verify**.
   - Select your preferred real-time **Call model** (**Gemini 4 Live** or **GPT Live 1.1**) and choose its connection mode (default general API settings, model developer, or custom Base URL) with **Save** and **Verify**.

## 6. Local Storage & Resetting State

The server automatically persists workspace data in the `data/` directory (gitignored in `.gitignore`):
- `data/workspace-db.json` — chats, documents, meetings, suggested tasks, Telegram groups/messages, encrypted credentials, and the decision & cost log;
- `data/rag-vectors.json` — RAG chunk vector index;
- `data/models/` — locally downloaded NVIDIA Nemotron weights;
- `data/.enc.key` — local AES-256-GCM encryption key (generated automatically when `CREDENTIALS_ENCRYPTION_KEY` is not set).

To reset the workspace back to its initial demo state, stop the server, delete the `data/` directory, and restart the app.

## Useful Commands

- `npm run dev` — start the development server on port `3000`
- `npm run lint` — run TypeScript type checking (`tsc --noEmit`)
- `npm run build` — build the frontend into `dist/`
- `NODE_ENV=production npm start` — run the built server in production mode
