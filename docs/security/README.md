# Security

Cloud107 security behavior is implemented across authentication, request handling, API boundaries, update verification, and secret configuration.

This page documents security controls that are present in the repository. A configuration field or planned component is not treated as an enforced control.

## Guide

### 1. Security architecture

<table>
<tr>
<td colspan="4" align="center"><strong>CLOUD107 SECURITY BOUNDARIES</strong></td>
</tr>
<tr>
<td align="center"><strong>USER / CLIENT</strong><br><sub>(HTTP · user input)</sub></td>
<td align="center"><strong>HTTP BOUNDARY</strong><br><sub>(Helmet · CORS · JSON · RFCs)</sub></td>
<td align="center"><strong>API BOUNDARY</strong><br><sub>(TypeScript · Node.js · Express)</sub></td>
<td align="center"><strong>EXTERNAL RESOURCES</strong><br><sub>(Providers · Nodes · Workloads)</sub></td>
</tr>
<tr>
<td colspan="4" align="center">↓</td>
</tr>
<tr>
<td align="center"><strong>REQUEST CONTEXT</strong><br><sub>(Correlation ID · Request ID · logging)</sub></td>
<td align="center"><strong>ERROR HANDLING</strong><br><sub>(HTTP status · API errors)</sub></td>
<td align="center"><strong>AUTH / AUTHZ</strong><br><sub>(Implemented controls only)</sub></td>
<td align="center"><strong>SECRETS</strong><br><sub>(Environment configuration)</sub></td>
</tr>
<tr>
<td colspan="4" align="center">↓</td>
</tr>
<tr>
<td colspan="4" align="center"><strong>UPDATE TRUST BOUNDARY</strong><br><sub>(Git · provenance · Ed25519 · RFC 8032 · SHA-256 · FIPS 180-4 · compatibility · validation · health · rollback)</sub></td>
</tr>
</table>

**Note:** Security controls are applied at request, API, update, and configuration boundaries. External providers, connected nodes, workloads, update artifacts, and user input remain separate trust boundaries.

