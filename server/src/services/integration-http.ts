import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { checkServerIdentity } from 'node:tls';
import ipaddr from 'ipaddr.js';
import type { FetchLike } from './integrations';

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

function isPublicAddress(address: string): boolean {
  const ip = ipaddr.process(address);
  return ip.range() === 'unicast' && ip.toString() !== '168.63.129.16' &&
    (ip.kind() === 'ipv4' || (ip as ipaddr.IPv6).match(ipaddr.IPv6.parse('2000::'), 3));
}

export function integrationEndpoint(input: string): URL | null {
  try {
    const url = new URL(input);
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (url.protocol !== 'https:' || !host || url.username || url.password || url.hash) return null;
    if (isIP(host) ? !isPublicAddress(host) : !host.includes('.') || /\.(?:localhost|local|internal|home\.arpa)$/.test(host)) return null;
    return url;
  } catch {
    return null;
  }
}

/** Проверяет все адреса и закрепляет соединение за проверенным IP. Имя TLS остаётся исходным. */
export const fetchIntegration: FetchLike = async (input, init) => {
  const url = integrationEndpoint(input);
  if (!url) throw new Error('Invalid integration URL');
  // Реальные подключения включает оператор установки. Публичная песочница
  // использует отдельный имитатор 1С и Moodle, который не открывает сокеты.
  const allowed = (process.env.INTEGRATION_ALLOWED_ORIGINS ?? '').split(',').some((entry) => {
    const origin = integrationEndpoint(entry.trim());
    return origin?.origin === url.origin;
  });
  if (!allowed) throw new Error('Integration origin not configured');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  const first = addresses[0];
  if (!first || addresses.some(({ address }) => !isPublicAddress(address))) throw new Error('Non-public integration address');
  init?.signal?.throwIfAborted();

  return new Promise((resolve, reject) => {
    const req = request({
      hostname: first.address,
      port: url.port || 443,
      servername: isIP(host) ? '' : host,
      checkServerIdentity: (_hostname, certificate) => checkServerIdentity(host, certificate),
      path: url.pathname + url.search,
      headers: { ...init?.headers, Host: url.host },
      signal: init?.signal,
      rejectUnauthorized: true,
      agent: false,
    }, (res) => {
      const status = res.statusCode ?? 502;
      const ok = status >= 200 && status < 300;
      if (!ok) {
        res.destroy();
        resolve({ ok, status, json: async () => null });
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) {
          res.destroy(new Error('Integration response too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => resolve({ ok, status, json: async () => JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end();
  });
};

