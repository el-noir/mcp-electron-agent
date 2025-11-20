# MCP Electron Agent

A minimal Electron desktop application embedding a local HTTP server that exposes a small Model Context Protocol (MCP)-style manifest and tooling for file operations with interactive user consent.

## Features
- Electron shell with hardened defaults (GPU + hardware acceleration disabled, contextIsolation enabled).
- Local Express server on `http://127.0.0.1:8371`.
- MCP discovery manifest at `/.well-known/mcp-manifest`.
- Tools:
  - `file.read`: Return file contents (<=200 KB) after whitelist & consent.
  - `file.stat`: Return metadata (size, mtime, isDirectory) after whitelist & consent.
  - `file.write` (ENABLE_WRITE=1): Create / overwrite / append text files with size & consent controls.
  - `file.delete` (ENABLE_DELETE=1): Delete files (and optionally directories recursively) with consent.
- Per-directory & per-operation consent decisions (read/write/delete) persisted via `electron-store`.
- Configurable allowed base directories OR full OS access flag.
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
| `ALLOWED_BASE_DIRS` | Colon-separated whitelist (default homedir). Ignored if `ALLOW_FULL_OS=1`. | `ALLOWED_BASE_DIRS=/home/user:/projects/workspace` |
| `ALLOW_FULL_OS` | If `1`, whitelist becomes `/` (ENTIRE OS). Use only in trusted environments. | `ALLOW_FULL_OS=1` |
| `ENABLE_WRITE` | Enable `file.write` tool. | `ENABLE_WRITE=1` |
| `ENABLE_DELETE` | Enable `file.delete` tool. | `ENABLE_DELETE=1` |
| `MAX_WRITE_SIZE` | Max bytes for write content (default 204800). | `MAX_WRITE_SIZE=65536` |
| `AGENT_API_TOKEN` | Require `Authorization: Bearer <token>`. | `AGENT_API_TOKEN=secret123` |
| `AUTOCONSENT` | If `1`, bypass interactive consent (testing only). | `AUTOCONSENT=1` |
| `NODE_ENV` | Runtime mode (affects start script). | `NODE_ENV=development` |

Run with custom whitelist + token:
```bash
ALLOWED_BASE_DIRS="$HOME:/tmp" AGENT_API_TOKEN="secret123" npm run dev
```

Full OS access (DANGEROUS: grants read/write/delete across system):
```bash
ALLOW_FULL_OS=1 ENABLE_WRITE=1 ENABLE_DELETE=1 npm run dev
```

## Endpoints
- `GET /.well-known/mcp-manifest` → Manifest (tools + config flags).
- `POST /mcp/tool/file.read` JSON: `{ path, clientName }` → `{ content }`.
- `POST /mcp/tool/file.stat` JSON: `{ path, clientName }` → `{ size, mtime, isDirectory, path }`.
- `POST /mcp/tool/file.write` JSON: `{ path, content, clientName, mode }` → `{ status, path, bytes }`.
- `POST /mcp/tool/file.delete` JSON: `{ path, clientName, recursive? }` → `{ status, path, recursive? }`.

## Consent Flow
1. Client requests tool.
2. Server validates path (whitelist or full access flag).
3. Dialog shows buttons: Allow once / Always allow <operation> / Always allow read & write & delete / Deny.
4. Stored decision used for future operations (operation-specific or global).

## Security Notes
- `nodeIntegration` disabled; controlled API via preload.
- `contextIsolation` enabled.
- Token auth optional; recommended when enabling FULL OS access.
- Whitelist or full OS access flag governs scope; prefer whitelist for safety.
- AUTOCONSENT should never be enabled outside test automation.
- When enabling delete + full access, consider running inside a contained VM.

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
- Consent management UI (view/revoke decisions).
- Directory listing & search tools (with patterns + size limits).
- Incremental/chunked large file support.
- Structured logging & log viewer panel.
- Optional TLS termination.
- IPC streaming of tool events.
- TypeScript conversion.
- Automated tests (Jest for API, Playwright for dialog flow).
- Packaging via `electron-builder` or `electron-forge`.
- Backup/restore mechanism on overwrite/delete.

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
