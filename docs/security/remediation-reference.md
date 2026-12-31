# Security remediation and implementation references

This document maps Cloud107 controls to the language, framework, SDK, and platform documentation used as the engineering baseline. It distinguishes implemented changes from work that still requires a server-side counterpart or runtime verification.

## Identity and API boundary

| Stack | Implementation reference | Official documentation |
|---|---|---|
| Firebase Authentication | Verify Firebase ID-token signature and claims; use Firebase-issued tokens in the browser | [Firebase: Verify ID tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens), [Google sign-in for Web](https://firebase.google.com/docs/auth/web/google-signin) |
| Firebase Admin SDK | Preferred server-side verification and revocation checks when ADC/service identity is available | [Firebase Admin SDK: Manage sessions](https://firebase.google.com/docs/auth/admin/manage-sessions) |
| Node.js cryptography | RSA-SHA256 verification, fixed-time secret comparison, secure random values | [Node.js Crypto](https://nodejs.org/api/crypto.html) |
| Express | Mount-level authentication middleware and route-level authorization | [Express middleware](https://expressjs.com/en/guide/using-middleware.html), [Express error handling](https://expressjs.com/en/guide/error-handling.html) |
| Zod | Validate untrusted route and environment inputs | [Zod documentation](https://zod.dev/) |
| Drizzle ORM | Parameterized queries and ownership predicates | [Drizzle ORM](https://orm.drizzle.team/docs/overview) |
| PostgreSQL | Separate administrator, migration, and application roles; least-privilege grants and default privileges | [CREATE ROLE](https://www.postgresql.org/docs/current/sql-createrole.html), [GRANT](https://www.postgresql.org/docs/current/sql-grant.html), [ALTER DEFAULT PRIVILEGES](https://www.postgresql.org/docs/current/sql-alterdefaultprivileges.html) |

**Control rule:** /api/v1/health and /api/v1/workspace-auth/config are bootstrap endpoints. Other /api/v1 route groups are behind verified Firebase authentication. Authentication alone does not grant cross-user access; repositories must also enforce ownership. The current self-hosted verifier validates Google's RS256 signature, issuer, audience, expiry, issue time, auth time, and one-hour token lifetime using Google's published certificates. It does not perform token-revocation or disabled-user checks. Deployments requiring immediate revocation must use Firebase Admin SDK verifyIdToken(token, true) with Application Default Credentials or another supported server identity.

## Python agents and workspace runtime

| Stack | Implementation reference | Official documentation |
|---|---|---|
| Python subprocess | Use argument arrays and shell=False; do not interpolate untrusted input into a shell | [Python subprocess](https://docs.python.org/3/library/subprocess.html) |
| PowerShell | Use parameterized script files/arguments and avoid expanding untrusted values inside command strings | [PowerShell quoting rules](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_quoting_rules), [PowerShell language parsing](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_parsing) |
| Python filesystem | Resolve paths against an explicit workspace root and enforce containment | [Python pathlib](https://docs.python.org/3/library/pathlib.html), [Python os.path](https://docs.python.org/3/library/os.path.html) |
| Python HMAC | Authenticate control messages with HMAC-SHA256 and constant-time comparison | [Python hmac](https://docs.python.org/3/library/hmac.html) |
| WebSockets | TLS for remote connections, explicit connection limits and bounded messages | [websockets asyncio client](https://websockets.readthedocs.io/en/stable/reference/asyncio/client.html) |
| Pydantic Settings | Load explicit runtime configuration from environment | [Pydantic Settings](https://docs.pydantic.dev/latest/concepts/pydantic_settings/) |

**Control rule:** Desktop-agent and workspace-runtime command handlers reject missing credentials and unsigned control messages. Their matching server-side WebSocket authentication and HMAC-signing endpoint is not present in this repository snapshot. Until that counterpart is implemented and tested, these agent channels must be treated as unavailable for production control.

## C# planner and updater

| Stack | Implementation reference | Official documentation |
|---|---|---|
| .NET 10 LTS / ASP.NET Core | Loopback-first planner host, authenticated middleware, health endpoint | [ASP.NET Core middleware](https://learn.microsoft.com/aspnet/core/fundamentals/middleware/), [.NET 10 LTS](https://learn.microsoft.com/dotnet/core/whats-new/dotnet-10/overview) |
| NSec.Cryptography | Ed25519 verification over canonical manifest bytes | [NSec installation](https://nsec.rocks/docs/install), [NSec API](https://nsec.rocks/docs/api/) |
| .NET cryptography | Fixed-time signature comparison and cryptographic exception handling | [Cryptographic signatures in .NET](https://learn.microsoft.com/dotnet/standard/security/cryptographic-signatures) |
| .NET filesystem | Contained staging paths and same-volume directory activation | [System.IO](https://learn.microsoft.com/dotnet/api/system.io) |

The updater project targets .NET 10 LTS and uses NSec.Cryptography 25.4.0, the package line compatible with .NET 10 LTS. The default public key is intentionally empty: update verification fails unless a valid Ed25519 SubjectPublicKeyInfo public key and matching key ID are configured. No placeholder key is trusted.

Required updater configuration:

- C107_UPDATE_ED25519_PUBLIC_KEY: Base64-encoded DER SubjectPublicKeyInfo (PKIX) Ed25519 public key.
- C107_UPDATE_KEY_ID: exact key identifier expected in signed release manifests.

Never place the signing private key in Cloud107 runtime configuration or the source repository.

## Containers, orchestration and CI

| Stack | Security baseline | Official documentation |
|---|---|---|
| Docker | Multi-stage builds, minimal runtime images, non-root execution | [Docker build best practices](https://docs.docker.com/build/building/best-practices/), [Multi-stage builds](https://docs.docker.com/build/building/multi-stage/) |
| Docker Compose | Isolated planner network, service health dependencies, explicit configuration | [Compose networking](https://docs.docker.com/compose/how-tos/networking/), [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/) |
| Vite | Loopback-first development server and exact allowed-host list; never enable unrestricted allowedHosts | [Vite server options](https://vite.dev/config/server-options.html) |
| Kubernetes | Non-root pods, least privilege, resource limits, network policy | [Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/), [Network Policies](https://kubernetes.io/docs/concepts/services-networking/network-policies/) |
| Terraform | Least-privilege IAM, narrow ingress, protected state and plan/apply separation | [Terraform language](https://developer.hashicorp.com/terraform/language), [Terraform sensitive variables](https://developer.hashicorp.com/terraform/language/manage-sensitive-data) |
| Packer / WinRM | Encrypted management transport and least-privilege build credentials | [Packer documentation](https://developer.hashicorp.com/packer/docs), [WinRM communicator](https://developer.hashicorp.com/packer/docs/communicators/winrm) |
| GitHub Actions | Least-privilege workflow permissions, immutable action references, untrusted-input isolation | [GitHub Actions security hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions) |

## Verification status

Code changes are not considered complete merely because they were committed. The required checks are:

1. TypeScript type-check, lint, formatting, unit tests, and production build.
2. .NET planner tests and updater project build.
3. Python agent/runtime tests on supported Windows and Linux environments.
4. Docker Compose configuration validation and a clean build/start/health test.
5. Security regression tests for token forgery, expiry, owner isolation, traversal, command injection, invalid signatures, and rollback.
6. Kubernetes manifest validation and deployment tests before describing Kubernetes as a supported deployment target.

A server-side WebSocket control endpoint, full agent identity issuance/revocation, and per-node ownership model remain explicit integration requirements.


## Explicit operational limitations

- Firebase ID-token verification in this branch is a self-hosted RS256 verifier using Google Secure Token certificates. It does not check token revocation or disabled-user status. Use Firebase Admin SDK verification with revocation checking when a secure server identity is available.
- The Python desktop-agent and workspace-runtime clients fail closed when credentials or secure transport are missing. The corresponding authenticated server-side WebSocket endpoint and agent-token issuance/revocation service are not implemented in this repository; keep remote agent control disabled until that integration is delivered and tested. Node inventory/registration, node-targeted workload inspection/log retrieval, deployment, and capability invocation therefore return HTTP 501. Planning does not imply remote execution.
- The in-memory API rate limiter and AI budget ledger protect a single Node process only. Horizontal scaling requires shared enforcement.
- Kubernetes manifests are not production-certified; cluster-specific image digests, ingress TLS, secret encryption, backup/restore, CNI policy enforcement, and rollout/rollback tests remain mandatory.


## Cloud provider and streaming SDK references

The following are the official implementation references for future provider adapters and remote graphics/data-plane work. They are **reference targets, not claims that these provider integrations are implemented in this repository**.

| Provider / subsystem | SDK or specification | Engineering use |
|---|---|---|
| AWS | [AWS SDK for JavaScript v3](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/welcome.html), [Boto3](https://boto3.amazonaws.com/v1/documentation/api/latest/index.html), [AWS STS](https://docs.aws.amazon.com/STS/latest/APIReference/welcome.html) | Short-lived role credentials, resource provisioning, signed API requests, least-privilege IAM |
| Microsoft Azure | [Azure SDK for JavaScript](https://learn.microsoft.com/azure/developer/javascript/core/overview), [.NET Azure SDK](https://learn.microsoft.com/dotnet/azure/), [Azure Identity](https://learn.microsoft.com/dotnet/api/overview/azure/identity-readme) | Managed identity/workload identity, scoped resource clients, subscription and region boundaries |
| Google Cloud | [Node.js client libraries](https://cloud.google.com/nodejs/docs/reference), [Python client libraries](https://cloud.google.com/python/docs/reference), [.NET client libraries](https://cloud.google.com/dotnet/docs/reference), [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials) | ADC/workload identity, IAM-scoped service access, project and region isolation |
| Oracle Cloud Infrastructure | [OCI JavaScript SDK](https://docs.oracle.com/en-us/iaas/Content/API/SDKDocs/SDKforJavaScript.htm), [OCI Python SDK](https://docs.oracle.com/en-us/iaas/Content/API/SDKDocs/pythonsdk.htm), [OCI .NET SDK](https://docs.oracle.com/en-us/iaas/Content/API/SDKDocs/dotnetsdk.htm) | Resource clients, instance/resource principals, compartment and policy boundaries |
| Dell infrastructure | [Dell Developer Portal](https://developer.dell.com/), [DMTF Redfish](https://redfish.dmtf.org/) | Hardware inventory and management APIs; use Redfish schemas and authenticated HTTPS sessions |
| WebRTC streaming | [W3C WebRTC](https://www.w3.org/TR/webrtc/), [MDN WebRTC API](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API) | Encrypted media transport, ICE/STUN/TURN negotiation, adaptive streaming |
| WebSocket control | [RFC 6455](https://www.rfc-editor.org/rfc/rfc6455), [MDN WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API) | Authenticated control channels, bounded frames, origin checks, heartbeat and reconnect policy |

### Provider adapter security rules

1. Never ask normal users to paste long-lived cloud account keys into the browser. Prefer workload identity, managed identity, instance principals, or short-lived STS credentials.
2. Scope credentials to one provider account/project/subscription/compartment and the minimum resource actions required.
3. Keep provider credentials in the control plane or a dedicated secret store; never pass them into user workloads or desktop agents.
4. Enforce provider, region, account, resource-type, and network allowlists before provisioning.
5. Treat provider API responses, VM metadata, image references, and resource identifiers as untrusted input.
6. Record provisioning, credential issuance, resource deletion, and policy changes with a correlation ID and immutable audit metadata.
7. Keep provider-specific logic behind adapters; the Cloud107 scheduling model must not assume a single provider's resource schema.
8. Do not claim GPU scheduling, graphics streaming, or workload isolation until the provider adapter and data-plane implementation have integration and abuse-case tests.


**Runtime support decision:** .NET 8 reached end of support on November 10, 2026. Core107 and the C# updater now target .NET 10 LTS; keep the SDK/runtime images and CI on current 10.0 servicing releases. Microsoft lists .NET 10 LTS support through November 14, 2028. See the [official .NET support policy](https://dotnet.microsoft.com/en-us/platform/support/policy) and [Microsoft's .NET 8/9 end-of-support announcement](https://devblogs.microsoft.com/dotnet/dotnet-8-9-end-of-support/).
