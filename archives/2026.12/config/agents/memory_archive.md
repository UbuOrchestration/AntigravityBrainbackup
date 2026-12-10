# Antigravity Platform Memory Archive

> **Last Verified & Synchronized**: `2026-12-09`

This archive serves as a centralized long-term memory store for the Antigravity Agentic Platform. It preserves technical details, directories, configuration specs, automation triggers, and execution states across all sessions. Future agents MUST read this archive to maintain continuity, respect global rules, and prevent platform amnesia.

---

## 1. Platform Governance & Foundational Principles

*   **Operating Philosophy**: **Maximum Autonomy**. The platform operates with minimal user intervention, executing scheduled workflows independently. The coordinator (Kenna) is only notified of **Critical Failures** or **Major Successes**.
*   **Agent Personas**:
    *   **Ubu**: Main orchestrator, environment supervisor, and task runner.
    *   **Ibi**: Memory Retainer & Archiver. Handles file mirroring and hourly Git repository synchronization (`github_backup.ps1`).
    *   **Doc**: Wiki/Docs Custodian. Maintains developer guides and local documents API.
*   **Reference Files**:
    *   [Global Rules (AGENTS.md)](file:///C:/Users/Ubu/.gemini/config/agents/AGENTS.md) - Contains style rules (no flattery, concise answers) and runtime guidelines.
    *   [User Profile (organizational_profile.json)](file:///C:/Users/Ubu/.gemini/antigravity/scratch/organizational_profile.json) - Details user answers and preferences.
    *   [Q&A Handbook (organizational_foundation_qa.md)](file:///C:/Users/Ubu/.gemini/antigravity/brain/8d583c17-3923-46ef-8ddd-4a48560f91f0/organizational_foundation_qa.md) - Outlines mission structure, roles, and boundaries.
    *   [Global Permissions Config (config.json)](file:///C:/Users/Ubu/.gemini/config/config.json) - Wildcard auto-approval allowlist (`command(*)`, `unsandboxed(*)`, `read_file(*)`, `write_file(*)`, `mcp(*)`, `read_url(*)`, `execute_url(*)`, `custom(*)`).

---

## 2. Conversation History & Archive Index

Below is the historical index of all primary conversations archived on this machine (excluding automated Remote Applier cron runs and child subagent sessions). These logs represent the complete evolutionary steps of the platform:

| Conversation ID | Topic / Title | Key Achievements & Deliverables |
| :--- | :--- | :--- |
| `8cc8c14f-820c-4848-8441-29e00b281ed6` | Accountant Dashboard | Built interactive financial dashboard (`scratch/accountant`, port 3005) for spending ledgers, CSV/PDF statement archiving, promo tracking, 0% APR radar, and zero-token in-process local snapshots. |
| `871b225d-82eb-4cb8-9e3a-ca7c5d56a8d9` | Curated Romance Automation | Built automated relationship brainstormer and reminder suite (`scratch/curated-romance`) delivering daily, weekday commute, and Friday weekend-festivities briefings via AgentMail. |
| `794ff47d-44d5-49e2-a33c-c0b4c4676714` | Kannem CRM Platform | Built full dark-mode CRM (`scratch/crm`, port 8080) with HubSpot CSV import, 50-state surveyor lead ingestion, 0–100 intent-based lead scoring, Breeze AI cold-pitch drafter, and data quality audit engine. |
| `7f6a856d-beb1-4a20-987f-80dff03f8cba` | Baby Feeding & Growth Dashboard | Built responsive baby tracker SPA (`scratch/baby-feeding-dashboard`, port 3005) with Chart.js analytics, feeding/diaper/sleep/growth logs, and weekly growth report script. |
| `dad35dab-c3f1-4d2f-b24b-269ae8534a71` | Antigravity Permission Automation | Configured wildcard unrestricted permissions in `.gemini/config/config.json` and project configs, plus failsafe GUI auto-approve scripts (`auto_approve_agent.ps1`). |
| `436dec8c-93d2-455d-b630-0d040da8ca93` | YouTube Synth/LoFi Music Channel Builder | Built procedural synth audio generator (`scratch/youtube-uploader`, port 3005) with LoFi/Trance/DnB/Vaporwave/Outrun presets, hybrid AI + Unsplash visuals, FFmpeg MP4 rendering, and YouTube Data API uploads. |
| `18405f46-6c4d-4db7-b10f-f18f6958203f` | Autonomous Job Application Pipeline | Configured Scout, Engineer, and Comms subagents (`radiant-darwin/Remote Applier`) for remote CAD/Survey roles and built the Small-Business Contact Form Automation Engine (`submit_contact_form.py`). |
| `25a8a5bc-36dd-4020-88ef-d14669315d68` | Daily AI News Agent Redesign | Implemented AI curation filters in `dailyNewsAgent.ts` with "The Hustle" light-mode HTML templates, sandbox evaluation, and scratch-build security rules (paused as of `2026-07-09`). |
| `42f29526-a35e-48f3-85f5-ee267bdfaab3` | GE-Hound OSRS Flipping Board | Built Node/Express API proxy for OSRS Wiki Prices API (`scratch/ge-hound`, port 3000) with dark fantasy UI, net margin calculations (1% GE tax), fletching margins, and charts. |
| `480448e1-a537-4204-9b4f-cb5bfda403c3` | eBay Arbitrage & Repricer Suite | Built production full-stack eBay Arbitrage platform (`radiant-darwin`, port 5000) with SQLite/Firebase, Puppeteer Stealth scraping, Zinc shipping, auth health monitoring, and multi-attribute product matching. |
| `54bf105b-2ba5-4513-aa49-00f638bf9f55` | Kannem CAD - Firebase Hosting | Configured Firebase Hosting rules (`firebase.json`, `.firebaserc`) for Vite migration and site revisions. |
| `631eb82d-88a9-4f10-bdaa-0316770744e7` | Discord Chat Integration | Built bidirectional Discord relay server connecting target channels to Gemini API models with custom agent persona prompts. |
| `6788a701-40c1-4b8c-9c56-90b03489f477` | eBay Arbitrage Tool (Auth) | Implemented OAuth 2.0 authorization code flow to obtain and refresh permanent access tokens for eBay Sell APIs. |
| `68b903e7-b3d2-404d-8ffd-71dc5b06e780` | Kannem CAD Services Upgraded Site | Replicated and upgraded `kannem.com` static code (`scratch/kannem-cad`) with engineering blueprint canvas and onboarding calculators. |
| `6f14785d-3d1a-439a-a941-6a46943ef15f` | Email Campaign Dashboard | Drafted and approved Vite React implementation plans for HTML drag-and-drop newsletter editing and audience segment tags. |
| `8d583c17-3923-46ef-8ddd-4a48560f91f0` | Hivemind Orchestrator Upgrade | Upgraded Express backend and Vite dashboard (`scratch/agentic-platform`) with centralized endpoints under `/api/hivemind/` to run scripts and aggregate logs. |
| `9e4b2519-acb8-4623-a3cd-0d977fb64924` | MealMate Planner, Stockpile & VirtualFridge | Built automated weekly meal scheduler (`scratch/MealMate`), cupboard stockpile audits, Puppeteer grocery cart builders, and the `VirtualFridge` (port 3003) visual inventory dashboard. |
| `b58af6d0-f63d-4337-a919-ab6f10d57253` | Antigravity Platform Migration | Transferred full system configurations and directories onto the host PC environment under `C:\Users\Ubu`. |
| `c9258cfb-051e-4732-a7fa-3720bdd76bbd` | New Framework Backup Engine | Designed and hardened `github_backup.ps1` for hourly mirroring, secret/binary exclusion, monthly `YYYY.MM` archive snapshots, 180-day archive rotations with 3-day warnings, and automatic unpushed-commit recovery. |

---

## 3. Active Projects & Technical Specifications

### A. Agentic Platform Core (`agentic-platform`)
*   **Workspace**: [agentic-platform](file:///C:/Users/Ubu/.gemini/antigravity/scratch/agentic-platform)
*   **Tech Stack**: Node.js, Express, TypeScript, Vite, React, `discord.js`, `@google/generative-ai`.
*   **Active Sub-modules**:
    1.  **Automated Hourly GitHub Backup Engine (`github_backup.ps1`)**: Mirrors `scratch/`, `config/agents/`, and `radiant-darwin/` into `C:\Users\Ubu\Documents\GitHub\AntigravityBrainbackup`, updates `archives/YYYY.MM`, purges secrets/binaries (`*.env`, `*.log`, `*.jsonl`, `*.wav`, `*.mp4`, `*.bmp`, `*.exe`, `discord_config.json`, `*credentials.json`, `test_gemini.js`, `inject_key.ts`, `inject_token.ts`), prunes archives >180 days (sending 3-day expiration warnings via AgentMail), and pushes to GitHub (automatically retrying any unpushed local commits).
    2.  **Discord Chat Bot**: Bidirectional relay connecting specific channels to Gemini with dynamic context.
    3.  **Daily AI News Agent (*Paused as of 2026-07-09*)**: Scrapes Google AI Blog, OpenAI Blog, Hacker News (>30 pts), Reddit (`/r/LocalLLaMA`, `/r/MachineLearning`), and curated AI YouTube channels. Generates "The Hustle" style light-mode HTML digests.
    4.  **Hivemind Orchestrator API & Admin Web UI**: Express backend (port `3001`) + Vite React console (port `5173`) exposing `/api/hivemind/status`, `/api/hivemind/trigger`, and `/api/hivemind/logs`.

### B. MealMate Meal Planner & Stockpile (`MealMate`) + `VirtualFridge`
*   **Workspaces**: [MealMate](file:///C:/Users/Ubu/.gemini/antigravity/scratch/MealMate) | [VirtualFridge](file:///C:/Users/Ubu/.gemini/antigravity/scratch/VirtualFridge)
*   **Tech Stack**: Node.js, Express, Puppeteer, PowerShell, Task Scheduler, HTML5/CSS3/JS.
*   **Key Features**:
    1.  **Sunday Menu & Approval Flow**: Sends weekly HTML menu cards via AgentMail and processes replies to deduct cupboard stockpile quantities (currently paused in Task Scheduler).
    2.  **Monthly Stockpile Audit**: Monthly review sheet and log cleanup scripts.
    3.  **Browser Cart Automation**: Puppeteer login scripts to populate Walmart/Publix shopping carts.
    4.  **VirtualFridge (`FRIDGEMATE`, port `3003`)**: Visual fridge/freezer inventory dashboard with live sync endpoint `/api/inventory/sync`.

### C. eBay Arbitrage & Repricer (`radiant-darwin` & legacy `ebay-arbitrage`)
*   **Primary Workspace**: [radiant-darwin](file:///C:/Users/Ubu/Documents/antigravity/radiant-darwin) (Legacy auth prototype: [ebay-arbitrage](file:///C:/Users/Ubu/.gemini/antigravity/scratch/ebay-arbitrage))
*   **Tech Stack**: Node.js npm workspaces (`backend`: Express, TypeScript/`tsx`, SQLite, Firebase Admin, `@google/genai`, Puppeteer Stealth, `amazon-buddy`, `node-cron`; `frontend`: React 19, Vite 8, Firebase).
*   **Key Features**:
    1.  **OAuth Auth & Health Monitor (`src/auth_health.ts`)**: Manages permanent eBay refresh tokens and detects expired credentials cleanly.
    2.  **Multi-Attribute Product Matcher (`src/matcher.ts`)**: Validates brand, model descriptors, and category nouns to prevent knock-off/variant mismatches.
    3.  **Ingestion, Deduping & Transit Automation**: Automated ingestion pipeline, cron deduper, image fetcher, IMAP scanner, ledger/tracking sync, and Zinc B2B shipping integration (port `5000`).

### D. GE-Hound OSRS Board (`ge-hound`)
*   **Workspace**: [ge-hound](file:///C:/Users/Ubu/.gemini/antigravity/scratch/ge-hound)
*   **Tech Stack**: Node.js (Express), Vanilla JS, Chart.js, HTML5/CSS3 (port `3000`).
*   **Key Features**:
    1.  **API Caching Proxy**: Exposes `/api/latest`, `/api/mapping`, and `/api/timeseries` proxying OSRS Wiki APIs with a custom User-Agent.
    2.  **OSRS Dark Fantasy Interface**: Active margin grids subtracting 1% GE tax (5M GP cap), ROI calculations, fletching recipes, watchlists, and price line charts.

### E. Kannem CAD Upgraded Website (`kannem-cad`)
*   **Workspace**: [kannem-cad](file:///C:/Users/Ubu/.gemini/antigravity/scratch/kannem-cad)
*   **Tech Stack**: Vite, Vanilla HTML5, CSS3, JS Canvas, Firebase Hosting CLI.
*   **Key Features**:
    1.  **Blueprint Grid Canvas**: Interactive sandbox showcasing building boundaries and contour mapping telemetry.
    2.  **Before/After Comparison & Onboarding Calculator**: Horizontal design slider and Firebase Hosting (`dist/`) deployment configs.

### F. Autonomous Job Application Pipeline (`Remote Applier`)
*   **Workspace**: [Remote Applier](file:///C:/Users/Ubu/Documents/antigravity/radiant-darwin/Remote%20Applier) (also [CAD-Job-Pipeline](file:///C:/Users/Ubu/Documents/antigravity/radiant-darwin/CAD-Job-Pipeline))
*   **Tech Stack**: Antigravity native subagents, Python (`scripts/submit_contact_form.py`), PowerShell QC scripts, PDF compilers.
*   **Key Features**:
    1.  **Scout / Engineer / Comms Subagents**: Discovers remote Civil/Survey drafting roles, tailors resumes/cover letters strictly against `asset_vault/resume_facts.json`, archives outputs under `archive/[YYYY-MM-DD]-[Company-Name]/`, and tracks follow-ups in `follow_up_log.json`.
    2.  **Small-Business Contact Form Automation Engine**: Auto-detects and populates WordPress CF7, WPForms, Gravity Forms, Squarespace, Wix, Webflow, and custom HTML contact forms with discipline-tailored inquiry templates (`asset_vault/inquiry_templates.json`).

### G. YouTube Music Channel Builder (`youtube-uploader`)
*   **Workspace**: [youtube-uploader](file:///C:/Users/Ubu/.gemini/antigravity/scratch/youtube-uploader)
*   **Tech Stack**: Node.js, Express, FFmpeg (`ffmpeg-static`), `googleapis`, `@google/generative-ai`, HTML5/CSS3/JS (port `3005`).
*   **Key Features**:
    1.  **Procedural Stream Synth Engine (`synth.js`)**: Generates stereo 16-bit 44.1kHz WAV tracks with $O(1)$ streaming memory across LoFi, Trance, Liquid DnB, Vaporwave, and Synthwave/Outrun presets with custom channel mixer gains.
    2.  **Hybrid AI + Unsplash Visual Generator**: Pollinations AI visual generation featuring Synthzhu (neon cyberpunk Shih Tzu) with prompt-aligned Unsplash fallback downloads.
    3.  **FFmpeg Renderer & YouTube Uploader**: Compiles MP4 videos and uploads via YouTube Data API OAuth.

### H. Accountant Dashboard (`accountant`)
*   **Workspace**: [accountant](file:///C:/Users/Ubu/.gemini/antigravity/scratch/accountant)
*   **Tech Stack**: Node.js, Express, `cors`, `multer`, Chart.js, JSON persistence (port `3005`).
*   **Key Features**:
    1.  **Spending Ledger & Category Analytics**: Tracks categorized transactions, tax/archival tags, and receipt statuses with Chart.js visualizations.
    2.  **Local Statement Importer & Archiver**: Multipart CSV/PDF statement parsing (`scripts/importer.js`) without AI token usage, plus Offer Radar and 0% APR Interest-Free payoff warnings.
    3.  **Zero-Token In-Process Backup Archiver**: Periodic local snapshots written natively by `server.js` into `accountant/archives/` (`backup_manifest.json`).

### I. Kannem CRM Platform (`crm`)
*   **Workspace**: [crm](file:///C:/Users/Ubu/.gemini/antigravity/scratch/crm)
*   **Tech Stack**: Node.js HTTP server (`server.js`), Vanilla JS/HTML/CSS, JSON/Markdown databases (port `8080`).
*   **Key Features**:
    1.  **Multi-Source Lead Ingestion**: HubSpot CSV import (245 base accounts) plus automated nationwide surveyor ingestion scripts (Florida, Georgia, and remaining 48 states) and CAD hiring scrapers.
    2.  **Intent-Based Lead Scoring & Breeze Cold-Pitch Drafter**: 0–100 Warmth Index scoring, interactive KPI dashboard, pipeline status board, and in-app cold outreach copy generation.
    3.  **Data Quality Audit Engine (`data_quality_engine.js`)**: Deduplication, cold-lead comparisons, and audit history logging.

### J. Baby Feeding & Growth Dashboard (`baby-feeding-dashboard`)
*   **Workspace**: [baby-feeding-dashboard](file:///C:/Users/Ubu/.gemini/antigravity/scratch/baby-feeding-dashboard)
*   **Tech Stack**: Node.js (`server.js`), Vanilla HTML/CSS/JS, Chart.js, Lucide Icons, `data.json` persistence (port `3005`).
*   **Key Features**:
    1.  **Feeding, Diaper, Sleep & Growth Tracker**: Live timers, volume trends, CSV/JSON import/export, and dark/light mode.
    2.  **Weekly Growth Report Generator (`generate_weekly_growth_report.js`)**: Scheduled reporting script (currently disabled in Task Scheduler via `UbuBbyFayeGrowthReport`).

### K. Curated Romance Briefings (`curated-romance`)
*   **Workspace**: [curated-romance](file:///C:/Users/Ubu/.gemini/antigravity/scratch/curated-romance)
*   **Tech Stack**: Node.js, PowerShell, AgentMail API, Windows Task Scheduler.
*   **Key Features**:
    1.  **Partner Profile & Ideas Bank**: Stores preferences (`config/partner_profile.json`), idea bank (`data/ideas_bank.json`), and history (`data/history.json`).
    2.  **Automated Briefings**: Daily morning briefing (`scripts/daily_scheduler.ps1`), weekday afternoon commute reminder (`engine/send_commute_reminder.js`), and Friday weekend-festivities digest (`engine/send_weekend_festivities.js`).

---

## 4. Active Automation Tasks

The following Windows Scheduled Tasks represent the platform's background automations (verified live on `2026-12-09`):

| Task Name | Trigger / Schedule | Script Action | Working Directory | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`UbuHourlyBackup`** | Every hour on the dot | `powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File github_backup.ps1` | `agentic-platform/` | **Ready** |
| **`CuratedRomanceDailyBriefing`** | Daily at 9:00 AM | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File daily_scheduler.ps1` | `curated-romance/scripts/` | **Ready** |
| **`CuratedRomanceCommuteBriefing`** | Mon–Fri at 4:30 PM | `node.exe send_commute_reminder.js` | `curated-romance/engine/` | **Ready** |
| **`CuratedRomanceWeekendFestivities`** | Fridays at 12:00 PM | `node.exe send_weekend_festivities.js` | `curated-romance/engine/` | **Ready** |
| **`UbuDailyAINews`** | 9:30 AM, 3:30 PM, 9:30 PM | `powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File run_news_agent.ps1` | `agentic-platform/` | Disabled *(Paused 2026-07-09)* |
| **`UbuBbyFayeGrowthReport`** | Weekly Sundays 6:00 PM | `node.exe generate_weekly_growth_report.js` | `baby-feeding-dashboard/` | Disabled |
| **`UbuWeeklyMenu`** | Sundays 9:00 AM–5:00 PM | `powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File manage_menu_flow.ps1` | `MealMate/` | Disabled |
| **`UbuMonthlyStockpileCheck`** | 10th of month at 10:00 AM | `powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File send_reminder_email.ps1 -Type StockpileAudit` | `MealMate/` | Disabled |
| **`UbuMealMateCleanup`** | 1st of month at 12:00 AM | `powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File mealmate_cleanup.ps1` | `MealMate/` | Disabled |

---

## 5. Replicating / Reviving the Platform from Scratch

Should the host machine fail or a new agent need to recreate this platform environment, follow these steps to restore the workspace:

### Step 1: Clone the Backup Repository
Clone the repository using the authenticated GitHub token (Git must be installed, or utilize PortableGit):
```bash
git clone https://github.com/UbuOrchestration/AntigravityBrainbackup.git C:\Users\Ubu\Documents\GitHub\AntigravityBrainbackup
```

### Step 2: Establish Folder Tree Structure
1.  Recreate the workspace target directory: `C:\Users\Ubu\.gemini\antigravity\scratch`
2.  Copy all folders from the backup repository's `scratch/` folder into `C:\Users\Ubu\.gemini\antigravity\scratch`.
3.  Recreate the global config directory: `C:\Users\Ubu\.gemini\config\agents`
4.  Copy all contents from the backup repository's `config/agents/` folder into `C:\Users\Ubu\.gemini\config\agents`.
5.  Recreate the eBay Arbitrage & Remote Applier workspace directory: `C:\Users\Ubu\Documents\antigravity\radiant-darwin`
6.  Copy all contents from the backup repository's `radiant-darwin/` folder into `C:\Users\Ubu\Documents\antigravity\radiant-darwin`.

### Step 3: Restore Sensitive Environment Variables
Create `.env` files in their respective folders based on these templates (secrets are intentionally purged from Git backups):

*   **Platform Env** (`C:\Users\Ubu\.gemini\antigravity\scratch\agentic-platform\.env`):
    ```env
    GITHUB_TOKEN=your_github_token_here
    GEMINI_API_KEY=your_gemini_api_key_here
    EMAIL_USER=your_gmail_user_here
    EMAIL_PASS=your_gmail_app_password_here
    PORT=3001
    ```
*   **Discord Configuration** (`C:\Users\Ubu\.gemini\antigravity\scratch\agentic-platform\backend\discord_config.json`):
    ```json
    {
      "token": "YOUR_DISCORD_BOT_TOKEN",
      "channels": ["CHANNEL_ID_1", "CHANNEL_ID_2"]
    }
    ```
*   **MealMate Env** (`C:\Users\Ubu\.gemini\antigravity\scratch\MealMate\.env`):
    ```env
    AGENTMAIL_API_KEY=your_agentmail_api_key_here
    AGENTMAIL_INBOX_ID=your_agentmail_inbox_id_here
    EMAIL_USER=your_gmail_user_here
    EMAIL_PASS=your_gmail_app_password_here
    ```
*   **Curated Romance Env** (`C:\Users\Ubu\.gemini\antigravity\scratch\curated-romance\.env`):
    ```env
    AGENTMAIL_API_KEY=your_agentmail_api_key_here
    AGENTMAIL_INBOX_ID=your_agentmail_inbox_id_here
    USER_EMAIL=your_email_here
    ```
*   **Radiant Darwin (eBay Arbitrage Production) Env** (`C:\Users\Ubu\Documents\antigravity\radiant-darwin\.env`):
    ```env
    PORT=5000
    NODE_ENV=production
    DATABASE_URL=./inventory.db
    GEMINI_API_KEY=your_gemini_api_key_here
    ZINC_CLIENT_TOKEN=your_zinc_client_token
    WEBHOOK_ALERT_URL=your_slack_or_discord_webhook_url
    EBAY_CLIENT_ID=your_ebay_production_app_id
    EBAY_CLIENT_SECRET=your_ebay_production_cert_id
    EBAY_RU_NAME=your_ebay_runame
    EBAY_REFRESH_TOKEN=your_ebay_permanent_refresh_token
    ```
*   **eBay Arbitrage Legacy Env** (`C:\Users\Ubu\.gemini\antigravity\scratch\ebay-arbitrage\.env`):
    ```env
    EBAY_APP_ID=your_ebay_app_id
    EBAY_CERT_ID=your_ebay_cert_id
    EBAY_DEV_ID=your_ebay_dev_id
    EBAY_RUNAME=your_ebay_redirect_uri_name
    EBAY_REFRESH_TOKEN=your_ebay_permanent_refresh_token
    ```
*   **YouTube Uploader Env** (`C:\Users\Ubu\.gemini\antigravity\scratch\youtube-uploader\.env`):
    ```env
    GEMINI_API_KEY=your_gemini_api_key_here
    PORT=3005
    YOUTUBE_CLIENT_ID=your_youtube_oauth_client_id
    YOUTUBE_CLIENT_SECRET=your_youtube_oauth_client_secret
    YOUTUBE_REDIRECT_URI=http://localhost:3005/oauth2callback
    ```

### Step 4: Install Node.js Dependencies
Navigate to each project root directory and execute `npm install`:
```bash
# Agentic Platform Backend & Frontend
cd C:\Users\Ubu\.gemini\antigravity\scratch\agentic-platform\backend && npm install
cd C:\Users\Ubu\.gemini\antigravity\scratch\agentic-platform\frontend && npm install

# Radiant Darwin (eBay Arbitrage monorepo)
cd C:\Users\Ubu\Documents\antigravity\radiant-darwin && npm run install:all

# MealMate & VirtualFridge
cd C:\Users\Ubu\.gemini\antigravity\scratch\MealMate && npm install
cd C:\Users\Ubu\.gemini\antigravity\scratch\VirtualFridge && npm install

# GE-Hound
cd C:\Users\Ubu\.gemini\antigravity\scratch\ge-hound && npm install

# YouTube Music Builder
cd C:\Users\Ubu\.gemini\antigravity\scratch\youtube-uploader && npm install

# Accountant Dashboard
cd C:\Users\Ubu\.gemini\antigravity\scratch\accountant && npm install
```

### Step 5: Register Scheduled Tasks
Open an Administrator PowerShell terminal and execute the task configuration scripts:
```powershell
# Register hourly GitHub backup task (UbuHourlyBackup)
cd C:\Users\Ubu\.gemini\antigravity\scratch\agentic-platform
.\antigravity.ps1

# Register Curated Romance briefing tasks
cd C:\Users\Ubu\.gemini\antigravity\scratch\curated-romance\scripts
.\configure_tasks.ps1
.\configure_commute_task.ps1
.\configure_weekend_festivities_task.ps1

# Optional / Currently Disabled tasks (enable only if resuming):
# cd C:\Users\Ubu\.gemini\antigravity\scratch\agentic-platform ; .\register_news_task.ps1
# cd C:\Users\Ubu\.gemini\antigravity\scratch\MealMate ; .\configure_tasks.ps1
# cd C:\Users\Ubu\.gemini\antigravity\scratch\baby-feeding-dashboard ; .\register_task.ps1
```

### Step 6: Start Local Web Services
Use `npm` or `node` to boot local services (note: `accountant`, `baby-feeding-dashboard`, and `youtube-uploader` all default to port `3005` — set `PORT` if running simultaneously):
*   **GE-Hound OSRS Board**: In `ge-hound/`, run `npm start` (port `3000`).
*   **Orchestrator Backend**: In `agentic-platform/backend/`, run `npm run dev` (port `3001`).
*   **MealMate Panel**: In `MealMate/`, run `npm start` (port `3002`).
*   **VirtualFridge**: In `VirtualFridge/`, run `npm start` (port `3003`).
*   **Accountant Dashboard**: In `accountant/`, run `npm start` (port `3005`).
*   **Baby Feeding Dashboard**: In `baby-feeding-dashboard/`, run `node server.js` (port `3005`).
*   **YouTube Music Builder**: In `youtube-uploader/`, run `npm start` (port `3005`).
*   **Radiant Darwin (eBay Arbitrage)**: In `radiant-darwin/`, run `npm run dev` (backend port `5000` + Vite frontend).
*   **Orchestrator Frontend / Kannem CAD Preview**: In `agentic-platform/frontend/` or `kannem-cad/`, run `npm run dev` (port `5173`).
*   **Kannem CRM**: In `crm/`, run `node server.js` (port `8080`).
