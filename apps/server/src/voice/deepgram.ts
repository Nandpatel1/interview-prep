import WebSocket from 'ws';

export const DEEPGRAM_WS = 'wss://api.deepgram.com/v1';

/** Opens an authenticated Deepgram socket. The key goes in a header and is never logged. */
export function openDeepgramSocket(apiKey: string, pathAndQuery: string, base = DEEPGRAM_WS): WebSocket {
  return new WebSocket(`${base}${pathAndQuery}`, {
    headers: { Authorization: `Token ${apiKey}` },
  });
}

export function waitOpen(ws: WebSocket, timeoutMs = 8000): Promise<void> {
  if (ws.readyState === WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => fail(new Error('Deepgram connection timed out')), timeoutMs);
    const cleanup = () => {
      clearTimeout(t);
      ws.off('open', ok);
      ws.off('error', fail);
      ws.off('unexpected-response', refused);
      ws.off('close', closed);
    };
    const ok = () => (cleanup(), resolve());
    const fail = (e: Error) => (cleanup(), reject(e));
    const refused = (_req: unknown, res: { statusCode?: number }) =>
      fail(new Error(`Deepgram refused the connection (HTTP ${res.statusCode})`));
    const closed = () => fail(new Error('Deepgram socket closed before opening'));
    ws.once('open', ok);
    ws.once('error', fail);
    ws.once('unexpected-response', refused);
    ws.once('close', closed);
  });
}
