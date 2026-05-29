import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { checkDomain, checkDomains } from './whois.js';

const singleSchema = z.object({
  domain: z.string().min(3).max(253),
});

const batchSchema = z.object({
  domains: z.array(z.string().min(3).max(253)).min(1).max(50),
  concurrency: z.number().int().min(1).max(10).optional().default(5),
});

export function createRestRouter(): Router {
  const router = Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // GET /check/:domain
  router.get('/check/:domain', async (req: Request, res: Response) => {
    const parsed = singleSchema.safeParse({ domain: req.params.domain });
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid domain', details: parsed.error.issues });
      return;
    }
    const result = await checkDomain(parsed.data.domain);
    res.json(result);
  });

  // POST /check  { "domain": "example.com" }
  router.post('/check', async (req: Request, res: Response) => {
    const parsed = singleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request body', details: parsed.error.issues });
      return;
    }
    const result = await checkDomain(parsed.data.domain);
    res.json(result);
  });

  // POST /check/batch  { "domains": [...], "concurrency": 5 }
  router.post('/check/batch', async (req: Request, res: Response) => {
    const parsed = batchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request body', details: parsed.error.issues });
      return;
    }
    const results = await checkDomains(parsed.data.domains, {
      concurrency: parsed.data.concurrency,
    });
    res.json({ results, count: results.length });
  });

  return router;
}
