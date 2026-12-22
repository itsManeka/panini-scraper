/**
 * Jest setup file
 * This file runs before all tests
 */

// Add missing web globals that cheerio/undici needs
(global as any).File = class File {
  constructor(_chunks: any[], _filename: string, _options?: any) {
    // Mock File implementation
  }
};

(global as any).FormData = class FormData {
  constructor() {
    // Mock FormData implementation
  }
  append() {}
  delete() {}
  get() {}
  getAll() {}
  has() {}
  set() {}
  entries() { return [][Symbol.iterator](); }
  keys() { return [][Symbol.iterator](); }
  values() { return [][Symbol.iterator](); }
  forEach() {}
  [Symbol.iterator]() { return [][Symbol.iterator](); }
};

(global as any).Blob = class Blob {
  constructor(_chunks?: any[], _options?: any) {
    // Mock Blob implementation
  }
  size = 0;
  type = '';
  slice() { return new Blob(); }
  stream() {}
  text() { return Promise.resolve(''); }
  arrayBuffer() { return Promise.resolve(new ArrayBuffer(0)); }
  bytes() { return Promise.resolve(new Uint8Array(0)); }
};
