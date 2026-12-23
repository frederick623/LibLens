'use strict';

const SYMTAB = 2, STRTAB = 3, DYNSYM = 11;
const MAX_SECTIONS = 131072;
const MAX_ENTRIES = 100000, MAX_TEXT = 8 * 1024 * 1024, MAX_NAME = 64 * 1024;
const kinds = ['notype', 'object', 'function', 'section', 'file', 'common', 'tls'];
const bindings = ['local', 'global', 'weak'];

function invalid(reason) {
  throw new Error(`Invalid ELF: ${reason}`);
}

function parseElf(buffer, budget = { entries: 0, text: 0 }) {
  const symbols = [], notes = [];
  const result = { symbols, notes };
  function note(message) {
    if (!notes.includes(message)) notes.push(message);
    return result;
  }
  if (!Buffer.isBuffer(buffer) || buffer.length < 16 || buffer.readUInt32BE(0) !== 0x7f454c46)
    invalid('missing magic or truncated header');
  if (![1, 2].includes(buffer[4]) || ![1, 2].includes(buffer[5]) || buffer[6] !== 1)
    invalid('unsupported class, byte order, or version');
  if (!budget || ![budget.entries, budget.text].every(n => Number.isSafeInteger(n) && n >= 0) ||
      budget.entries > MAX_ENTRIES || budget.text > MAX_TEXT)
    invalid('invalid parsing budget');

  const wide = buffer[4] === 2;
  const order = buffer[5] === 1 ? 'LE' : 'BE';
  const u16 = buffer[`readUInt16${order}`].bind(buffer);
  const u32 = buffer[`readUInt32${order}`].bind(buffer);
  const word = wide ? buffer[`readBigUInt64${order}`].bind(buffer) : u32;
  const headerSize = wide ? 64 : 52;
  const sectionSize = wide ? 64 : 40;
  const symbolSize = wide ? 24 : 16;
  function fits(offset, length) {
    return Number.isSafeInteger(offset) && Number.isSafeInteger(length) &&
      offset >= 0 && length >= 0 && offset <= buffer.length - length;
  }
  if (buffer.length < headerSize || u32(20) !== 1 ||
      u16(wide ? 52 : 40) < headerSize || u16(wide ? 52 : 40) > buffer.length)
    invalid('bad header size or version');

  const table = Number(word(wide ? 40 : 32));
  const stride = u16(wide ? 58 : 46);
  let count = u16(wide ? 60 : 48);
  if (!table && !count) return note('No ELF section table; symbol tables may have been stripped.');
  if (table < headerSize || stride < sectionSize || !fits(table, stride))
    invalid('bad section table offset or entry size');
  const sizeAt = wide ? 32 : 20;
  // An extended section count is stored in section zero's sh_size.
  if (!count) count = Number(word(table + sizeAt));
  if (!count || !fits(table, count * stride)) invalid('truncated section table');
  if (count > MAX_SECTIONS) invalid('section count exceeds the parser limit');

  const offsetAt = wide ? 24 : 16;
  const seen = new Set();
  let regular = false, dynamic = false;
  for (let i = 1; i < count; i++) {
    const section = table + i * stride;
    const type = u32(section + 4);
    if (type !== SYMTAB && type !== DYNSYM) continue;
    if (type === SYMTAB) regular = true;
    else dynamic = true;

    const start = Number(word(section + offsetAt));
    const length = Number(word(section + sizeAt));
    const entry = Number(word(section + (wide ? 56 : 36)));
    if (!fits(start, length) || !Number.isSafeInteger(entry) ||
        entry < symbolSize || length < entry || length % entry !== 0) {
      invalid('bad symbol table bounds or entry size');
    }
    const link = u32(section + (wide ? 40 : 24));
    const strings = table + link * stride;
    if (!link || link >= count || u32(strings + 4) !== STRTAB) {
      invalid('bad symbol table string-table link');
    }
    const base = Number(word(strings + offsetAt));
    const bytes = Number(word(strings + sizeAt));
    if (!fits(base, bytes)) {
      invalid('bad string table bounds');
    }

    // Count all slots, including the reserved null slot and duplicate symbols.
    const slots = length / entry;
    if (slots > MAX_ENTRIES - budget.entries) invalid('symbol entry limit exceeded');
    budget.entries += slots;
    for (let p = start + entry; p < start + length; p += entry) {
      const index = u32(p);
      if (!index) continue;
      if (index >= bytes) {
        invalid('symbol name offset outside string table');
      }
      const from = base + index;
      const available = bytes - index;
      const scan = Math.min(available, MAX_NAME + 1, MAX_TEXT - budget.text + 1);
      const nul = buffer.subarray(from, from + scan).indexOf(0);
      if (nul < 0) {
        invalid(scan < available ? 'symbol name byte limit exceeded' : 'unterminated symbol name');
      }
      if (!nul) continue;
      budget.text += nul;
      const name = buffer.toString('utf8', from, from + nul);
      const info = buffer[p + (wide ? 4 : 12)];
      const t = info & 15, b = info >> 4;
      const kind = t === 10 ? 'function' : (kinds[t] || `type ${t}`);
      const binding = b === 10 ? 'unique' : (bindings[b] || `binding ${b}`);
      const defined = u16(p + (wide ? 6 : 14)) !== 0;
      const address = '0x' + word(p + (wide ? 8 : 4)).toString(16);
      const size = word(p + (wide ? 16 : 8)).toString(10);
      const key = `${kind}:${binding}:${defined}:${address}:${size}:${name}`;
      if (!seen.has(key)) {
        seen.add(key);
        symbols.push({ name, kind, binding, defined, address, size });
      }
    }
  }
  if (!regular && dynamic) note('No regular ELF symbol table (possibly stripped); only dynamic symbols are available.');
  if (!regular && !dynamic) note('No ELF symbol table found; the file may be stripped.');
  if ((regular || dynamic) && !symbols.length) note('No named symbols in ELF symbol tables.');
  return result;
}

module.exports = { parseElf };
