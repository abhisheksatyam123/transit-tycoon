/**
 * Zero-dependency RFC 6455 WebSocket server for Node.js v18+.
 * Uses node:crypto (SHA-1 handshake) and http.Server 'upgrade' event.
 */
import { createHash } from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024; // 16 MB
export const MAX_BACKPRESSURE_BYTES = 32 * 1024 * 1024; // 32 MB
const HEARTBEAT_MS = 20_000;

/**
 * Encode a single unmasked server-to-client WebSocket frame (RFC 6455 §5.2).
 * @param {number} opcode 0x1=text, 0x8=close, 0x9=ping, 0xA=pong
 * @param {Buffer} payload
 * @returns {Buffer}
 */
export function encodeServerFrame(opcode, payload = Buffer.alloc(0)) {
  const len = payload.length;
  const finOp = 0x80 | (opcode & 0x0f);
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = finOp;
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = finOp;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = finOp;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return len > 0 ? Buffer.concat([header, payload]) : header;
}

/**
 * Build a close frame payload with optional status code and UTF-8 reason.
 * @param {number} [code]
 * @param {string} [reason]
 * @returns {Buffer}
 */
function encodeClosePayload(code, reason) {
  if (!Number.isInteger(code)) return Buffer.alloc(0);
  const reasonBuf = reason ? Buffer.from(String(reason), 'utf8').subarray(0, 123) : Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(2 + reasonBuf.length);
  buf.writeUInt16BE(code & 0xffff, 0);
  if (reasonBuf.length) reasonBuf.copy(buf, 2);
  return buf;
}

/**
 * Attach a minimal RFC 6455 WebSocket endpoint to a Node.js http.Server.
 * @param {import('node:http').Server} httpServer
 * @param {{ path?: string, maxPayloadBytes?: number, heartbeatMs?: number, onConnection: (peer: { id: string, send: (str: string) => void, close: (code?: number, reason?: string) => void, onMessage: (fn: (text: string) => void) => void, onClose: (fn: (code?: number, reason?: string) => void) => void }) => void }} opts
 */
