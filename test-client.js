const axios = require('axios');
async function run() {
  try {
    const ok = await axios.post('http://127.0.0.1:8371/mcp/tool/file.read', {
      path: process.env.HOME + '/.bashrc',
      clientName: 'NodeClient'
    });
    console.log('Content length:', ok.data.content.length);
  } catch (e) {
    if (e.response) {
      console.error('Error status:', e.response.status, e.response.data);
    } else {
      console.error('Request error:', e.message);
    }
  }
}
run();