import { invoke } from '@tauri-apps/api/core';
import { confirm } from '@tauri-apps/plugin-dialog';
import type { Connection } from './api';

export interface CollectionFilter { collections: string[]; mode: 'any' | 'all' }
export interface CollectionSet extends CollectionFilter { name: string }
export interface UriCursor { start: string; exclusive: boolean }
export interface DocumentEntry { uri: string; name: string; kind: 'folder' | 'document' }
export interface DocumentPage { entries: DocumentEntry[]; nextCursor: UriCursor | null }
export interface CollectionPage { collections: string[]; next: string | null }
export interface UriSearchPage { uris: string[]; hasMore: boolean; offset: number }
export interface DocumentDetail {
  uri: string; format: 'xml' | 'json' | 'text' | 'binary'; content: string;
  collections: string[]; metadata: Record<string, unknown>; permissions: unknown[];
  quality: number | null; timestamp: string | null; properties: string; warnings: string[];
}

export const documentsApi = {
  browse: (connection: Connection, prefix: string, cursor: UriCursor | null, filter: CollectionFilter) =>
    invoke<DocumentPage>('browse_documents', { connection, prefix, cursor, filter }),
  collections: (connection: Connection, prefix: string, after: string | null) =>
    invoke<CollectionPage>('browse_collections', { connection, prefix, after }),
  searchUris: (connection: Connection, pattern: string, offset: number, filter: CollectionFilter) =>
    invoke<UriSearchPage>('search_document_uris', { connection, pattern, offset, filter }),
  inspect: (connection: Connection, uri: string) => invoke<DocumentDetail>('inspect_document', { connection, uri }),
  save: (connection: Connection, uri: string, content: string, expectedTimestamp: string | null) =>
    invoke<{ saved: boolean }>('save_document', { connection, uri, content, expectedTimestamp }),
  delete: (connection: Connection, uri: string, folder: boolean) => invoke<{deleted:number}>('delete_document_path', { connection, uri, folder }),
  confirmDelete: (connection: Connection, uri: string, folder: boolean) => confirm(
    folder
      ? `Permanently delete ALL documents whose URI starts with ${uri} from ${connection.database} on ${connection.server}? This includes documents hidden by collection filters and the document at the folder URI, if one exists.`
      : `Permanently delete ${uri} from ${connection.database} on ${connection.server}?`,
    { title: folder ? 'Delete folder and all documents' : 'Delete document', kind: 'warning', okLabel: folder ? 'Delete all documents' : 'Delete document', cancelLabel: 'Cancel' },
  ),
};

export function readCollectionSets(key: string): CollectionSet[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((set): set is CollectionSet => set &&
      typeof set.name === 'string' && (set.mode === 'any' || set.mode === 'all') &&
      Array.isArray(set.collections) && set.collections.length <= 100 && set.collections.every((item: unknown) => typeof item === 'string')) : [];
  } catch { return []; }
}
