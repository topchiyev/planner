const { Worker } = require('node:worker_threads');

const maxBytes = 256 * 1024;
let active = 0;

// Keep CPU-heavy parsing and shaping off the HTTP event loop. Never queue private reports.
const renderPdf = async (data) => {
  if (Buffer.byteLength(data.text) > maxBytes)
    throw Object.assign(new Error('Document too large'), { status: 413 });
  if (active >= 2) throw Object.assign(new Error('PDF renderer busy'), { status: 429 });
  const worker = new Worker(require.resolve('./findings-worker'), {
    workerData: data,
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
  active += 1;
  let timeout;
  try {
    return await new Promise((resolve, reject) => {
      const fail = () => reject(Object.assign(new Error('PDF rendering failed'), { status: 500 }));
      timeout = setTimeout(
        () => reject(Object.assign(new Error('PDF rendering timed out'), { status: 503 })),
        15000,
      );
      worker.once('error', fail);
      worker.once('exit', fail);
      worker.once('message', (bytes) => {
        if (bytes) resolve(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        else reject(Object.assign(new Error('PDF exceeds rendering limits'), { status: 413 }));
      });
    });
  } finally {
    clearTimeout(timeout);
    await worker.terminate();
    active -= 1;
  }
};

module.exports = { renderPdf, maxBytes };
