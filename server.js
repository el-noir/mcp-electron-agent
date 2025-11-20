const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');

// Read configuration from environment variables for flexibility.
// ALLOWED_BASE_DIRS: colon-separated list of base directories allowed for file tools (defaults to homedir)
// AGENT_API_TOKEN: if set, enables Bearer token authentication for all endpoints
const ALLOWED_BASE_DIRS_ENV = process.env.ALLOWED_BASE_DIRS;
const API_TOKEN = process.env.AGENT_API_TOKEN;


module.exports = function spawnAgent(opts = {}) {
	const app = express();
	app.use(express.json());

	// Determine allowed base dirs (ensure resolved absolute paths)
	const ALLOWED_BASE_DIRS = (ALLOWED_BASE_DIRS_ENV
		? ALLOWED_BASE_DIRS_ENV.split(':').filter(Boolean)
		: [os.homedir()]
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
	res.json({
		name: 'MCP Electron Agent',
		version: '0.1.0',
		tools: [
			{ id: 'file.read', title: 'Read file', inputs: { path: 'string', clientName: 'string' } },
			{ id: 'file.stat', title: 'File stat', inputs: { path: 'string', clientName: 'string' } }
		],
		config: { allowedBaseDirs: ALLOWED_BASE_DIRS }
	});
});


// file read tool
app.post('/mcp/tool/file.read', async (req, res) => {
	const { path: filePath, clientName = 'unknown-client' } = req.body || {};
	if (!filePath) return res.status(400).json({ error: 'missing path' });

	const base = path.dirname(path.resolve(filePath));
	if (!isPathAllowed(filePath)) return res.status(403).json({ error: 'path not allowed by policy' });

	if (opts.onConsentRequested) {
		const ok = await opts.onConsentRequested({ clientName, requestedPath: base });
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
		const ok = await opts.onConsentRequested({ clientName, requestedPath: base });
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


const server = app.listen(8371, '127.0.0.1', () => {
	console.log('MCP agent listening on http://127.0.0.1:8371');
	console.log('Allowed base dirs:', ALLOWED_BASE_DIRS.join(', '));
	if (API_TOKEN) console.log('Token auth enabled');
});


return server;
};