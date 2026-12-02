// Wildcard search across the URI lexicon with collection filtering and 100-per-page pagination.
const raw = String(input.pattern || '').trim();
if (!raw) throw new Error('Enter a URI pattern to search');
const pattern = /[*?]/.test(raw) ? raw : '*' + raw + '*';
const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
const queries = input.filter.collections.map(uri => cts.collectionQuery(uri));
const query = input.filter.mode === 'all' ? cts.andQuery(queries) :
  queries.length ? cts.orQuery(queries) : cts.trueQuery();
const matches = cts.uriMatch(
  pattern,
  ['document', 'item-order', 'ascending', 'case-insensitive', 'limit=' + (offset + 101)],
  query
);
const uris = Array.from(fn.subsequence(matches, offset + 1, 101), String);
JSON.stringify({uris: uris.slice(0, 100), hasMore: uris.length > 100, offset});
