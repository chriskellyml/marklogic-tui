// Replace document content while preserving collections, permissions, quality, metadata, and properties.
declareUpdate();
const uri = input.uri;
if (!fn.docAvailable(uri)) throw new Error('Document no longer exists or is not readable: ' + uri);
if (input.expectedTimestamp != null) {
  let current = null;
  try { current = String(xdmp.documentTimestamp(uri)); } catch (_) {}
  if (current !== null && current !== String(input.expectedTimestamp)) {
    throw new Error('Document was modified since it was opened. Refresh to review the latest version before saving.');
  }
}
const doc = cts.doc(uri);
const format = String(doc.documentFormat).toLowerCase();
let node;
if (format === 'xml') {
  const parsed = xdmp.unquote(input.content, '', ['format-xml']);
  if (fn.count(parsed) !== 1) throw new Error('XML content must contain exactly one document.');
  node = fn.head(parsed);
} else if (format === 'json') {
  const parsed = xdmp.unquote(input.content, '', ['format-json']);
  if (fn.count(parsed) !== 1) throw new Error('JSON content must contain exactly one document.');
  node = fn.head(parsed);
} else if (format === 'text') {
  node = fn.head(xdmp.unquote(input.content, '', ['format-text']));
} else {
  throw new Error('Only XML, JSON, and text documents can be edited.');
}
const options = {
  permissions: xdmp.documentGetPermissions(uri),
  collections: xdmp.documentGetCollections(uri),
  quality: xdmp.documentGetQuality(uri),
};
const metadata = xdmp.documentGetMetadata(uri);
if (metadata != null) options.metadata = metadata;
xdmp.documentInsert(uri, node, options);
JSON.stringify({saved: true});
