import { useEffect, useMemo, useRef, useState } from 'react';
import { useSessionState } from './workbench-sessions';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { xml } from '@codemirror/legacy-modes/mode/xml';
import { foldAll, unfoldAll, foldService, StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';
import { api, errorMessage } from './api';
import type { DocumentDetail } from './documents-api';
import { indentationFold } from './document-folding';
import { formatDocumentJson } from './format-document-json';
import { formatXml } from './log-detail';

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: '#151a20', color: '#dce3ec', fontSize: '12px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: "'SFMono-Regular', Consolas, monospace", lineHeight: '1.6' },
  '.cm-content': { caretColor: '#9dd7c3' },
  '.cm-gutters': { backgroundColor: '#151a20', color: '#718195', borderRight: '1px solid #ffffff10' },
  '.cm-activeLineGutter, .cm-activeLine': { backgroundColor: '#ffffff06' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: '#355b59 !important' },
  '&.cm-focused': { outline: 'none' },
}, { dark: true });
const indentation = foldService.of(indentationFold);
const languages = { json: javascript(), xml: [StreamLanguage.define(xml), indentation], text: indentation };
const highlighting = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.string, color: '#a7cfa9' },
  { tag: tags.propertyName, color: '#a9cfe3' },
  { tag: tags.number, color: '#dec58d' },
  { tag: tags.bool, color: '#bfa5df' },
  { tag: tags.null, color: '#bfa5df' },
  { tag: tags.tagName, color: '#a9d6c3' },
  { tag: tags.attributeName, color: '#a9cfe3' },
  { tag: tags.comment, color: '#8c99ab', fontStyle: 'italic' },
]));

export function DocumentViewer({
  document,
  stateKey = 'documents.viewer',
  onSave,
  onDirtyChange,
}: {
  document: DocumentDetail;
  stateKey?: string;
  onSave?: (content: string) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [tab, setTab] = useSessionState<'content' | 'metadata' | 'properties'>(stateKey + ':tab', 'content');
  const [wrap, setWrap] = useSessionState(stateKey + ':wrap', false);
  const [raw, setRaw] = useSessionState(stateKey + ':raw', false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [baseContent, setBaseContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const editor = useRef<EditorView | null>(null);
  const oversized = document.warnings.some(warning => warning.includes('viewer limit'));
  const canEdit = Boolean(onSave) && document.format !== 'binary' && !oversized;
  const dirty = editing && draft !== baseContent;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => { onDirtyChange?.(false); }, [onDirtyChange]);

  const format = tab === 'metadata' ? 'json' : tab === 'properties' ? 'xml' : document.format === 'binary' ? 'text' : document.format;
  const contentSource = useMemo(() => (
    raw ? document.content
      : document.format === 'json' ? formatDocumentJson(document.content)
      : document.format === 'xml' ? formatXml(document.content)
      : document.content
  ), [document.content, document.format, raw]);
  const source = useMemo(() => tab === 'metadata' ? JSON.stringify({
    uri: document.uri, collections: document.collections, metadata: document.metadata,
    permissions: document.permissions, quality: document.quality, timestamp: document.timestamp,
  }, null, 2) : tab === 'properties' ? document.properties : contentSource, [document, tab, contentSource]);
  const extensions = useMemo(() => [languages[format], highlighting, ...(wrap ? [EditorView.lineWrapping] : [])], [format, wrap]);
  const isEditable = tab === 'content' && editing;

  function startEdit() {
    if (!canEdit) return;
    setBaseContent(contentSource);
    setDraft(contentSource);
    setSaveError('');
    setEditing(true);
    setTab('content');
    requestAnimationFrame(() => editor.current?.focus());
  }

  async function cancelEdit() {
    if (saving) return;
    if (dirty && !await api.discardChanges()) return;
    setEditing(false);
    setSaveError('');
  }

  async function save() {
    if (!onSave || !editing || saving || !dirty) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSave(draft);
      setEditing(false);
      setBaseContent(draft);
    } catch (reason) {
      setSaveError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (editing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  }

  const statusLabel = editing
    ? saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Editing'
    : 'Read only';

  return <div className="document-viewer-body" onKeyDown={handleKeyDown}>
    <div className="document-viewer-heading"><strong title={document.uri}>{document.uri}</strong><span className={dirty ? 'document-status-dirty' : undefined}>{document.format.toUpperCase()} · {statusLabel}</span></div>
    <div className="document-collections" aria-label="Document collections"><span>Collections</span>{document.collections.length ? document.collections.map(uri => <code key={uri} title={uri}>{uri}</code>) : <span>None</span>}</div>
    <div className="document-viewer-toolbar">
      <nav aria-label="Document views">{(['content', 'metadata', 'properties'] as const).map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}</nav>
      <div>
        {tab === 'content' && canEdit && (!editing
          ? <button onClick={startEdit}>Edit</button>
          : <>
            <button className="document-save-button" disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>
            <button disabled={saving} onClick={() => void cancelEdit()}>Cancel</button>
          </>)}
        {tab === 'content' && !editing && (document.format === 'xml' || document.format === 'json') && <button aria-pressed={raw} onClick={() => setRaw(!raw)}>Raw</button>}
        <button onClick={() => { if (editor.current) foldAll(editor.current); }}>Fold all</button>
        <button onClick={() => { if (editor.current) unfoldAll(editor.current); }}>Unfold all</button>
        <button aria-pressed={wrap} onClick={() => setWrap(!wrap)}>Wrap lines</button>
      </div>
    </div>
    {document.warnings.map(warning => <p className="document-warning" key={warning}>{warning}</p>)}
    {saveError && <div className="document-error" role="alert">{saveError}<button onClick={() => setSaveError('')}>Dismiss</button></div>}
    {document.format === 'binary' && tab === 'content' ? <p className="document-empty">Binary content cannot be displayed. Inspect its metadata and properties above.</p> :
      tab === 'properties' && !source ? <p className="document-empty">This document has no properties.</p> :
        <div className="document-code" aria-label={`${tab} viewer`}><CodeMirror key={tab} value={isEditable ? draft : source} height="100%" theme={theme} editable={isEditable && !saving} readOnly={!isEditable || saving} extensions={extensions}
          basicSetup={{ foldGutter: true, lineNumbers: true, highlightActiveLine: isEditable }} onChange={isEditable ? value => { setDraft(value); setSaveError(''); } : undefined} onCreateEditor={view => { editor.current = view; }} /></div>}
  </div>;
}
