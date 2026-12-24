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

### Step 2 — Create your local configuration file

Cloud107 uses environment variables for settings such as database credentials and authentication secrets. These settings are stored locally in a file named `.env`.

The repository includes a template named `.env.example`. Copy it; do not put your private values into the template.

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
notepad .env
```

**macOS / Linux**

```bash
cp .env.example .env
```

On macOS/Linux, open `.env` in your preferred text editor.

### Step 3 — Enter the required settings

For a simple local installation, set these values in `.env`. Replace the example placeholders with your own generated secrets.

```env
SQL_ADMIN_USER=postgres
SQL_ADMIN_PASSWORD=REPLACE_WITH_A_STRONG_DATABASE_PASSWORD
SQL_DB_NAME=cloud107
SQL_USER=postgres
SQL_PASSWORD=REPLACE_WITH_THE_SAME_DATABASE_PASSWORD
C107_AUTH_SECRET=REPLACE_WITH_A_DIFFERENT_RANDOM_SECRET
```

What each setting means:

| Setting | Explanation |
|---|---|
| `SQL_ADMIN_USER` | PostgreSQL account used by the database migration service |
| `SQL_ADMIN_PASSWORD` | Password for that PostgreSQL account |
| `SQL_DB_NAME` | Database name used by Cloud107 |
| `SQL_USER` | PostgreSQL account used by the running application |
| `SQL_PASSWORD` | Password for the application database account |
| `C107_AUTH_SECRET` | Private secret used by Cloud107's authentication-related configuration |

For this simple local setup, both services use the `postgres` account. Therefore, set `SQL_PASSWORD` to exactly the same value as `SQL_ADMIN_PASSWORD`.

Generate random values rather than reusing a personal password. If Node.js is installed, run this command twice:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use the first result for the database password and the second result for `C107_AUTH_SECRET`. If Node.js is not installed, use a trusted password manager to generate two separate random values.

Do not add spaces around the equals sign. Do not share your `.env` file or commit it to Git. Keep real passwords and API keys out of screenshots, public issues, and source control.

### Step 4 — Optional integrations

The configuration template also lists settings for optional integrations such as Gemini, other AI providers, and Firebase.

You do not need to configure every variable for the basic Docker installation.

| Integration | Example settings | When to configure |
|---|---|---|
| Gemini | `GEMINI_API_KEY` | When using the Gemini integration |
| Alternative AI provider | `AI_FALLBACK_API_KEY`, `AI_FALLBACK_BASE_URL`, `AI_FALLBACK_MODEL` | When you have configured a compatible fallback provider |
| GLM | `GLM_API_KEY`, `GLM_BASE_URL`, `GLM_MODEL` | When using the GLM integration |
| Firebase | `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, and related values | When the Firebase-backed functionality you use requires it |

Only add credentials for integrations you have configured. The full list of variable names is in [`.env.example`](.env.example). A variable appearing in the template does not mean it is required for every installation.

## 3. Start Cloud107

Make sure Docker Desktop is running and that your terminal is inside the Cloud107 project folder (the folder containing `docker-compose.yml`).

Run:

```bash
docker compose up -d --build
```

This command:

1. Builds the Cloud107 application image.
2. Starts the PostgreSQL database.
3. Waits for PostgreSQL to become healthy.
4. Runs the database migration service.
5. Starts Cloud107 after the migration service completes successfully.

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
| Compose says a required variable is missing | Open `.env` and check that all six required settings from Step 3 are present. Save the file and retry. |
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
| Node.js | Version 22 or newer |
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

### Step 2 — Configure PostgreSQL

Create a PostgreSQL database and a database user, or use an existing local PostgreSQL account that has permission to access the Cloud107 database.

Create a local `.env` file by copying `.env.example`, then set:

```env
NODE_ENV=development
SQL_HOST=localhost
SQL_USER=YOUR_DATABASE_USER
SQL_PASSWORD=YOUR_DATABASE_PASSWORD
SQL_DB_NAME=cloud107
SQL_ADMIN_USER=YOUR_MIGRATION_USER
SQL_ADMIN_PASSWORD=YOUR_MIGRATION_PASSWORD
C107_AUTH_SECRET=YOUR_RANDOM_SECRET
```

The migration account must be able to apply the repository's database migrations. For a local development database, the same PostgreSQL account can be used for the application and migration settings if it has the required permissions.

### Step 3 — Apply database migrations

From the project folder, run:

```bash
npm run db:migrate
```

This applies the database migrations included in the repository to the configured PostgreSQL database.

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
| API | TypeScript | Node.js 22 · Express 4 | HTTP / JSON |
| Validation | TypeScript | Zod | API validation |
| Database | SQL | PostgreSQL 15 · Drizzle | SQL |
| Core | C# | .NET | Core/application boundary |
| CLI | TypeScript | Node.js | Terminal / API |
| Updates | TypeScript · shell | Node.js · Git | SHA-256 · Ed25519 |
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
