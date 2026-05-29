import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { checkDomain, checkDomains } from './whois.js';

// Session store for stateful HTTP transport
const sessions = new Map<string, StreamableHTTPServerTransport>();

function buildServer(): McpServer {
  const server = new McpServer({
    name: 'domain-checker',
    version: '1.0.0',
  });

  server.tool(
    'check_domain',
    'Check whether a single domain name is available for registration using WHOIS lookup.',
    {
      domain: z.string().describe('Domain name to check, e.g. "example.com"'),
    },
    async ({ domain }) => {
      const result = await checkDomain(domain);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.tool(
    'check_domains',
    'Check availability of multiple domain names at once using WHOIS lookups. Returns results for all domains.',
    {
      domains: z.array(z.string()).min(1).max(50).describe('List of domain names to check'),
      concurrency: z
        .number()
        .int()
        .min(1)
        .max(10)
        .optional()
        .default(5)
        .describe('Number of parallel WHOIS queries (default: 5)'),
    },
    async ({ domains, concurrency }) => {
      const results = await checkDomains(domains, { concurrency });
      const summary = results
        .map((r) => `${r.domain}: ${r.status}${r.available ? ' ✓ AVAILABLE' : ''}`)
        .join('\n');
      return {
        content: [
          {
            type: 'text',
            text: `Summary:\n${summary}\n\nFull results:\n${JSON.stringify(results, null, 2)}`,
          },
        ],
      };
    }
  );

  return server;
}

// Stdio transport — for Claude Desktop / local MCP clients
export async function startStdioMcp(): Promise<void> {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('domain-checker MCP server running on stdio\n');
}

// HTTP transport router — mount at /mcp
export function createMcpRouter(): Router {
  const router = Router();

  const handle = async (req: Request, res: Response): Promise<void> => {
    const sessionId = req.headers['mcp-session-id'] as string | undefined;

    try {
      if (sessionId && sessions.has(sessionId)) {
        const transport = sessions.get(sessionId)!;
        await transport.handleRequest(req, res, req.body);
        return;
      }

      if (!sessionId && isInitializeRequest(req.body)) {
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => {
            sessions.set(id, transport);
          },
        });
        transport.onclose = () => {
          if (transport.sessionId) sessions.delete(transport.sessionId);
        };
        const server = buildServer();
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        return;
      }

      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Bad Request: missing or invalid session' },
        id: null,
      });
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error' },
          id: null,
        });
      }
    }
  };

  router.post('/', handle);
  router.get('/', handle);
  router.delete('/', handle);

  return router;
}
