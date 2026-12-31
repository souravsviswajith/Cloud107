# Cloud107

Cloud107 is an open-source platform for running and managing applications, environments, nodes, and workloads using infrastructure under the operator's control.

This guide is written for people who may not have experience with system administration, terminals, databases, or cloud infrastructure.

> **New to Cloud107? Use the Docker installation below.** It is the recommended way to try the current project. You do not need to install Node.js or PostgreSQL separately when using Docker Compose.

## Quick navigation

- [What you need](#1-what-you-need)
- [Install with Docker Desktop](#2-install-with-docker-desktop-recommended)
- [Configure Cloud107](#3-configure-cloud107)
- [Start and verify Cloud107](#4-start-and-verify-cloud107)
- [Stop, update, or remove Cloud107](#5-stop-update-or-remove-cloud107)
- [Troubleshooting](#6-troubleshooting)
- [Run from source](#7-run-from-source-developer-setup)
- [Project information](#project-information)

## 1. What you need

### Recommended: Docker Desktop

Docker runs Cloud107 and its PostgreSQL database in isolated containers. Docker Compose starts and connects these services for you.

| Requirement | Why it is needed |
|---|---|
| A 64-bit Windows, macOS, or Linux computer | Runs Cloud107 |
| Internet connection | Downloads the source and container images |
| Git | Downloads the Cloud107 repository |
| Docker Desktop, or Docker Engine with the Compose plugin | Builds and runs Cloud107 |

You do **not** need to install Node.js, npm, PostgreSQL, or a database administration tool separately for the Docker installation.

Official installation guides:

- [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/)
- [Docker Desktop for macOS](https://docs.docker.com/desktop/setup/install/mac-install/)
- [Docker Engine for Linux](https://docs.docker.com/engine/install/)
- [Docker Compose](https://docs.docker.com/compose/install/)

Install Git, install Docker, and start Docker Desktop. Wait until Docker reports that its engine is running.

Open **PowerShell** on Windows or a **Terminal** on macOS/Linux and check the installations:

```bash
git --version
docker --version
docker compose version
```

Each command should print a version. If a command is not recognised, install the missing tool and reopen the terminal.

## 2. Install with Docker Desktop (recommended)

### Step 1 — Download Cloud107

Open PowerShell or Terminal. Move to the folder where you keep projects.

**Windows PowerShell**

```powershell
cd $HOME\Documents
```

**macOS / Linux**

```bash
cd ~/Documents
```

Download the repository and enter its folder:

```bash
git clone https://github.com/souravsviswajith/Cloud107.git
cd Cloud107
```

You should now be in the folder containing `README.md`, `Dockerfile`, and `docker-compose.yml`.

### Step 2 — Do not create `.env` manually

Cloud107 has a first-run setup script for normal users. It generates unique database and planner secrets, creates a private `.env` file, validates Docker Compose configuration, starts the required services, checks API health, and opens the browser.

You only need to create the Firebase project and enable Google sign-in in the next step. The setup script will ask for the Firebase Web API key and Project ID. It does not require Node.js or PostgreSQL to be installed on your computer.

Advanced users can still configure `.env` manually using `.env.example`, but this is not the recommended installation path.

### Step 3 — Configure Firebase sign-in

Cloud107 uses Firebase Authentication for browser identity. The API verifies Firebase-issued ID tokens on the server; it does not accept browser-generated local administrator tokens or simulated WebAuthn credentials.

1. Open the [Firebase Console](https://console.firebase.google.com/) and create a Firebase project.
2. In **Authentication → Sign-in method**, enable **Google**.
3. In **Firestore Database**, create a database for the project.
4. Register a Web application in **Project settings → General**.
5. Copy the Web API key, Project ID, and Auth domain into `.env`.

```env
FIREBASE_API_KEY=YOUR_FIREBASE_WEB_API_KEY
FIREBASE_PROJECT_ID=YOUR_FIREBASE_PROJECT_ID
FIREBASE_AUTH_DOMAIN=YOUR_PROJECT_ID.firebaseapp.com
```

The Firebase Web API key and project ID identify the Firebase project; they are not server credentials. Do not download or distribute a Firebase service-account private key for this browser sign-in flow. The server verifies Firebase ID tokens against Google's published signing certificates.

### Step 4 — Run the first-time setup wizard

**Windows PowerShell** (run from the Cloud107 repository folder):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\hypercloud-up.ps1
```

**macOS / Linux**:

```bash
bash scripts/hypercloud-up.sh
```

The wizard will:

1. Ask for the Firebase Web API key and Project ID if they were not provided by `firebase-applet-config.json`.
2. Generate separate PostgreSQL administrator, migration-role, application-role, and planner secrets using the operating system cryptographic random generator.
3. Create `.env` with restrictive file permissions and never print the generated secrets. The PostgreSQL administrator password is not passed to the API or migration container.
4. Validate the Compose configuration and bootstrap least-privilege database roles.
5. Build and start PostgreSQL, database migrations, the isolated Core107 planner, and Cloud107.
6. Wait for the API health endpoint and open `http://localhost:3000` when ready.

If `.env` already exists, the wizard preserves the PostgreSQL administrator password and existing Firebase settings. It adds missing role credentials, rotates missing or weak application/migration/planner secrets, and rewrites the file with restrictive permissions. Back up `.env` before running setup if you maintain custom values.

`C107_AUTH_SECRET` is obsolete and must not be configured. The old unsigned local-token authentication path has been retired. Never share or commit `.env`.

### Step 5 — Optional integrations

The configuration template also lists settings for optional integrations such as Gemini and other AI providers. Firebase is required for browser sign-in; AI provider keys are optional.

You do not need to configure every variable for the basic Docker installation.

| Integration | Example settings | When to configure |
|---|---|---|
| Gemini | `GEMINI_API_KEY` | When using the Gemini integration |
| Alternative AI provider | `AI_FALLBACK_API_KEY`, `AI_FALLBACK_BASE_URL`, `AI_FALLBACK_MODEL` | When you have configured a compatible fallback provider |
| GLM | `GLM_API_KEY`, `GLM_BASE_URL`, `GLM_MODEL` | When using the GLM integration |
| Firebase Authentication | `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_AUTH_DOMAIN` | Required for browser sign-in |

Only add credentials for integrations you have configured. The full list of variable names is in [`.env.example`](.env.example). A variable appearing in the template does not mean it is required for every installation.

## 3. Start Cloud107

Make sure Docker Desktop is running and that your terminal is inside the Cloud107 project folder (the folder containing `docker-compose.yml`).

After the first-run wizard has created `.env`, you can start Cloud107 again at any time with:

```bash
docker compose up -d
```

For the initial installation, use the wizard in Step 4; it performs the build and first start automatically.

The Compose startup sequence:

1. Starts the PostgreSQL database.
2. Waits for PostgreSQL to become healthy.
3. Runs the database migration service.
4. Starts the Core107 planner on an isolated internal network.
5. Starts Cloud107 after migrations and planner health checks succeed.

The first start can take several minutes because Docker may need to download images and install dependencies. Later starts are usually faster.

Check the service status:

```bash
docker compose ps
```

View the application logs:

```bash
docker compose logs -f cloud107
```

Press `Ctrl+C` to stop following the logs. This does **not** stop the containers.

## 4. Open and verify Cloud107

When the application container is running, open this address in your browser:

**[http://localhost:3000](http://localhost:3000)**

`localhost` means the computer on which Docker is running.

The API health endpoint is:

**[http://localhost:3000/api/v1/health](http://localhost:3000/api/v1/health)**

A successful health response indicates that the API is reachable. It does not prove that every optional integration or workload feature is ready.

If the page does not open:

1. Run `docker compose ps` and check whether `cloud107` and `postgres` are running.
2. Run `docker compose logs --tail=100 cloud107`.
3. Run `docker compose logs --tail=100 postgres`.
4. Follow the troubleshooting steps below.

## 5. Stop, update, or remove Cloud107

### Stop Cloud107

```bash
docker compose down
```

This stops and removes the containers and network created by Compose. It **keeps the PostgreSQL data volume**, so your local database data remains available when you start Cloud107 again.

Start it later with:

```bash
docker compose up -d
```

> **Data-loss warning:** `docker compose down -v` also deletes the Compose-managed database volume. This permanently removes the database data stored in that volume. Do not use it unless you intentionally want to reset the local database.

### Update Cloud107

Stop the services, download the latest repository changes, then rebuild:

```bash
docker compose down
git pull
docker compose up -d --build
```

Check the status and logs after updating:

```bash
docker compose ps
docker compose logs --tail=100 cloud107
```

Keep a backup of important data before updating. Database migrations can change the database schema.

### Remove Cloud107

To remove containers but retain the database volume:

```bash
docker compose down
```

To also delete the local database volume:

```bash
docker compose down -v
```

Only use the second command if you are certain that you no longer need the stored data. You can then delete the downloaded `Cloud107` folder using your file manager.

## 6. Troubleshooting

Start with the symptom below. You do not need to understand Docker internals to collect useful diagnostic information.

| Problem | What to do |
|---|---|
| `docker` is not recognised | Install Docker Desktop or Docker Engine, then reopen the terminal. |
| Docker says the engine is unavailable | Start Docker Desktop and wait until its engine is ready. |
| `docker compose version` fails | Install or update the Docker Compose plugin. |
| Compose says a required variable is missing | Open `.env` and check the PostgreSQL, Firebase, and planner settings from Steps 3–4. Save the file and retry. |
| Port `3000` is already in use | Stop the other application using that port. Do not change ports unless you also update the Compose port mapping. |
| PostgreSQL does not become healthy | Inspect `docker compose logs postgres` and verify the database credentials in `.env`. |
| Migration service exits with an error | Inspect `docker compose logs cloud107-migrate`, then check the PostgreSQL logs. Do not delete the database volume as a first troubleshooting step. |
| Cloud107 starts and then exits | Inspect `docker compose logs cloud107` for the first startup error. |
| Browser cannot connect | Run `docker compose ps`, inspect the application logs, and confirm that you opened `http://localhost:3000` on the same computer. |

Useful diagnostic commands:

```bash
docker compose ps
docker compose logs --tail=100 cloud107
docker compose logs --tail=100 postgres
docker compose logs --tail=100 cloud107-migrate
docker compose config
```

The `docker compose config` command displays the resolved configuration. Review its output before sharing it because it can contain values from your local environment. Redact passwords, tokens, and other secrets.

### Known build limitation

The current `main` branch has known dependency-lockfile and source parsing issues under investigation. Therefore, the commands in this guide describe the intended installation flow; they must **not** be treated as proof that the current checkout has a verified successful build.

If `docker compose up -d --build` or `npm ci` fails during dependency installation or compilation:

1. Save the first meaningful error message.
2. Check the latest repository issues and CI results.
3. Do not use `--force` or `--legacy-peer-deps` to bypass dependency resolution.
4. Do not delete your database volume as a build troubleshooting step.
5. When reporting the problem, include your operating system, Docker version, and the command that failed. Remove passwords, API keys, and other secrets from logs before sharing them.

This limitation is stated explicitly rather than presenting an unverified build as ready for every user.

## 7. Run from source (developer setup)

This section is for contributors and users who want to work directly with the source code. If you only want to try Cloud107, use the Docker installation above.

### Requirements

| Tool | Required version / purpose |
|---|---|
| Git | Downloads and manages the source |
| Node.js | Version 24.12.0 or newer |
| npm | Installed with Node.js |
| PostgreSQL | Version 15 or newer |
| Terminal | PowerShell, Windows Terminal, macOS Terminal, or a Linux shell |

Install [Node.js](https://nodejs.org/) and [PostgreSQL](https://www.postgresql.org/download/) from their official websites.

Check the installations:

```bash
git --version
node --version
npm --version
psql --version
```

### Step 1 — Download the source and install dependencies

```bash
git clone https://github.com/souravsviswajith/Cloud107.git
cd Cloud107
npm ci
```

`npm ci` installs the dependency versions recorded in the npm lockfile. It is intended for reproducible installs and does not update the lockfile.

### Step 2 — Configure Firebase and PostgreSQL

Create a Firebase project, enable Google sign-in, create a Firestore database, and copy the Web API key and Project ID as described in the Docker setup. Create a local `.env` file from `.env.example`, then configure:

```env
NODE_ENV=development
FIREBASE_API_KEY=YOUR_FIREBASE_WEB_API_KEY
FIREBASE_PROJECT_ID=YOUR_FIREBASE_PROJECT_ID
FIREBASE_AUTH_DOMAIN=YOUR_PROJECT_ID.firebaseapp.com
SQL_HOST=localhost
SQL_USER=YOUR_DATABASE_USER
SQL_PASSWORD=YOUR_DATABASE_PASSWORD
SQL_DB_NAME=cloud107
SQL_ADMIN_USER=YOUR_MIGRATION_USER
SQL_ADMIN_PASSWORD=YOUR_MIGRATION_PASSWORD
C107_PLANNER_SHARED_SECRET=YOUR_RANDOM_32_BYTE_OR_LONGER_SECRET
C107_PLANNER_ENDPOINT=http://127.0.0.1:5107
```

The migration account must be able to apply the repository's database migrations. For a local development database, the same PostgreSQL account can be used for the application and migration settings if it has the required permissions.

### Step 3 — Apply database migrations

From the project folder, run:

```bash
npm run db:migrate
```

This applies the database migrations included in the repository to the configured PostgreSQL database.

### Step 3 — Start the Core107 planner

Open a second terminal in the repository folder and set the same planner secret used by the Node.js API.

**PowerShell**

```powershell
$env:C107_PLANNER_SHARED_SECRET = "YOUR_RANDOM_32_BYTE_OR_LONGER_SECRET"
dotnet run --project Core107/Core107.csproj
```

**macOS / Linux**

```bash
export C107_PLANNER_SHARED_SECRET="YOUR_RANDOM_32_BYTE_OR_LONGER_SECRET"
dotnet run --project Core107/Core107.csproj
```

The planner binds to loopback by default. Do not expose port `5107` directly to the public internet.

### Step 4 — Start development mode

```bash
npm run dev
```

The development server uses port `3000` unless the `PORT` environment variable specifies another port. Open [http://localhost:3000](http://localhost:3000) in your browser.

### Step 5 — Run project checks

```bash
npm run lint
npm run test
npm run build
dotnet test Core107/Core107.Tests.csproj
dotnet build src/Cloud107.CLI/Cloud107.CLI.csproj --configuration Release
```

These commands run the configured lint, test, and production build tasks. A successful build does not replace runtime verification.

## Project information

### Interfaces

| Interface | Responsibility |
|---|---|
| Web workspace | Workspace and operational control |
| `c107` | Terminal control |
| Chrome / Chromium | Browser workspace |
| Firefox | Browser workspace |

### Architecture overview

<table>
<tr><th colspan="3">CLOUD107 WORKSPACE</th></tr>
<tr><td>Web workspace<br><sub>React · TypeScript · Vite · HTML/CSS</sub></td><td><code>c107</code><br><sub>TypeScript · Node.js</sub></td><td>Human / AI agent<br><sub>Cloud107 control interfaces</sub></td></tr>
<tr><td colspan="3">↓</td></tr>
<tr><td colspan="3">API / Control Layer<br><sub>Node.js · Express · HTTP · JSON</sub></td></tr>
<tr><td>Applications<br><sub>Lifecycle · HTTP/JSON</sub></td><td>Environments<br><sub>Toolchains · dependencies · runtimes · OCI</sub></td><td>Nodes / Workloads<br><sub>x86-64 · ARM64 · OS/platform APIs</sub></td></tr>
<tr><td colspan="3">↓</td></tr>
<tr><td>Operations<br><sub>Health · logs · metrics</sub></td><td>PostgreSQL<br><sub>SQL · Drizzle</sub></td><td>Updates<br><sub>Git · SHA-256 · Ed25519</sub></td></tr>
<tr><td colspan="3">↓</td></tr>
<tr><td>Cloud107 Core<br><sub>C# · .NET · native/platform APIs</sub></td><td>Containers / orchestration<br><sub>Docker · OCI · Kubernetes</sub></td><td>Network<br><sub>Ethernet · Wi-Fi · IP · HTTP · WebSocket</sub></td></tr>
<tr><td colspan="3">↓</td></tr>
<tr><td colspan="3">Host / Hardware<br><sub>x86-64 · ARM64 · OS APIs · POSIX where applicable</sub></td></tr>
</table>

### Technology stack

| Layer | Language | Runtime / framework | Technology |
|---|---|---|---|
| Web | TypeScript · HTML · CSS | React 19 · Vite 6 | Browser |
| API | TypeScript | Node.js 24 · Express 4 | HTTP / JSON |
| Validation | TypeScript | Zod | API validation |
| Database | SQL | PostgreSQL 15 · Drizzle | SQL |
| Core / planner | C# | .NET 10 LTS | Authenticated internal planning service |
| Update engine | C# | .NET 10 LTS · NSec.Cryptography | Ed25519 manifest verification |
| CLI | TypeScript | Node.js | Terminal / API |
| Updates | C# · TypeScript | .NET 10 LTS · Node.js | SHA-256 · Ed25519 (NSec.Cryptography) |
| Containers | — | Docker Engine / Compose | OCI containers |
| Orchestration | — | Kubernetes | Container orchestration; current or planned by subsystem |

Language selection is responsibility-driven. A subsystem uses the language most suitable for its performance, safety, portability, native API, deployment, and ecosystem requirements.

### Distribution model

**Source → Build → Validation → Package → Pre-configuration → Verification → Release artifact**

| Distribution | Function |
|---|---|
| Source | Inspect, modify, test, and build |
| Development build | Validate source changes |
| Release artifact | Install and operate a validated package |

The existence of a planned distribution target does not mean that a release artifact is currently available.

### Documentation

| Section | Purpose |
|---|---|
| [Architecture](docs/architecture/) | System structure and boundaries |
| [Design](docs/design/) | Interface and interaction structure |
| [Development](docs/development/) | Source workflow and tooling |
| [Runtime](docs/runtime/) | Runtime behavior and execution boundaries |
| [Deployment](docs/deployment/) | Docker and Kubernetes deployment |
| [Security](docs/security/) | Security boundaries and controls |
| [Updates](docs/updates/) | Update verification and activation |
| [APIs](docs/APIs/) | HTTP API |
| [CLI](docs/CLI/) | `c107` interface |
| [Environments](docs/environments/) | Execution environments |
| [Nodes](docs/nodes/) | Nodes and capabilities |
| [Workloads](docs/workloads/) | Workload lifecycle |
| [AI](docs/AI/) | AI interfaces and control boundaries |
| [Operations](docs/operations/) | Health, logs, recovery, and diagnostics |
| [Decisions](docs/decisions/) | Accepted technical constraints |
| [Research](docs/research/) | External technical references |
| [OS / Device Runtime](docs/os/) | Cloud107 OS and device runtime |
| [Mathematical Model](docs/research/mathematical-model.md) | State, capability, graph, resource, control, and heterogeneous execution model |

### License

Cloud107 is licensed under the GNU Affero General Public License v3.0 or later. See [LICENSE](LICENSE).

### Contributing

Contributions, bug reports, documentation improvements, and reproducible issue reports are welcome.

1. Read the documentation for the subsystem you are changing.
2. Keep changes focused on the affected component.
3. Run the applicable tests and checks.
4. Review changes with `git diff` and `git diff --check`.
5. Include clear reproduction steps when reporting a bug.

For security-sensitive issues, follow [SECURITY.md](SECURITY.md) rather than publishing sensitive details in a public issue.


## Optional AI provider configuration

AI provider calls remain disabled until a provider API key and positive pricing rates are configured. Add the relevant values to .env:

| Provider | Required values |
|---|---|
| GLM | GLM_API_KEY, GLM_INPUT_USD_PER_MILLION, GLM_OUTPUT_USD_PER_MILLION |
| OpenAI-compatible fallback | AI_FALLBACK_API_KEY, AI_FALLBACK_INPUT_USD_PER_MILLION, AI_FALLBACK_OUTPUT_USD_PER_MILLION |

Enter the provider's current published USD-per-million-token rates. Do not enter zero to represent an unknown or unconfigured price; an unpriced provider is not enabled. The default guardrails are USD 0.25 per user per UTC day and USD 0.05 per provider attempt. Override them with AI_DAILY_BUDGET_USD and AI_REQUEST_BUDGET_USD only after reviewing current provider pricing.

The current budget ledger and API rate limiter are process-local protections for a single application instance. They are not a distributed billing system or a substitute for provider-side quotas. Do not horizontally scale the API until the ledger is moved to a transactional shared store and rate limiting is enforced at a shared gateway or datastore.


## Current execution boundary

Node inventory/registration, node-targeted workload inspection/log retrieval, deployment, and capability invocation intentionally return HTTP 501. They remain disabled until per-user node enrollment/ownership, service-to-service authentication, and the server-side authenticated WebSocket agent endpoint are implemented and tested. Workload creation, owner-scoped retrieval, and planning are separate capabilities; they do not imply that remote execution is available.
