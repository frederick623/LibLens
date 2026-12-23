'use strict';

const primitives = {
  v: 'void', b: 'bool', c: 'char', a: 'signed char', h: 'unsigned char',
  s: 'short', t: 'unsigned short', i: 'int', j: 'unsigned int', l: 'long',
  m: 'unsigned long', x: 'long long', y: 'unsigned long long', n: '__int128',
  o: 'unsigned __int128', f: 'float', d: 'double', e: 'long double',
  g: '__float128', w: 'wchar_t', Ds: 'char16_t', Di: 'char32_t', Du: 'char8_t',
  Dn: 'decltype(nullptr)', z: '...',
};

const MAX_INPUT = 4096, MAX_OUTPUT = 8192, MAX_DEPTH = 64, MAX_WORK = 1024 * 1024;
const unsupported = Symbol('unsupported encoding');

function demangle(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_INPUT || !raw.startsWith('_Z')) return raw;
  let pos = 2, work = 0;
  const substitutions = [];

  // Charge expanded lengths, not just input tokens: a short backreference
  // can stand for a large string, even when the final encoding is rejected.
  function join(parts, separator = '') {
    let size = separator.length * (parts.length - 1);
    for (const part of parts) size += part.length;
    work += size;
    if (size > MAX_OUTPUT || work > MAX_WORK) throw unsupported;
    return parts.join(separator);
  }

  function remember(node) {
    substitutions.push(node);
    return node;
  }

  function take(s) {
    if (!raw.startsWith(s, pos)) return false;
    pos += s.length;
    return true;
  }

  function identifier() {
    // Restrict to ASCII identifiers so byte lengths are also JS string lengths.
    let length = 0;
    if (raw[pos] === '0') throw unsupported;
    while (pos < raw.length) {
      const digit = raw.charCodeAt(pos) - 48;
      if (digit < 0 || digit > 9) break;
      length = length * 10 + digit;
      if (length > MAX_INPUT) throw unsupported;
      pos++;
    }
    if (!length || length > raw.length - pos) throw unsupported;
    const text = raw.slice(pos, pos + length);
    pos += length;
    if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(text)) throw unsupported;
    if (text.startsWith('_GLOBAL__N_')) throw unsupported;
    return text;
  }

  function cv() {
    const vol = take('V'), constant = take('K');
    return (constant ? ' const' : '') + (vol ? ' volatile' : '');
  }

  function substitution() {
    if (take('Sa')) return { text: 'std::allocator', leaf: 'allocator', prefix: true };
    if (!take('S')) throw unsupported;
    let index = 0;
    if (!take('_')) {
      const start = pos;
      while (pos < raw.length && /[0-9A-Z]/.test(raw[pos])) {
        index = index * 36 + parseInt(raw[pos++], 36);
        if (index >= substitutions.length) throw unsupported;
      }
      if (pos === start || (pos - start > 1 && raw[start] === '0') || !take('_')) throw unsupported;
      index++;
    }
    if (!substitutions[index]) throw unsupported;
    return substitutions[index];
  }

  function templateId(node, depth) {
    const args = [];
    do {
      args.push(type(depth + 1, 'template').text);
    } while (!take('E'));
    return { text: join([node.text, '<', join(args, ', '), '>']),
      leaf: node.leaf, template: true };
  }

  function name(entity, depth) {
    const nested = take('N');
    let node, count = 0;
    let suffix = '', special = '';
    if (nested && entity) {
      suffix = cv();
      if (take('R')) suffix += ' &';
      else if (take('O')) suffix += ' &&';
    }
    if (take('St')) {
      node = { text: 'std' };
      count++;
    }
    do {
      if (++count > MAX_DEPTH) throw unsupported;
      let fresh = true;
      if (!node && raw[pos] === 'S') {
        node = substitution();
        fresh = false;
        if ((nested || entity) && !node.leaf) throw unsupported;
      } else {
        let leaf;
        if (entity && nested && node && (raw[pos] === 'C' || raw[pos] === 'D')) {
          special = raw[pos++];
          const variants = special === 'C' ? '123' : '012';
          if (!node.leaf || !variants.includes(raw[pos++]) || raw[pos] !== 'E' || suffix) throw unsupported;
          leaf = (special === 'D' ? '~' : '') + node.leaf;
        } else {
          take('L');
          leaf = identifier();
        }
        node = { text: node ? join([node.text, '::', leaf]) : leaf, leaf };
      }
      // The template prefix precedes candidates from its arguments; the
      // specialization follows them. Reusing an S... never adds a slot.
      if (take('I')) {
        if (fresh) remember({ ...node, prefix: true });
        else if (!node.prefix) throw unsupported;
        node = templateId(node, depth);
        fresh = true;
      } else if (node.prefix) throw unsupported;
      const done = !nested || take('E');
      if (fresh && (!done || !entity)) remember(node);
      if (done) {
        if ((nested && count < 2 && !node.template) || ((nested || entity) && !fresh)) throw unsupported;
        return entity ? { ...node, suffix, special } : node;
      }
    } while (true);
  }

  function type(depth, context) {
    if (depth > MAX_DEPTH) throw unsupported;
    const qualifiers = cv(), tag = raw[pos];
    let node;
    if (tag === 'P' || tag === 'R' || tag === 'O') {
      pos++;
      const inner = type(depth + 1, tag);
      const ref = tag !== 'P';
      node = remember({ text: join([inner.text, ref ? (tag === 'R' ? '&' : '&&') : '*']), ref });
    } else if (tag === 'S' || tag === 'N' || /[1-9]/.test(tag)) {
      node = name(false, depth);
    } else {
      const code = take('D') ? 'D' + raw[pos++] : raw[pos++];
      const text = primitives[code];
      if (!text) throw unsupported;
      node = { text, void: code === 'v' };
      if (code === 'z' && (qualifiers || context !== 'param' || pos !== raw.length)) throw unsupported;
    }
    if (node.void && context !== 'P' && context !== 'template') throw unsupported;
    if (node.ref && (qualifiers || (context !== 'param' && context !== 'template'))) throw unsupported;
    if (qualifiers && node.qualified) throw unsupported;
    return qualifiers ? remember({ text: join([node.text, qualifiers]), void: node.void, qualified: true }) : node;
  }

  try {
    const { text, suffix, special, template } = name(true, 0);
    if (pos === raw.length) return suffix || special ? raw : text;
    // A function template has an encoded return type, unlike a member of
    // a class template. Leave that grammar unsupported rather than guessing.
    if (template) return raw;
    if (raw.slice(pos) === 'v') return join([text, '()', suffix]);
    if (special === 'D') return raw;
    const args = [];
    let size = text.length + suffix.length + 2;
    while (pos < raw.length) {
      const arg = type(0, 'param').text;
      size += arg.length + (args.length ? 2 : 0);
      if (size > MAX_OUTPUT) return raw;
      args.push(arg);
    }
    return join([text, '(', join(args, ', '), ')', suffix]);
  } catch (error) {
    if (error !== unsupported) throw error;
    return raw;
  }
}

module.exports = { demangle };
