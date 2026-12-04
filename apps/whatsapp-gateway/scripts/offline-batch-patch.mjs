import { createHash } from 'node:crypto';

export const ORIGINAL_SOCKET_SHA256 = 'ff8b19ff02491fa080ee371f066d49c94acb903207dd0d9fdb5548e5a594fb4a';
export const PATCHED_SOCKET_SHA256 = '861854cbea4059588e899a894f6eb36213bcc62da395ca0df71e1796e63a40e8';
export const BAILEYS_VERSION = '7.0.0-rc14';
export const SOCKET_RELATIVE_PATH = 'lib/Socket/socket.js';

const digest = (source) => createHash('sha256').update(source).digest('hex');

function replaceExactlyOnce(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw new Error('Baileys socket source differs from reviewed patch anchors');
  return source.replace(anchor, replacement);
}

export function transformOfflineBatchSource(source) {
  let result = source;
  result = replaceExactlyOnce(
    result,
    '    let qrTimer;\n    let closed = false;',
    '    let qrTimer;\n    let offlineTimer;\n    let offlineStanzas = 0;\n    let offlineDone = false;\n    let closed = false;',
  );
  result = replaceExactlyOnce(
    result,
    "        clearTimeout(qrTimer);\n        ws.removeAllListeners('close');",
    "        clearTimeout(qrTimer);\n        clearInterval(offlineTimer);\n        ws.removeAllListeners('close');",
  );
  result = replaceExactlyOnce(
    result,
    `    ws.on('CB:ib,,offline_preview', async (node) => {
        logger.info('offline preview received', JSON.stringify(node));
        await sendNode({
            tag: 'ib',
            attrs: {},
            content: [{ tag: 'offline_batch', attrs: { count: '100' } }]
        });
    });`,
    `    // Keep requesting batches until the server confirms that offline catch-up is complete.
    // Without this, a backlog larger than 100 can hold receipts and live messages indefinitely.
    const requestOfflineBatch = async (reason) => {
        if (closed || offlineDone)
            return;
        offlineStanzas = 0;
        logger.debug({ reason }, 'requesting offline batch');
        try {
            await sendNode({
                tag: 'ib',
                attrs: {},
                content: [{ tag: 'offline_batch', attrs: { count: '100' } }]
            });
        }
        catch (error) {
            logger.warn({ error }, 'failed to request offline batch');
        }
    };
    ws.on('frame', (frame) => {
        if (offlineDone || frame instanceof Uint8Array || frame.attrs?.offline === undefined)
            return;
        offlineStanzas += 1;
        if (offlineStanzas >= 100) {
            void requestOfflineBatch('100 offline stanzas received');
        }
    });
    ws.on('CB:ib,,offline_preview', async (node) => {
        logger.info('offline preview received', JSON.stringify(node));
        await requestOfflineBatch('offline preview');
        // The socket may close or catch-up may finish while the first request is sent.
        if (closed || offlineDone)
            return;
        clearInterval(offlineTimer);
        offlineTimer = setInterval(() => {
            if (closed || offlineDone) {
                clearInterval(offlineTimer);
                return;
            }
            void requestOfflineBatch('offline catch-up not finished yet');
        }, 10_000);
    });`,
  );
  result = replaceExactlyOnce(
    result,
    "    ws.on('CB:ib,,offline', (node) => {\n        const child = getBinaryNodeChild(node, 'offline');",
    "    ws.on('CB:ib,,offline', (node) => {\n        offlineDone = true;\n        clearInterval(offlineTimer);\n        const child = getBinaryNodeChild(node, 'offline');",
  );
  return result;
}

export function patchOfflineBatchSource(source) {
  const currentHash = digest(source);
  if (currentHash === PATCHED_SOCKET_SHA256) return source;
  if (currentHash !== ORIGINAL_SOCKET_SHA256) throw new Error('Baileys socket hash does not match the pinned clean package');
  const patched = transformOfflineBatchSource(source);
  if (PATCHED_SOCKET_SHA256 === 'PENDING' || digest(patched) !== PATCHED_SOCKET_SHA256) {
    throw new Error(`Baileys offline patch hash mismatch: ${digest(patched)}`);
  }
  return patched;
}

export function isApprovedOfflinePatch(source) {
  return digest(source) === PATCHED_SOCKET_SHA256;
}
