// Minimal MCP Agent Client SDK for interacting with the Electron MCP server.
// Provides discovery and convenience wrappers for tools.
// Usage Example:
// const client = require('./agent-client');
// await client.init({ baseUrl: 'http://127.0.0.1:8371', token: process.env.AGENT_API_TOKEN });
// const content = await client.readFile('/tmp/foo.txt');
// await client.writeFile('/tmp/foo.txt', 'Hello', 'overwrite');
// await client.deletePath('/tmp/foo.txt');

const axios = require('axios');

class McpAgentClient {
  constructor() {
    this.baseUrl = null;
    this.tools = {};
    this.token = null;
  }

  async init({ baseUrl, token }) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = token || null;
    const manifest = await this._request('GET', '/.well-known/mcp-manifest');
    if (!manifest || !manifest.tools) throw new Error('Invalid manifest');
    manifest.tools.forEach(t => { this.tools[t.id] = t; });
    return manifest;
  }

  _headers() {
    const h = { 'Content-Type': 'application/json' };
    if (this.token) h['Authorization'] = `Bearer ${this.token}`;
    return h;
  }

  async _request(method, endpoint, data) {
    const url = this.baseUrl + endpoint;
    const opts = { method, url, headers: this._headers(), data };
    try {
      const res = await axios(opts);
      return res.data;
    } catch (e) {
      if (e.response) throw new Error(`HTTP ${e.response.status}: ${JSON.stringify(e.response.data)}`);
      throw e;
    }
  }

  // Tools
  async readFile(p, clientName = 'agent') {
    return this._request('POST', '/mcp/tool/file.read', { path: p, clientName });
  }

  async statPath(p, clientName = 'agent') {
    return this._request('POST', '/mcp/tool/file.stat', { path: p, clientName });
  }

  async writeFile(p, content, mode = 'create', clientName = 'agent') {
    return this._request('POST', '/mcp/tool/file.write', { path: p, content, mode, clientName });
  }

  async deletePath(p, recursive = false, clientName = 'agent') {
    return this._request('POST', '/mcp/tool/file.delete', { path: p, recursive, clientName });
  }

  async listDir(p, { pattern, limit = 100 } = {}, clientName = 'agent') {
    return this._request('POST', '/mcp/tool/file.list', { path: p, pattern, limit, clientName });
  }

  async createDir(p, recursive = true, clientName = 'agent') {
    return this._request('POST', '/mcp/tool/dir.create', { path: p, recursive, clientName });
  }

  async renamePath(from, to, overwrite = false, clientName = 'agent') {
    return this._request('POST', '/mcp/tool/file.rename', { from, to, overwrite, clientName });
  }
}

module.exports = new McpAgentClient();
