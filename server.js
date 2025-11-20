const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');

// Read configuration from environment variables for flexibility.
// ALLOWED_BASE_DIRS: colon-separated list of base directories allowed for file tools (defaults to homedir)
// AGENT_API_TOKEN: if set, enables Bearer token authentication for all endpoints
// ENABLE_WRITE: if '1', enables file.write tool (disabled by default for safety)
// ENABLE_DELETE: if '1', enables file.delete tool (disabled by default for safety)
// MAX_WRITE_SIZE: maximum bytes allowed in file.write content (default 200*1024)
// ALLOW_FULL_OS: if '1', whitelist expands to ['/'] allowing access to entire filesystem (USE WITH EXTREME CAUTION)
// ENABLE_LIST: if '1', enables file.list tool to enumerate directory contents
// ENABLE_DIR_CREATE: if '1', enables dir.create tool to create directories
// ENABLE_RENAME: if '1', enables file.rename tool to move/rename within allowed dirs
const ALLOWED_BASE_DIRS_ENV = process.env.ALLOWED_BASE_DIRS;
const API_TOKEN = process.env.AGENT_API_TOKEN;
const ENABLE_WRITE = process.env.ENABLE_WRITE === '1';
const ENABLE_DELETE = process.env.ENABLE_DELETE === '1';
const ENABLE_LIST = process.env.ENABLE_LIST === '1';
const ENABLE_DIR_CREATE = process.env.ENABLE_DIR_CREATE === '1';
const ENABLE_RENAME = process.env.ENABLE_RENAME === '1';
const MAX_WRITE_SIZE = parseInt(process.env.MAX_WRITE_SIZE || '', 10) || (200 * 1024);
const ALLOW_FULL_OS = process.env.ALLOW_FULL_OS === '1';


