# MCP Electron Agent

A minimal Electron desktop application embedding a local HTTP server that exposes a small Model Context Protocol (MCP)-style manifest and tooling for file operations with interactive user consent.

## Features
- Electron shell with hardened defaults (GPU + hardware acceleration disabled, contextIsolation enabled).
- Local Express server on `http://127.0.0.1:8371`.
- MCP discovery manifest at `/.well-known/mcp-manifest`.
- Tools:
  - `file.read`: Return file contents (<=200 KB) after whitelist & consent.
  - `file.stat`: Return metadata (size, mtime, isDirectory) after whitelist & consent.
- Per-directory consent decisions persisted via `electron-store` (Allow always / Deny).
- Configurable allowed base directories.
- Optional Bearer token authentication.

## Getting Started
```bash
npm install
npm run dev
```
The main window appears; a tray icon will be created if `icon.png` is present and valid.

## Configuration (Environment Variables)
| Variable | Purpose | Example |
|----------|---------|---------|
| `ALLOWED_BASE_DIRS` | Colon-separated list of directories allowed for file tools (defaults to homedir). | `ALLOWED_BASE_DIRS=/home/user:/projects/workspace` |
| `AGENT_API_TOKEN` | If set, all endpoints require `Authorization: Bearer <token>`. | `AGENT_API_TOKEN=secret123` |
| `NODE_ENV` | Controls dev/prod behaviors (currently used only for startup script). | `NODE_ENV=development` |

Run with custom whitelist + token:
```bash
ALLOWED_BASE_DIRS="$HOME:/tmp" AGENT_API_TOKEN="secret123" npm run dev
```

## Endpoints
- `GET /.well-known/mcp-manifest` → Manifest (lists tools & allowed directories).
- `POST /mcp/tool/file.read` JSON: `{ path, clientName }` → `{ content }`.
- `POST /mcp/tool/file.stat` JSON: `{ path, clientName }` → `{ size, mtime, isDirectory, path }`.

## Consent Flow
1. Client requests tool.
2. Server validates path is under an allowed base dir.
3. Electron dialog prompts (Unless a persisted decision exists).
4. Decision cached (Allow always / Deny) for future requests.

## Security Notes
- `nodeIntegration` disabled; use `preload.js` for controlled exposure.
- `contextIsolation` enabled to reduce prototype pollution risk.
- Optional token authentication prevents unauthorized local clients.
- Whitelist restricts file traversal outside specified directories.

## Testing
Manual:
```bash
curl -s http://127.0.0.1:8371/.well-known/mcp-manifest | jq
curl -s -X POST http://127.0.0.1:8371/mcp/tool/file.stat \
  -H 'Content-Type: application/json' \
  -d '{"path":"'$HOME'/.bashrc","clientName":"TestClient"}'
```
First access will show a consent dialog.

Token-enabled test:
```bash
export AGENT_API_TOKEN=secret123
npm run dev &
# In another terminal
curl -s -H 'Authorization: Bearer secret123' http://127.0.0.1:8371/.well-known/mcp-manifest | jq
```

## Roadmap / Suggested Improvements
- Add revocation / consent management UI (list & clear decisions).
- Implement streaming/chunking for large files instead of size cap.
- Add more tools (directory list, search, write with safeguards).
- Integrate structured logging & log viewer in renderer.
- Optional TLS (self-signed or user-provided cert) for encryption.
- IPC channel for real-time status updates.
- Convert codebase to TypeScript for better maintainability.
- Automated testing harness (Jest + Playwright for UI consent flow).
- Packaging/build via `electron-builder` or `electron-forge`.

## Troubleshooting
| Symptom | Cause | Fix |
|---------|-------|-----|
| libva error line | Video acceleration probing | Acceptable; or install VA-API drivers / remove GPU disable if fixed |
| 403 path not allowed | Outside whitelist | Adjust `ALLOWED_BASE_DIRS` env var |
| 401 unauthorized | Token enabled | Include `Authorization: Bearer <token>` header |
| Dialog repeats | Chose Allow once | Choose Allow always to persist |
| Tray warnings | Missing/invalid `icon.png` | Add a valid PNG (64x64 recommended) |

## License
Internal / Unspecified. Add a license file if distributing.

---
Generated improvement pass: security hardening, config, token auth, second tool, README. Future enhancements listed above.
