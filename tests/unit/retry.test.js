import http from 'http';
import { fetchWithRetry } from '../../scraper/retry.js';

function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const quiet = { log: () => {} };

describe('fetchWithRetry', () => {
  let server;
  afterEach(() => new Promise((r) => (server ? server.close(r) : r())));

  it('retries a 429 and returns the later 200', async () => {
    let hits = 0;
    server = await serve((req, res) => {
      hits++;
      if (hits < 3) { res.writeHead(429, { 'Retry-After': '0' }); return res.end('slow down'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    const res = await fetchWithRetry(`http://127.0.0.1:${server.address().port}/`, {}, { retries: 4, baseMs: 1, ...quiet });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(hits).toBe(3);
  });

  it('treats a 200 HTML page as a block and retries it', async () => {
    let hits = 0;
    server = await serve((req, res) => {
      hits++;
      if (hits < 2) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html>'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    const res = await fetchWithRetry(`http://127.0.0.1:${server.address().port}/`, {}, { retries: 3, baseMs: 1, ...quiet });
    expect(await res.json()).toEqual({ ok: true });
    expect(hits).toBe(2);
  });

  it('gives up after the retry budget and returns the last response', async () => {
    let hits = 0;
    server = await serve((req, res) => { hits++; res.writeHead(429, { 'Retry-After': '0' }); res.end('no'); });
    const res = await fetchWithRetry(`http://127.0.0.1:${server.address().port}/`, {}, { retries: 2, baseMs: 1, ...quiet });
    expect(res.status).toBe(429);
    expect(hits).toBe(3);
  });

  it('does not retry a plain 404', async () => {
    let hits = 0;
    server = await serve((req, res) => { hits++; res.writeHead(404); res.end('nope'); });
    const res = await fetchWithRetry(`http://127.0.0.1:${server.address().port}/`, {}, { retries: 3, baseMs: 1, ...quiet });
    expect(res.status).toBe(404);
    expect(hits).toBe(1);
  });
});
