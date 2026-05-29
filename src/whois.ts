import whoiser from 'whoiser';
// whoiser types don't expose firstResult as named export, access via the CJS interop
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const whoiserFirstResult = (whoiser as any).firstResult as (
  results: Record<string, unknown>
) => Record<string, unknown> | null;
import pLimit from 'p-limit';

export type AvailabilityStatus = 'available' | 'registered' | 'reserved' | 'error' | 'unknown';

export interface DomainResult {
  domain: string;
  available: boolean;
  status: AvailabilityStatus;
  registrar?: string;
  createdDate?: string;
  expiryDate?: string;
  nameServers?: string[];
  error?: string;
  checkedAt: string;
}

export async function checkDomain(domain: string, timeoutMs = 10000): Promise<DomainResult> {
  const base = {
    domain,
    checkedAt: new Date().toISOString(),
  };

  try {
    // follow: 1 — query TLD registry only (faster, less rate-limiting)
    const raw = await whoiser(domain, { follow: 1, timeout: timeoutMs });
    const first = whoiserFirstResult(raw) as Record<string, unknown> | null;

    if (!first) {
      return { ...base, available: false, status: 'unknown' };
    }

    const textArr = first['text'];
    const firstLine = (
      Array.isArray(textArr) ? String(textArr[0] ?? '') : ''
    ).toLowerCase();

    const domainNameField = String(first['Domain Name'] ?? '').toLowerCase();
    const domainLower = domain.toLowerCase();

    let status: AvailabilityStatus = 'unknown';

    if (firstLine.includes('reserved')) {
      status = 'reserved';
    } else if (domainNameField === domainLower || domainNameField === domainLower + '.') {
      status = 'registered';
    } else if (
      firstLine.includes(`no match for "${domainLower}"`) ||
      firstLine.includes('no match for') ||
      firstLine.includes('not found') ||
      firstLine.includes('no entries found') ||
      firstLine.includes('no data found') ||
      firstLine.includes('object does not exist') ||
      firstLine.includes('domain not found')
    ) {
      status = 'available';
    }

    const result: DomainResult = {
      ...base,
      available: status === 'available',
      status,
    };

    if (status === 'registered') {
      if (first['Registrar']) result.registrar = String(first['Registrar']);
      if (first['Created Date']) result.createdDate = String(first['Created Date']);
      if (first['Expiry Date']) result.expiryDate = String(first['Expiry Date']);
      const ns = first['Name Server'];
      if (ns) {
        result.nameServers = Array.isArray(ns)
          ? ns.map(String)
          : [String(ns)];
      }
    }

    return result;
  } catch (err) {
    return {
      ...base,
      available: false,
      status: 'error',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function checkDomains(
  domains: string[],
  options: { concurrency?: number; timeoutMs?: number } = {}
): Promise<DomainResult[]> {
  const { concurrency = 5, timeoutMs = 10000 } = options;
  const limit = pLimit(concurrency);
  return Promise.all(domains.map((d) => limit(() => checkDomain(d, timeoutMs))));
}
