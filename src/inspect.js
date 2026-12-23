'use strict';

const { parseElf } = require('./elf');

const MAGIC = '!<arch>\n';
const MAX_MEMBERS = 100000;
const MAX_NAME_BYTES = 8 * 1024 * 1024;
const MAX_NAME = 65536;
const BSD_INDEX = /^__\.SYMDEF(?:_64)?(?: SORTED)?$/;

function isElf(buffer) {
  return buffer.length >= 4 && buffer.readUInt32BE(0) === 0x7f454c46;
}

function elfMember(name, buffer, budget) {
  const { symbols, notes } = parseElf(buffer, budget);
  return { name, symbols, notes };
}

function invalid(offset, reason) {
  throw new Error(`Invalid ar archive at byte ${offset}: ${reason}`);
}

function decimal(text, offset, field) {
  if (!/^[0-9]+$/.test(text) || !Number.isSafeInteger(Number(text))) {
    invalid(offset, `invalid ${field}`);
  }
  return Number(text);
}

function inspect(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('inspect expects a Buffer');
  const budget = { entries: 0, text: 0 };
  if (isElf(buffer)) {
    return { format: 'ELF', members: [elfMember(null, buffer, budget)], notes: [] };
  }
  const magic = buffer.toString('latin1', 0, 8);
  if (magic === '!<thin>\n') throw new Error('Thin archives are not supported');
  if (magic !== MAGIC) throw new Error('Expected an ELF file or an ar archive');

  const members = [];
  let names;
  let nameBytes = MAX_NAME_BYTES;
  let records = 0;
  for (let offset = MAGIC.length; offset < buffer.length;) {
    if (++records > MAX_MEMBERS) invalid(offset, 'archive member limit exceeded');
    let start = offset + 60;
    if (start > buffer.length) invalid(offset, 'truncated member header');
    if (buffer[start - 2] !== 0x60 || buffer[start - 1] !== 0x0a) {
      invalid(offset, 'bad member header trailer');
    }
    const size = decimal(buffer.toString('latin1', offset + 48, offset + 58)
      .replace(/^ +| +$/g, ''), offset, 'member size');
    const end = start + size;
    if (end > buffer.length) invalid(offset, 'truncated member data');
    if ((size & 1) && buffer[end] !== 0x0a) invalid(end, 'missing member padding');

    const field = buffer.subarray(offset, offset + 16);
    const id = field.toString('latin1').replace(/ +$/, '');
    if (id === '//') {
      if (names || size > MAX_NAME_BYTES) invalid(offset, 'duplicate or oversized GNU name table');
      names = new Map();
      const table = buffer.subarray(start, end);
      for (let at = 0; at < size;) {
        // GNU ar may count a final newline of alignment in the table size.
        if (at === size - 1 && table[at] === 10) break;
        const lf = table.indexOf(10, at);
        if (lf < at + 2 || table[lf - 1] !== 47 || lf - at - 1 > MAX_NAME) {
          invalid(start + at, 'invalid GNU name table entry');
        }
        const raw = table.subarray(at, lf - 1);
        if (raw.includes(0) || names.size >= MAX_MEMBERS) invalid(start + at, 'invalid GNU name table');
        names.set(at, raw);
        at = lf + 1;
      }
    } else if (id !== '/' && id !== '/SYM64/') {
      let raw;
      if (id.startsWith('#1/')) {
        const n = decimal(id.slice(3), offset, 'BSD name length');
        if (n > size) invalid(offset, 'truncated BSD name');
        if (n > MAX_NAME || n > nameBytes) invalid(offset, 'archive name budget exceeded');
        raw = buffer.subarray(start, start + n);
        start += n;
        // BSD includes trailing NUL alignment bytes in the stored name length.
        nameBytes -= n;
        let length = n;
        while (length && raw[length - 1] === 0) length--;
        raw = raw.subarray(0, length);
      } else if (id.startsWith('/')) {
        const at = decimal(id.slice(1), offset, 'GNU name offset');
        if (!names || !names.has(at)) {
          invalid(offset, 'invalid GNU name reference');
        }
        raw = names.get(at);
        nameBytes -= raw.length;
      } else {
        raw = field.subarray(0, id.endsWith('/') ? id.length - 1 : id.length);
        nameBytes -= raw.length;
      }
      if (nameBytes < 0) invalid(offset, 'archive name budget exceeded');
      if (!raw.length || raw.includes(0)) invalid(offset, 'invalid member name');
      const name = raw.toString('utf8');
      if (!BSD_INDEX.test(name)) {
        const data = buffer.subarray(start, end);
        members.push(isElf(data) ? elfMember(name, data, budget)
          : { name, symbols: [], notes: ['Archive member is not an ELF file.'] });
      }
    }
    offset = end + (size & 1);
  }
  return { format: 'archive', members, notes: members.length ? [] : ['Empty archive.'] };
}

module.exports = { inspect };
