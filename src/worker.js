'use strict';

const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const { inspect } = require('./inspect');
const { render } = require('./report');

function load(filename) {
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Choose a regular file.');
    if (stat.size > 256 * 1024 * 1024) throw new Error('File exceeds the 256 MiB inspection limit.');
    const bytes = Buffer.allocUnsafe(stat.size);
    let n = 0;
    while (n < bytes.length) {
      const read = fs.readSync(fd, bytes, n, bytes.length - n, n);
      if (!read) throw new Error('File changed during inspection. Retry after the build finishes.');
      n += read;
    }
    return render(inspect(bytes), path.basename(filename));
  } finally { fs.closeSync(fd); }
}

try { parentPort.postMessage({ text: load(workerData) }); }
catch (err) { parentPort.postMessage({ error: err.message }); }
