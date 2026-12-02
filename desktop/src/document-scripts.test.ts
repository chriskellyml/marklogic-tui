import browse from '../src-tauri/src/documents/browse.sjs?raw';
import collections from '../src-tauri/src/documents/collections.sjs?raw';
import searchUrisScript from '../src-tauri/src/documents/search_uris.sjs?raw';
import inspect from '../src-tauri/src/documents/inspect.sjs?raw';
import saveScript from '../src-tauri/src/documents/save.sjs?raw';
import deleteScript from '../src-tauri/src/documents/delete.sjs?raw';
import { describe, expect, it } from 'vitest';

// Run the actual server scripts against a codepoint-ordered lexicon and collection index.
function run(source: string, input: unknown, documents: { uri: string; collections: string[] }[]) {
  type Query = (document: typeof documents[number]) => boolean;
  let calls = 0;
  const cts = {
    collectionQuery: (uri: string): Query => document => document.collections.includes(uri),
    andQuery: (queries: Query[]): Query => document => queries.every(query => query(document)),
    orQuery: (queries: Query[]): Query => document => queries.some(query => query(document)),
    trueQuery: (): Query => () => true,
    uris: (start: string, options: string[], query: Query) => {
      calls++;
      return documents.filter(document => document.uri >= start && query(document)).map(document => document.uri).sort().slice(0, Number(options.find(option => option.startsWith('limit='))!.slice(6)));
    },
    collections: (start: string, options: string[]) => [...new Set(documents.flatMap(document => document.collections))].sort().filter(uri => uri >= start).slice(0, Number(options.find(option => option.startsWith('limit='))!.slice(6))),
  };
  // The last expression is the eval endpoint's JSON response.
  const executable = source.replace(/JSON.stringify\(/, 'return JSON.stringify(');
  return { value: JSON.parse(new Function('input', 'cts', executable)(input, cts)), calls };
}

const filter = { collections: [], mode: 'any' };
describe('document lexicon paging', () => {
  it('pages 100 immediate children while seeking over large branches', () => {
    const documents = Array.from({ length: 205 }, (_, index) => ({ uri: `/group-${String(index).padStart(3, '0')}/child/doc.json`, collections: [] }));
    documents.push(...Array.from({ length: 5000 }, (_, index) => ({ uri: `/group-000/bulk/${index}.xml`, collections: [] })));
    const first = run(browse, { prefix: '', cursor: null, filter }, documents);
    expect(first.value.entries).toHaveLength(100);
    expect(first.value.entries[0]).toEqual({ uri: '/group-000/', name: '/group-000/', kind: 'folder' });
    expect(first.calls).toBe(101);
    const second = run(browse, { prefix: '', cursor: first.value.nextCursor, filter }, documents).value;
    expect(second.entries).toHaveLength(100);
    expect(second.entries[0].uri).toBe('/group-100/');
    const third = run(browse, { prefix: '', cursor: second.nextCursor, filter }, documents).value;
    expect(third.entries).toHaveLength(5);
    expect(third.nextCursor).toBeNull();
  });

  it('preserves documents at directory URIs, neighboring names, literal wildcards and non-slash URIs', () => {
    const documents = ['/', '/a/', '/a/file.json', '/a0.json', '/a*b/d.xml', 'urn:example:123', 'relative/file.txt'].map(uri => ({ uri, collections: [] }));
    const root = run(browse, { prefix: '', cursor: null, filter }, documents).value;
    expect(root.entries.map((entry: { uri: string }) => entry.uri)).toEqual(['/', '/a*b/', '/a/', '/a0.json', 'relative/', 'urn:example:123']);
    const children = run(browse, { prefix: '/a/', cursor: null, filter }, documents).value;
    expect(children.entries).toEqual([{ uri: '/a/', name: '(document at this path)', kind: 'document' }, { uri: '/a/file.json', name: 'file.json', kind: 'document' }]);
  });

  it('pages leaf documents without repeating or skipping the boundary URI', () => {
    const documents = Array.from({ length: 101 }, (_, index) => ({ uri: `/a/${String(index).padStart(3, '0')}.json`, collections: [] }));
    const first = run(browse, { prefix: '/a/', cursor: null, filter }, documents).value;
    const second = run(browse, { prefix: '/a/', cursor: first.nextCursor, filter }, documents).value;
    expect(second.entries.map((entry: { uri: string }) => entry.uri)).toEqual(['/a/100.json']);
    expect(second.nextCursor).toBeNull();
  });

  it('applies OR and AND collection sets before deriving URI branches', () => {
    const documents = [ { uri: '/one/a.json', collections: ['a'] }, { uri: '/two/b.xml', collections: ['b'] }, { uri: '/both/c.txt', collections: ['a', 'b'] } ];
    const query = (mode: string) => run(browse, { prefix: '', cursor: null, filter: { mode, collections: ['a', 'b'] } }, documents).value.entries.map((entry: { uri: string }) => entry.uri);
    expect(query('any')).toEqual(['/both/', '/one/', '/two/']);
    expect(query('all')).toEqual(['/both/']);
    expect(run(browse, { prefix: '', cursor: null, filter: { mode: 'all', collections: [] } }, documents).value.entries).toHaveLength(3);
  });

  it('pages collection names and respects literal prefixes', () => {
    const documents = [{ uri: '/doc', collections: Array.from({ length: 102 }, (_, index) => `set/${String(index).padStart(3, '0')}`) }];
    const first = run(collections, { prefix: 'set/', after: null }, documents).value;
    expect(first.collections).toHaveLength(100);
    expect(run(collections, { prefix: 'set/', after: first.next }, documents).value.collections).toEqual(['set/100', 'set/101']);
    expect(run(collections, { prefix: 'missing', after: null }, documents).value.collections).toEqual([]);
  });
});

describe('document inspection', () => {
  function inspectDocument(format: string, content: string, metadataAvailable = true) {
    const fn = { docAvailable: () => true, string: () => content };
    const cts = { doc: () => ({ documentFormat: format }) };
    const xdmp = {
      quote: () => content,
      documentGetCollections: () => ['orders'],
      documentGetMetadata: () => { if (!metadataAvailable) throw new Error('Permission denied'); return { source: 'import' }; },
      documentGetPermissions: () => [{ capability: 'read', roleId: '123' }],
      documentGetQuality: () => 5,
      documentTimestamp: () => '17945856000000000',
      documentGetProperties: () => [],
    };
    return JSON.parse(new Function('input', 'fn', 'cts', 'xdmp', inspect.replace(/JSON.stringify\(/, 'return JSON.stringify('))({ uri: '/document' }, fn, cts, xdmp));
  }

  it.each([['XML', '<!-- comment --><root/>'], ['JSON', '"a JSON string"'], ['TEXT', '<plain text> & unchanged\nnext line']])('uses the actual %s document format and keeps content', (format, content) => {
    const result = inspectDocument(format, content);
    expect(result.format).toBe(format.toLowerCase());
    expect(result.content).toBe(content);
    expect(result.collections).toEqual(['orders']);
    expect(result.timestamp).toBe('17945856000000000');
  });

  it('retains content and other metadata if one metadata category is unavailable', () => {
    const result = inspectDocument('JSON', '{"ok":true}', false);
    expect(result.content).toBe('{"ok":true}');
    expect(result.metadata).toEqual({});
    expect(result.quality).toBe(5);
    expect(result.warnings).toEqual(['Metadata: Permission denied']);
  });

  it('omits binary and oversized content while keeping metadata', () => {
    expect(inspectDocument('BINARY', 'binary').content).toBe('');
    const result = inspectDocument('TEXT', 'x'.repeat(8 * 1024 * 1024 + 1));
    expect(result.content).toBe('');
    expect(result.metadata).toEqual({ source: 'import' });
    expect(result.warnings[0]).toContain('viewer limit');
  });
});

it('deletes all literal prefix matches, including a folder URI, and only the chosen file', () => {
  const uris = ['/a*/', ...Array.from({ length: 150 }, (_, i) => `/a*/${i}.json`), '/a0/keep.json', '/other.json'].sort();
  const removed: string[] = [];
  const cts = { uris: (start: string) => uris.filter(uri => uri >= start) };
  const fn = { docAvailable: (uri: string) => uris.includes(uri) };
  const xdmp = { documentDelete: (uri: string) => removed.push(uri) };
  const execute = new Function('input', 'cts', 'fn', 'xdmp', 'declareUpdate', deleteScript.replace(/JSON.stringify\(/, 'return JSON.stringify('));
  const folder = JSON.parse(execute({ uri: '/a*/', folder: true }, cts, fn, xdmp, () => {}));
  expect(folder.deleted).toBe(151);
  expect(removed.every(uri => uri.startsWith('/a*/'))).toBe(true);
  removed.length = 0;
  expect(JSON.parse(execute({ uri: '/other.json', folder: false }, cts, fn, xdmp, () => {})).deleted).toBe(1);
  expect(removed).toEqual(['/other.json']);
});

describe('document saving', () => {
  function runSave(input: { uri: string; content: string; expectedTimestamp: string | null }, format: string, currentTimestamp = '123', available = true) {
    const inserted: { uri: string; node: unknown; options: unknown }[] = [];
    const fn = {
      docAvailable: () => available,
      count: (seq: unknown[]) => seq.length,
      head: (seq: unknown[]) => seq[0],
    };
    const cts = { doc: () => ({ documentFormat: format }) };
    const xdmp = {
      documentTimestamp: () => currentTimestamp,
      unquote: (content: string, _ns: string, opts: string[]) => [{ content, formatOption: opts[0] }],
      documentGetPermissions: () => [{ capability: 'update', roleId: '1' }],
      documentGetCollections: () => ['red'],
      documentGetQuality: () => 5,
      documentGetMetadata: () => ({ owner: 'team' }),
      documentInsert: (uri: string, node: unknown, options: unknown) => inserted.push({ uri, node, options }),
    };
    const execute = new Function('input', 'fn', 'cts', 'xdmp', 'declareUpdate', saveScript.replace(/JSON.stringify\(/, 'return JSON.stringify('));
    const result = JSON.parse(execute(input, fn, cts, xdmp, () => {}));
    return { result, inserted };
  }

  it.each([
    ['XML', '<root/>', 'format-xml'],
    ['JSON', '{"ok":true}', 'format-json'],
    ['TEXT', 'hello world', 'format-text'],
  ])('saves %s content while preserving collections, permissions, quality and metadata', (format, content, formatOption) => {
    const { result, inserted } = runSave({ uri: '/doc', content, expectedTimestamp: '123' }, format);
    expect(result).toEqual({ saved: true });
    expect(inserted).toEqual([{
      uri: '/doc',
      node: { content, formatOption },
      options: {
        permissions: [{ capability: 'update', roleId: '1' }],
        collections: ['red'],
        quality: 5,
        metadata: { owner: 'team' },
      },
    }]);
  });

  it('rejects binary documents, missing documents, and stale timestamps', () => {
    expect(() => runSave({ uri: '/bin', content: 'abc', expectedTimestamp: null }, 'BINARY')).toThrow(/Only XML, JSON, and text/);
    expect(() => runSave({ uri: '/missing', content: '{}', expectedTimestamp: null }, 'JSON', '123', false)).toThrow(/no longer exists/);
    expect(() => runSave({ uri: '/doc', content: '{}', expectedTimestamp: '100' }, 'JSON', '200')).toThrow(/modified since it was opened/);
  });
});

describe('URI wildcard search', () => {
  function runSearch(input: { pattern: string; offset: number; filter: { collections: string[]; mode: string } }, documents: { uri: string; collections: string[] }[]) {
    type Query = (doc: typeof documents[number]) => boolean;
    const wildcardToRegex = (pattern: string) => new RegExp(
      '^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$',
      'i',
    );
    const cts = {
      collectionQuery: (uri: string): Query => doc => doc.collections.includes(uri),
      andQuery: (queries: Query[]): Query => doc => queries.every(q => q(doc)),
      orQuery: (queries: Query[]): Query => doc => queries.some(q => q(doc)),
      trueQuery: (): Query => () => true,
      uriMatch: (pattern: string, options: string[], query: Query) => {
        const regex = wildcardToRegex(pattern);
        const limitOpt = options.find(opt => opt.startsWith('limit='));
        const limit = limitOpt ? Number(limitOpt.slice(6)) : Infinity;
        return documents
          .filter(doc => regex.test(doc.uri) && query(doc))
          .map(doc => doc.uri)
          .sort()
          .slice(0, limit);
      },
    };
    const fn = {
      subsequence: (seq: string[], start: number, length: number) => seq.slice(start - 1, start - 1 + length),
    };
    const execute = new Function('input', 'cts', 'fn', searchUrisScript.replace(/JSON.stringify\(/, 'return JSON.stringify('));
    return JSON.parse(execute(input, cts, fn));
  }

  it('matches wildcards and plain substrings with 100-per-page pagination and collection filters', () => {
    const documents = [
      ...Array.from({ length: 105 }, (_, i) => ({ uri: `/orders/item-${String(i).padStart(3, '0')}.json`, collections: ['sales'] })),
      { uri: '/orders/excluded.xml', collections: ['sales'] },
      { uri: '/archive/item-999.json', collections: ['other'] },
    ];
    const page1 = runSearch({ pattern: '*item-*.json', offset: 0, filter: { collections: ['sales'], mode: 'any' } }, documents);
    expect(page1.uris).toHaveLength(100);
    expect(page1.uris[0]).toBe('/orders/item-000.json');
    expect(page1.hasMore).toBe(true);

    const page2 = runSearch({ pattern: '*item-*.json', offset: 100, filter: { collections: ['sales'], mode: 'any' } }, documents);
    expect(page2.uris).toHaveLength(5);
    expect(page2.uris[0]).toBe('/orders/item-100.json');
    expect(page2.hasMore).toBe(false);

    const plain = runSearch({ pattern: 'excluded', offset: 0, filter: { collections: [], mode: 'any' } }, documents);
    expect(plain.uris).toEqual(['/orders/excluded.xml']);
    expect(plain.hasMore).toBe(false);
  });
});
