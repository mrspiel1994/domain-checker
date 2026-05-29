import express from 'express';
import { createRestRouter } from './rest.js';
import { createMcpRouter, startStdioMcp } from './mcp.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const isStdio = process.argv.includes('--stdio');

async function main() {
  if (isStdio) {
    await startStdioMcp();
    return;
  }

  const app = express();
  app.use(express.json());

  // REST API at /api
  app.use('/api', createRestRouter());

  // MCP HTTP transport at /mcp
  app.use('/mcp', createMcpRouter());

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`domain-checker running on port ${PORT}`);
    console.log(`  REST:  http://localhost:${PORT}/api/check/:domain`);
    console.log(`         POST http://localhost:${PORT}/api/check`);
    console.log(`         POST http://localhost:${PORT}/api/check/batch`);
    console.log(`  MCP HTTP: http://localhost:${PORT}/mcp`);
  });
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