export function attachNodeWebSocket(httpServer, opts) {
  const wsPath = (opts && opts.path) || '/ws';
  const maxPayload = (opts && opts.maxPayloadBytes) || MAX_PAYLOAD_BYTES;
  const maxBackpressure = (opts && Number.isFinite(opts.maxBackpressureBytes)) ? opts.maxBackpressureBytes : MAX_BACKPRESSURE_BYTES;
  const heartbeatMs = (opts && Number.isFinite(opts.heartbeatMs)) ? opts.heartbeatMs : HEARTBEAT_MS;
  const onConnection = opts && opts.onConnection;

  let nextPeerId = 1;
  /** @type {Set<{ socket: import('node:net').Socket, alive: boolean, close: (code?: number, reason?: string) => void, ping: () => void }>} */
  const active = new Set();

  let heartbeatTimer = null;
  if (heartbeatMs > 0) {
    heartbeatTimer = setInterval(() => {
      for (const entry of active) {
        if (!entry.alive) {
          entry.close(1001, 'Heartbeat timeout');
          continue;
        }
        entry.alive = false;
        entry.ping();
      }
    }, heartbeatMs);
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
  }

  const onUpgrade = (req, socket, head) => {
    const pathname = String(req.url || '/').split('?')[0];
    if (pathname !== wsPath) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgrade !== 'websocket' || typeof key !== 'string' || !key.trim()) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = createHash('sha1').update(key.trim() + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      '\r\n'
    );
    if (typeof socket.setNoDelay === 'function') socket.setNoDelay(true);

    const id = `p_${nextPeerId++}`;
    const msgListeners = [];
    const closeListeners = [];
    let closed = false;
    let closeSent = false;

    let buffer = Buffer.alloc(0);
    /** @type {number|null} */
    let fragOpcode = null;
    /** @type {Buffer[]} */
    let fragChunks = [];
    let fragBytes = 0;

    const entry = {
      socket,
      alive: true,
      ping() {
        if (closed || socket.destroyed) return;
        try { socket.write(encodeServerFrame(0x9)); } catch {}
      },
      close(code = 1000, reason = '') {
        closePeer(code, reason);
      },
    };
    active.add(entry);

    function emitClose(code = 1006, reason = '') {
      if (closed) return;
      closed = true;
      active.delete(entry);
      for (const fn of closeListeners) {
        try { fn(code, reason); } catch {}
      }
    }

    function closePeer(code = 1000, reason = '') {
      if (!closeSent && !socket.destroyed) {
        closeSent = true;
        try {
          socket.write(encodeServerFrame(0x8, encodeClosePayload(code, reason)));
        } catch {}
      }
      if (!socket.destroyed) {
        try { socket.end(); } catch {}
      }
      emitClose(code, reason);
    }

    const peer = {
      id,
      send(str) {
        if (closed || socket.destroyed) return;
        if ((socket.writableLength || 0) > maxBackpressure) {
          closePeer(1008, 'Backpressure limit exceeded');
          return;
        }
        const payload = Buffer.from(String(str), 'utf8');
        const frame = encodeServerFrame(0x1, payload);
        if ((socket.writableLength || 0) + frame.length > maxBackpressure) {
          closePeer(1008, 'Backpressure limit exceeded');
          return;
        }
        try {
          socket.write(frame);
        } catch {
          emitClose(1006, 'Write error');
        }
      },
      close(code = 1000, reason = '') {
        closePeer(code, reason);
      },
      onMessage(fn) {
        if (typeof fn === 'function') msgListeners.push(fn);
      },
      onClose(fn) {
        if (typeof fn === 'function') closeListeners.push(fn);
      },
    };

    function deliverText(buf) {
      const text = buf.toString('utf8');
      for (const fn of msgListeners) {
        try { fn(text); } catch {}
      }
    }

    function consumeChunk(chunk) {
      if (closed || !chunk || !chunk.length) return;
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : Buffer.from(chunk);

      while (buffer.length >= 2 && !closed) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;

        if (len === 126) {
          if (buffer.length < 4) break;
          len = buffer.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buffer.length < 10) break;
          const bigLen = buffer.readBigUInt64BE(2);
          if (bigLen > BigInt(maxPayload)) {
            closePeer(1009, 'Message too big');
            return;
          }
          len = Number(bigLen);
          offset = 10;
        }

        if (len > maxPayload) {
          closePeer(1009, 'Message too big');
          return;
        }

        // RFC 6455 §5.1: client-to-server frames MUST be masked.
        if (!masked) {
          closePeer(1002, 'Client frames must be masked');
          return;
        }

        const maskOffset = offset;
        const payloadOffset = offset + 4;
        const frameEnd = payloadOffset + len;
        if (buffer.length < frameEnd) break;

        const payload = Buffer.allocUnsafe(len);
        const m0 = buffer[maskOffset];
        const m1 = buffer[maskOffset + 1];
        const m2 = buffer[maskOffset + 2];
        const m3 = buffer[maskOffset + 3];
        for (let i = 0; i < len; i++) {
          const m = (i & 3) === 0 ? m0 : (i & 3) === 1 ? m1 : (i & 3) === 2 ? m2 : m3;
          payload[i] = buffer[payloadOffset + i] ^ m;
        }

        if (frameEnd >= buffer.length) {
          buffer = Buffer.alloc(0);
        } else {
          const tail = buffer.subarray(frameEnd);
          // Copy small tails out of large backing ArrayBuffers so old slabs can be GC'd
          buffer = (buffer.buffer && buffer.buffer.byteLength > 65536 && tail.length < 4096)
            ? Buffer.from(tail)
            : tail;
        }
        entry.alive = true;

        // Control frames (opcode >= 0x8)
        if (opcode === 0x8) {
          let code = 1000;
          let reason = '';
          if (payload.length >= 2) {
            code = payload.readUInt16BE(0);
            if (payload.length > 2) reason = payload.subarray(2).toString('utf8');
          }
          closePeer(code, reason);
          return;
        }
        if (opcode === 0x9) {
          // Ping -> auto Pong with identical payload
          if (!socket.destroyed) {
            try { socket.write(encodeServerFrame(0xA, payload)); } catch {}
          }
          continue;
        }
        if (opcode === 0xA) {
          // Pong -> alive already refreshed
          continue;
        }

        // Data frames
        if (opcode === 0x1 || opcode === 0x2) {
          if (fragOpcode !== null) {
            closePeer(1002, 'Unexpected new data frame during fragmentation');
            return;
          }
          if (fin) {
            deliverText(payload);
          } else {
            fragOpcode = opcode;
            fragChunks = [payload];
            fragBytes = payload.length;
          }
        } else if (opcode === 0x0) {
          if (fragOpcode === null) {
            closePeer(1002, 'Unexpected continuation frame');
            return;
          }
          fragBytes += payload.length;
          if (fragBytes > maxPayload) {
            closePeer(1009, 'Message too big');
            return;
          }
          fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragChunks);
            fragOpcode = null;
            fragChunks = [];
            fragBytes = 0;
            deliverText(full);
          }
        } else {
          closePeer(1003, 'Unsupported opcode');
          return;
        }
      }
    }

    socket.on('data', consumeChunk);
    socket.on('end', () => emitClose(1000, ''));
    socket.on('close', () => emitClose(1006, ''));
    socket.on('error', () => emitClose(1006, 'Socket error'));

    if (typeof onConnection === 'function') onConnection(peer);
    if (head && head.length > 0) consumeChunk(head);
  };

  httpServer.on('upgrade', onUpgrade);
  httpServer.on('close', () => {
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    for (const entry of Array.from(active)) entry.close(1001, 'Server shutting down');
  });

  return {
    closeAll() {
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
      for (const entry of Array.from(active)) entry.close(1001, 'Server shutting down');
    },
  };
}
