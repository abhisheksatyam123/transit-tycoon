/** Module worker entry of the Battle Lab sim worker (see host.js and simworker/mirrorProtocol.js). */
import { createSimHost } from './host.js';

const host = createSimHost({ post: (msg, transfer) => self.postMessage(msg, transfer || []) });
self.onmessage = (e) => host.handle(e.data);