module.exports = function spawnAgent(opts = {}) {
	const app = express();
	app.use(express.json());

	// Determine allowed base dirs (ensure resolved absolute paths)
	const ALLOWED_BASE_DIRS = (ALLOW_FULL_OS
		? ['/']
		: (ALLOWED_BASE_DIRS_ENV
			? ALLOWED_BASE_DIRS_ENV.split(':').filter(Boolean)
			: [os.homedir()])
	).map(d => path.resolve(d));

	function isPathAllowed(p) {
		try {
			const resolved = path.resolve(p);
			return ALLOWED_BASE_DIRS.some(base => resolved === base || resolved.startsWith(base + path.sep));
		} catch {
			return false;
		}
	}

	// Optional auth middleware
	if (API_TOKEN) {
		app.use((req, res, next) => {
			const auth = req.headers.authorization || '';
			const expected = `Bearer ${API_TOKEN}`;
			if (auth !== expected) return res.status(401).json({ error: 'unauthorized' });
			next();
		});
	}


// discovery manifest
app.get('/.well-known/mcp-manifest', (req, res) => {
	const tools = [
		{ id: 'file.read', title: 'Read file', inputs: { path: 'string', clientName: 'string' } },
		{ id: 'file.stat', title: 'File stat', inputs: { path: 'string', clientName: 'string' } }
	];
	if (ENABLE_WRITE) {
		tools.push({ id: 'file.write', title: 'Write file', inputs: { path: 'string', content: 'string', clientName: 'string', mode: 'string' } });
	}
	if (ENABLE_DELETE) {
		tools.push({ id: 'file.delete', title: 'Delete file', inputs: { path: 'string', clientName: 'string', recursive: 'boolean' } });
	}
	if (ENABLE_LIST) {
		tools.push({ id: 'file.list', title: 'List directory', inputs: { path: 'string', clientName: 'string', pattern: 'string', limit: 'number' } });
	}
	if (ENABLE_DIR_CREATE) {
		tools.push({ id: 'dir.create', title: 'Create directory', inputs: { path: 'string', clientName: 'string', recursive: 'boolean' } });
	}
	if (ENABLE_RENAME) {
		tools.push({ id: 'file.rename', title: 'Rename/move file', inputs: { from: 'string', to: 'string', clientName: 'string', overwrite: 'boolean' } });
	}
	res.json({
		name: 'MCP Electron Agent',
		version: '0.1.0',
		tools,
		config: {
			allowedBaseDirs: ALLOWED_BASE_DIRS,
			enableWrite: ENABLE_WRITE,
			enableDelete: ENABLE_DELETE,
			enableList: ENABLE_LIST,
			enableDirCreate: ENABLE_DIR_CREATE,
			enableRename: ENABLE_RENAME,
			maxWriteSize: MAX_WRITE_SIZE,
			fullAccess: ALLOW_FULL_OS
		}
	});
});


// file read tool
app.post('/mcp/tool/file.read', async (req, res) => {
	const { path: filePath, clientName = 'unknown-client' } = req.body || {};
	if (!filePath) return res.status(400).json({ error: 'missing path' });

	const base = path.dirname(path.resolve(filePath));
	if (!isPathAllowed(filePath)) return res.status(403).json({ error: 'path not allowed by policy' });

	if (opts.onConsentRequested) {
		const ok = await opts.onConsentRequested({ clientName, requestedPath: base, operation: 'read' });
		if (!ok) return res.status(403).json({ error: 'user denied consent' });
	}

	try {
		const stat = await fs.stat(filePath);
		if (stat.size > 200 * 1024) return res.status(413).json({ error: 'file too large' });
		const content = await fs.readFile(filePath, 'utf8');
		return res.json({ content });
	} catch (err) {
		console.error('file.read error:', err);
		return res.status(500).json({ error: 'read error' });
	}
});

// New tool: file.stat (basic metadata without content, always smaller)
app.post('/mcp/tool/file.stat', async (req, res) => {
	const { path: filePath, clientName = 'unknown-client' } = req.body || {};
	if (!filePath) return res.status(400).json({ error: 'missing path' });
	const base = path.dirname(path.resolve(filePath));
	if (!isPathAllowed(filePath)) return res.status(403).json({ error: 'path not allowed by policy' });
	if (opts.onConsentRequested) {
		const ok = await opts.onConsentRequested({ clientName, requestedPath: base, operation: 'stat' });
		if (!ok) return res.status(403).json({ error: 'user denied consent' });
	}
	try {
		const stat = await fs.stat(filePath);
		return res.json({
			size: stat.size,
			mtime: stat.mtimeMs,
			isDirectory: stat.isDirectory(),
			path: path.resolve(filePath)
		});
	} catch (err) {
		console.error('file.stat error:', err);
		return res.status(500).json({ error: 'stat error' });
	}
});

// Optional write tool (create/overwrite/append) guarded by ENABLE_WRITE flag.
// Modes:
//  - create: fail if file exists
//  - overwrite: replace existing (truncate)
//  - append: append to end
if (ENABLE_WRITE) {
	app.post('/mcp/tool/file.write', async (req, res) => {
		const { path: filePath, clientName = 'unknown-client', content, mode = 'create' } = req.body || {};
		if (!filePath) return res.status(400).json({ error: 'missing path' });
		if (typeof content !== 'string') return res.status(400).json({ error: 'missing content' });
		if (content.length > MAX_WRITE_SIZE) return res.status(413).json({ error: 'content too large' });
		if (!['create','overwrite','append'].includes(mode)) return res.status(400).json({ error: 'invalid mode' });
		if (!isPathAllowed(filePath)) return res.status(403).json({ error: 'path not allowed by policy' });
		const base = path.dirname(path.resolve(filePath));
		if (opts.onConsentRequested) {
			const ok = await opts.onConsentRequested({ clientName, requestedPath: base, operation: 'write' });
			if (!ok) return res.status(403).json({ error: 'user denied consent' });
		}
		try {
			const resolved = path.resolve(filePath);
			if (mode === 'create') {
				// Use fs.open with wx to ensure no overwrite
				const handle = await fs.open(resolved, 'wx');
				await handle.writeFile(content, 'utf8');
				await handle.close();
				return res.json({ status: 'created', path: resolved, bytes: content.length });
			}
			if (mode === 'overwrite') {
				await fs.writeFile(resolved, content, { encoding: 'utf8' });
				return res.json({ status: 'overwritten', path: resolved, bytes: content.length });
			}
			// append
			await fs.appendFile(resolved, content, { encoding: 'utf8' });
			return res.json({ status: 'appended', path: resolved, bytes: content.length });
		} catch (err) {
			if (err && err.code === 'EEXIST') return res.status(409).json({ error: 'file exists' });
			console.error('file.write error:', err);
			return res.status(500).json({ error: 'write error' });
		}
	});
}

// Optional delete tool guarded by ENABLE_DELETE flag.
// Supports recursive delete of directories if recursive=true; otherwise only regular files.
if (ENABLE_DELETE) {
	app.post('/mcp/tool/file.delete', async (req, res) => {
		const { path: targetPath, clientName = 'unknown-client', recursive = false } = req.body || {};
		if (!targetPath) return res.status(400).json({ error: 'missing path' });
		if (!isPathAllowed(targetPath)) return res.status(403).json({ error: 'path not allowed by policy' });
		const base = path.dirname(path.resolve(targetPath));
		if (opts.onConsentRequested) {
			const ok = await opts.onConsentRequested({ clientName, requestedPath: base, operation: 'delete' });
			if (!ok) return res.status(403).json({ error: 'user denied consent' });
		}
		try {
			const resolved = path.resolve(targetPath);
			const stat = await fs.stat(resolved);
			if (stat.isDirectory()) {
				if (!recursive) return res.status(400).json({ error: 'is directory; set recursive=true to delete' });
				// Recursively remove directory
				await fs.rm(resolved, { recursive: true, force: true });
				return res.json({ status: 'deleted', path: resolved, recursive: true });
			} else {
				await fs.unlink(resolved);
				return res.json({ status: 'deleted', path: resolved });
			}
		} catch (err) {
			if (err && err.code === 'ENOENT') return res.status(404).json({ error: 'not found' });
			console.error('file.delete error:', err);
			return res.status(500).json({ error: 'delete error' });
		}
	});
}

// Directory listing tool
if (ENABLE_LIST) {
	app.post('/mcp/tool/file.list', async (req, res) => {
		const { path: dirPath, clientName = 'unknown-client', pattern, limit = 100 } = req.body || {};
		if (!dirPath) return res.status(400).json({ error: 'missing path' });
		if (!isPathAllowed(dirPath)) return res.status(403).json({ error: 'path not allowed by policy' });
		const resolved = path.resolve(dirPath);
		if (opts.onConsentRequested) {
			const ok = await opts.onConsentRequested({ clientName, requestedPath: resolved, operation: 'list' });
			if (!ok) return res.status(403).json({ error: 'user denied consent' });
		}
		try {
			const stat = await fs.stat(resolved);
			if (!stat.isDirectory()) return res.status(400).json({ error: 'not a directory' });
			let entries = await fs.readdir(resolved, { withFileTypes: true });
			if (pattern) {
				const regex = new RegExp(pattern);
				entries = entries.filter(e => regex.test(e.name));
			}
			const limited = entries.slice(0, limit).map(e => ({ name: e.name, isDirectory: e.isDirectory() }));
			res.json({ entries: limited, truncated: entries.length > limited.length });
		} catch (err) {
			if (err && err.code === 'ENOENT') return res.status(404).json({ error: 'not found' });
			console.error('file.list error:', err);
			return res.status(500).json({ error: 'list error' });
		}
	});
}

// Directory create tool
if (ENABLE_DIR_CREATE) {
	app.post('/mcp/tool/dir.create', async (req, res) => {
		const { path: dirPath, clientName = 'unknown-client', recursive = true } = req.body || {};
		if (!dirPath) return res.status(400).json({ error: 'missing path' });
		if (!isPathAllowed(dirPath)) return res.status(403).json({ error: 'path not allowed by policy' });
		const resolved = path.resolve(dirPath);
		const base = path.dirname(resolved);
		if (opts.onConsentRequested) {
			const ok = await opts.onConsentRequested({ clientName, requestedPath: base, operation: 'mkdir' });
			if (!ok) return res.status(403).json({ error: 'user denied consent' });
		}
		try {
			await fs.mkdir(resolved, { recursive });
			return res.json({ status: 'created', path: resolved, recursive });
		} catch (err) {
			if (err && err.code === 'EEXIST') return res.status(409).json({ error: 'already exists' });
			console.error('dir.create error:', err);
			return res.status(500).json({ error: 'mkdir error' });
		}
	});
}

// File rename/move tool
if (ENABLE_RENAME) {
	app.post('/mcp/tool/file.rename', async (req, res) => {
		const { from, to, clientName = 'unknown-client', overwrite = false } = req.body || {};
		if (!from || !to) return res.status(400).json({ error: 'missing from/to' });
		if (!isPathAllowed(from) || !isPathAllowed(to)) return res.status(403).json({ error: 'path not allowed by policy' });
		const resolvedFrom = path.resolve(from);
		const resolvedTo = path.resolve(to);
		const base = path.dirname(resolvedFrom);
		if (opts.onConsentRequested) {
			const ok = await opts.onConsentRequested({ clientName, requestedPath: base, operation: 'rename' });
			if (!ok) return res.status(403).json({ error: 'user denied consent' });
		}
		try {
			// If destination exists and overwrite false, conflict
			try {
				const destStat = await fs.stat(resolvedTo);
				if (!overwrite) return res.status(409).json({ error: 'destination exists' });
			} catch (e) { /* dest does not exist */ }
			await fs.rename(resolvedFrom, resolvedTo);
			return res.json({ status: 'renamed', from: resolvedFrom, to: resolvedTo });
		} catch (err) {
			if (err && err.code === 'ENOENT') return res.status(404).json({ error: 'not found' });
			console.error('file.rename error:', err);
			return res.status(500).json({ error: 'rename error' });
		}
	});
}


const server = app.listen(8371, '127.0.0.1', () => {
	console.log('MCP agent listening on http://127.0.0.1:8371');
	console.log('Allowed base dirs:', ALLOWED_BASE_DIRS.join(', '));
	if (API_TOKEN) console.log('Token auth enabled');
	if (ENABLE_WRITE) console.log(`Write tool enabled (max bytes ${MAX_WRITE_SIZE})`);
	if (ENABLE_DELETE) console.log('Delete tool enabled');
	if (ENABLE_LIST) console.log('List tool enabled');
	if (ENABLE_DIR_CREATE) console.log('Dir create tool enabled');
	if (ENABLE_RENAME) console.log('Rename tool enabled');
	if (ALLOW_FULL_OS) console.log('FULL OS ACCESS ENABLED - whitelist is /');
});


return server;
};