**Reference:** [Architecture](../architecture/) · [OWASP](https://owasp.org/www-project-web-security-testing-guide/)

### 2. HTTP request boundary

```text
HTTP request
    │
    ▼
Request context
    │
    ├── correlation ID
    ├── request ID
    ├── start time
    ├── client IP
    └── user-agent
    │
    ▼
HTTP middleware
    │
    ├── Helmet
    ├── CORS
    ├── compression
    └── JSON parsing
    │
    ▼
API routes
```

Cloud107 accepts an incoming `X-Correlation-ID` only when it matches a bounded safe character set; invalid values are replaced with a generated ID. It generates a separate request ID for each request.

Responses include:

```text
X-Correlation-ID
X-Request-ID
```

**Note:** Correlation information is also used by request logging so related request activity can be traced.

**Reference:** [Express middleware](https://expressjs.com/en/guide/using-middleware.html) · [MDN HTTP headers](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers)

### 3. HTTP security middleware

```text
HTTP request
     │
     ▼
Helmet
     │
     ├── security headers
     │
     ▼
CORS
     │
     ▼
Compression
     │
     ▼
JSON parsing
     │
     ▼
API
```

The API application currently applies:

- Helmet
- CORS
- response compression
- JSON request parsing
- centralized error handling

Production responses now use an explicit Content Security Policy with same-origin defaults, no objects, no framing, and allowlisted Firebase/Google authentication endpoints. The Vite development server binds to loopback by default and uses exact allowed hostnames. COEP remains disabled deliberately for Firebase popup compatibility; COOP uses same-origin-allow-popups.

**Reference:** [Helmet](https://helmetjs.github.io/) · [Express](https://expressjs.com/en/guide/using-middleware.html) · [CORS — MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS)

### 4. API error handling

```text
API operation
     │
     ├── known ApiError
     │       │
     │       ▼
     │   status / code / message / details
     │
     └── unhandled error
             │
             ▼
         logged system error
```

**Note:** The error path uses the request context so operational logs can be correlated with the originating request.

**Expected result:** Known API errors return their configured status and error information; unhandled errors follow the system error path.

**Reference:** [Express error handling](https://expressjs.com/en/guide/error-handling.html)

### 5. Authentication and authorization

```text
Client
  │
  ▼
API boundary
  │
  ├── authentication
  └── authorization
          │
          ▼
    protected operation
```

Browser users authenticate with Firebase Authentication. The API validates Firebase ID-token signature and claims against Google's published Secure Token certificates, including the project audience, issuer, subject, expiry, issue time, and authentication time.

The API applies verified authentication middleware to protected v1 route groups. Only health and Firebase client configuration are intentionally public bootstrap endpoints. Workload and execution repositories also apply user ownership predicates; a valid identity alone does not grant access to another user's records.

Unsigned development tokens, client-generated local operator tokens, and simulated WebAuthn tokens are rejected. The UI no longer automatically creates a local administrator identity after sign-out.

**Important:** This repository currently uses a Node.js Crypto-based verifier against Google's published Secure Token certificates to avoid requiring a service-account private key for basic self-hosted verification. It validates RS256 signature, issuer, audience, subject, exp, iat, auth_time, and a maximum one-hour token lifetime. It does not check token revocation or disabled-user status. Deployments that require immediate revocation must use Firebase Admin SDK verifyIdToken(token, true) with Application Default Credentials or another supported server identity.

**Reference:** [Firebase ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Node.js Crypto](https://nodejs.org/api/crypto.html) · [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) · [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

### 6. Secret configuration

```text
Secret
  │
  ▼
Environment configuration
  │
  ▼
Cloud107 process
  │
  └── source repository does not contain the real value
```

Examples include:

- database passwords
- `C107_PLANNER_SHARED_SECRET` for the private API-to-planner channel
- Firebase project configuration
- provider API keys
- `C107_UPDATE_ED25519_PUBLIC_KEY` and `C107_UPDATE_KEY_ID` (public verification configuration only)

**Note:** Do not place real credentials, signing keys, API keys, or production secrets in the repository.

**Reference:** [Node.js environment variables](https://nodejs.org/api/environment_variables.html) · [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)

### 7. Update trust boundary

```text
Update source
     │
     ▼
Provenance
     │
     ▼
Ed25519 signature
     │
     ▼
SHA-256 artifact
     │
     ▼
Compatibility
     │
     ▼
Checkpoint
     │
     ▼
Validation
     │
     ▼
Health
     │
     ▼
Activation
     │
     └── failure → rollback
```

**Command**

```bash
npm run c107:update
```

**Note:** The C# updater verifies a canonicalized release manifest using Ed25519 (NSec.Cryptography), checks each artifact's declared size and SHA-256 digest, constrains staged paths to the staging root, and uses same-volume directory replacement for activation. A missing or invalid trusted public key fails verification. The signing private key must remain outside the runtime.

**Expected result:** An update that fails its configured verification or validation stages does not proceed as a successful activation.

**Reference:** [Updates](../updates/) · [The Update Framework](https://theupdateframework.io/) · [Ed25519 — RFC 8032](https://www.rfc-editor.org/rfc/rfc8032) · [SHA-2 — FIPS 180-4](https://csrc.nist.gov/pubs/fips/180-4/upd1/final)

### 8. Trust boundaries

```text
Cloud107
   │
   ├── User input
   ├── External providers
   ├── Connected nodes
   ├── Workloads
   └── Update artifacts
        │
        ▼
Separate trust boundaries
```

**Note:** External providers, connected nodes, workloads, update artifacts, and user input should be treated as separate trust boundaries.

**Expected result:** Security claims remain tied to the specific boundary and implemented control rather than to a general security label.

**Reference:** [Architecture](../architecture/) · [Operations](../operations/)

## Implementation and standards map

| Type | Current example |
|---|---|
| Language / runtime | TypeScript / Node.js / Express |
| Middleware | Helmet / CORS |
| Cryptography | Ed25519 / SHA-256 |
| Configuration | Environment variables |
| Protocol / interface | HTTP |
| Standards / specifications | RFCs and NIST publications where directly applicable |

**Note:** Standards and technologies are listed at the boundary where they are used. A library, configuration field, or interface does not by itself establish an enforced security control.


### 9. Local workload process boundary

The local Unix provider does not advertise unrestricted native shell execution. Requests using the legacy `process.execute` capability are rejected.

Staged workload binaries are launched as child processes on the host. Their environment is explicitly constructed from a minimal baseline instead of inheriting the Cloud107 server environment. This is an environment-propagation control, **not** process isolation.

The local provider does not currently demonstrate per-workload user identity, filesystem isolation, network isolation, syscall filtering, or resource-control enforcement. The Unix executor rejects CPU and memory limit requests it cannot enforce. Direct local workload execution is disabled by default and requires the explicit `C107_ALLOW_UNSANDBOXED_LOCAL_WORKLOADS=true` operator opt-in. This is a risk acceptance switch, not a sandbox. Do not enable it for untrusted workloads.


### 10. Workspace Runtime policy enforcement

The Workspace Runtime policy engine currently enforces application allow/deny rules only. An empty allowlist denies all application launches; it no longer disables the allowlist. It rejects CPU, RAM, and idle-time policy keys because those controls are not backed by operating-system enforcement in this runtime. Unknown actions fail closed.

The desktop agent and Workspace Runtime require configured credentials, WSS for non-loopback endpoints, and HMAC-authenticated inbound control messages. The corresponding server-side WebSocket endpoint and HMAC-signing implementation are not present in this repository snapshot. Do not enable remote agent control in production until that server counterpart exists and passes integration tests.


## API and cost controls

- API requests are rate-limited per client IP in each Node process; health checks are exempt. Deployments behind a proxy must configure trusted proxy handling deliberately before relying on client-IP limits.
- CORS uses an explicit C107_ALLOWED_ORIGINS allowlist (falling back to APP_URL), and production responses receive a restrictive Content Security Policy.
- Production error responses do not expose stack traces, SQL messages, filesystem paths, or internal exception details. Request IDs and validated correlation IDs are returned for diagnostics.
- AI requests require positive provider input/output rates. Missing or zero rates disable the provider rather than treating requests as free.
- AI budgets are reserved synchronously before each provider attempt to prevent concurrent preflight races within one process. Failed attempts retain their conservative estimate. The ledger is process-local and must be replaced with a transactional shared ledger before horizontal scaling.


### 11. Database privilege separation

The local Compose and Kubernetes deployment paths bootstrap three separate PostgreSQL roles: administrator, migration, and application. The administrator credential is used only by the bootstrap step; Drizzle migrations use cloud107_migrator; the API uses cloud107_app. The application role receives table DML and sequence usage grants, but not schema ownership or superuser privileges. Existing schema objects are transferred to the migration role during idempotent bootstrap.

This bootstrap must be exercised against both a clean database volume and an existing database volume before calling the migration path production-ready. Keep the administrator password stable for an existing PostgreSQL data volume.
