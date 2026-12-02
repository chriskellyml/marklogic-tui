import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentsWorkspace, appDatabases } from './DocumentsWorkspace';
import { documentsApi, type DocumentDetail } from './documents-api';
import { api, type Connection } from './api';

vi.mock('./documents-api', async original => ({ ...await original<typeof import('./documents-api')>(), documentsApi: { browse: vi.fn(), collections: vi.fn(), searchUris: vi.fn(), inspect: vi.fn(), save: vi.fn(), delete: vi.fn(), confirmDelete: vi.fn() } }));
vi.mock('./DocumentViewer', () => ({
  DocumentViewer: ({ document, onSave, onDirtyChange }: { document: DocumentDetail; onSave?: (content: string) => Promise<void>; onDirtyChange?: (dirty: boolean) => void }) => (
    <div>
      {document.uri}
      <pre>{document.content}</pre>
      <span>{JSON.stringify(document.metadata)}</span>
      {onSave && <button onClick={() => { void onSave('{"answer":43}'); }}>Mock save</button>}
      {onDirtyChange && <button onClick={() => onDirtyChange(true)}>Mock dirty</button>}
    </div>
  ),
}));
const connection: Connection = { server: 'local', appServer: null, database: 'Content' };
const detail = (uri: string): DocumentDetail => ({ uri, format: 'json', content: '{"answer":42}', collections: ['red'], metadata: { owner: 'team' }, properties: '', permissions: [], quality: 0, timestamp: '123', warnings: [] });

beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  vi.spyOn(api, 'listDatabases').mockResolvedValue({ capturedAt: '2026-01-01', data: ['Content', 'Modules', 'Schemas', 'Triggers'] });
  vi.spyOn(api, 'discardChanges').mockResolvedValue(true);
  vi.mocked(documentsApi.browse).mockResolvedValue({ entries: [{ uri: '/orders/', name: '/orders/', kind: 'folder' }], nextCursor: null });
  vi.mocked(documentsApi.collections).mockResolvedValue({ collections: ['red', 'blue'], next: null });
  vi.mocked(documentsApi.searchUris).mockResolvedValue({ uris: [], hasMore: false, offset: 0 });
  vi.mocked(documentsApi.inspect).mockImplementation(async (_, uri) => detail(uri));
  vi.mocked(documentsApi.save).mockResolvedValue({ saved: true });
  vi.mocked(documentsApi.confirmDelete).mockResolvedValue(true);
  vi.mocked(documentsApi.delete).mockResolvedValue({ deleted: 1 });
});

describe('Documents workspace', () => {
  it('switches the viewer database via labels without changing the connection and directs actions to the selected database', async () => {
    const appConnection = { ...connection, database: 'FS-content' };
    vi.mocked(api.listDatabases).mockResolvedValue({ capturedAt: '2026-01-01', data: ['FS-content', 'FS-schemas', 'FS-modules', 'FS-triggers', 'FS-whatever', 'FS2-content', 'Other-content', 'Security'] });
    vi.mocked(documentsApi.browse).mockResolvedValue({ entries: [{ uri: '/a.json', name: 'a.json', kind: 'document' }], nextCursor: null });
    render(<DocumentsWorkspace active connection={appConnection} />);
    await screen.findByRole('button', { name: 'FS-schemas' });
    const databases = screen.getByRole('group', { name: 'Document databases' });
    expect(within(databases).getAllByRole('button').map(button => button.textContent)).toEqual(['FS-content', 'FS-schemas', 'FS-modules', 'FS-triggers', 'FS-whatever']);
    expect(within(databases).getByRole('button', { name: 'FS-content' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(await screen.findByRole('button', { name: 'a.json' }));
    await screen.findByText('{"answer":42}');
    await userEvent.click(within(databases).getByRole('button', { name: 'FS-schemas' }));
    const selected = { ...appConnection, database: 'FS-schemas' };
    const updatedDatabases = screen.getByRole('group', { name: 'Document databases' });
    expect(within(updatedDatabases).getByRole('button', { name: 'FS-schemas' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(updatedDatabases).getByRole('button', { name: 'FS-modules' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Document viewer')).getByText('Explore your database')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'a.json' }));
    await waitFor(() => expect(documentsApi.inspect).toHaveBeenCalledWith(selected, '/a.json'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete document /a.json' }));
    await waitFor(() => expect(documentsApi.delete).toHaveBeenCalledWith(selected, '/a.json', false));
    expect(appConnection.database).toBe('FS-content');
  });

  it('keeps the current database usable when database discovery fails', async () => {
    vi.mocked(api.listDatabases).mockRejectedValue(new Error('Discovery unavailable'));
    render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByText('Could not load databases'));
    expect(screen.getByText('Discovery unavailable')).toBeVisible();
    expect(within(screen.getByRole('group', { name: 'Document databases' })).getByRole('button', { name: 'Content' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('button', { name: 'Expand /orders/' })).toBeInTheDocument();
  });

  it('keeps ancestor folders expanded after deleting a nested folder', async () => {
    let deleted = false;
    vi.mocked(documentsApi.delete).mockImplementation(async () => { deleted = true; return { deleted: 1 }; });
    vi.mocked(documentsApi.browse).mockImplementation(async (_, prefix) => ({
      entries: prefix === '' ? [{ uri: '/a/', name: '/a/', kind: 'folder' }] :
        prefix === '/a/' ? [{ uri: '/a/b/', name: 'b/', kind: 'folder' }] :
          prefix === '/a/b/' ? [
            ...(!deleted ? [{ uri: '/a/b/remove/', name: 'remove/', kind: 'folder' as const }] : []),
            { uri: '/a/b/keep.json', name: 'keep.json', kind: 'document' },
          ] : [], nextCursor: null,
    }));
    render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Expand /a/' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Expand /a/b/' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete folder /a/b/remove/' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete folder /a/b/remove/' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Expand /a/' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Expand /a/b/' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'keep.json' })).toBeInTheDocument();
  });

  it('focuses a folder and returns to the complete tree', async () => {
    render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Focus /orders/' }));
    await waitFor(() => expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '/orders/', null, { mode: 'any', collections: [] }));
    await userEvent.click(screen.getByRole('button', { name: 'Unfocus /orders/' }));
    await waitFor(() => expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '', null, { mode: 'any', collections: [] }));
  });

  it('confirms folder and document deletes and refreshes after success', async () => {
    vi.mocked(documentsApi.browse).mockResolvedValue({ entries: [{ uri: '/a.json', name: 'a.json', kind: 'document' }, { uri: '/orders/', name: '/orders/', kind: 'folder' }], nextCursor: null });
    render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'a.json' }));
    await screen.findByText('{"answer":42}');
    await userEvent.click(screen.getByRole('button', { name: 'Delete document /a.json' }));
    expect(documentsApi.confirmDelete).toHaveBeenCalledWith(connection, '/a.json', false);
    await waitFor(() => expect(documentsApi.delete).toHaveBeenCalledWith(connection, '/a.json', false));
    expect(await screen.findByText('Explore your database')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete folder /orders/' }));
    await waitFor(() => expect(documentsApi.delete).toHaveBeenCalledWith(connection, '/orders/', true));
    expect(documentsApi.confirmDelete).toHaveBeenCalledWith(connection, '/orders/', true);
  });

  it('does not delete after cancellation and reports delete failures', async () => {
    vi.mocked(documentsApi.confirmDelete).mockResolvedValueOnce(false);
    render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete folder /orders/' }));
    expect(documentsApi.delete).not.toHaveBeenCalled();
    vi.mocked(documentsApi.delete).mockRejectedValueOnce(new Error('Permission denied'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete folder /orders/' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied');
  });
  it('defers requests until opened and drills into paged branches', async () => {
    const view = render(<DocumentsWorkspace active={false} connection={connection} />);
    expect(documentsApi.browse).not.toHaveBeenCalled();
    view.rerender(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Expand /orders/' }));
    expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '/orders/', null, { mode: 'any', collections: [] });
    await userEvent.click(within(screen.getByRole('list', { name: 'Top level URI paths' })).getAllByRole('button', { name: 'Expand /orders/' })[0]);
    vi.mocked(documentsApi.browse).mockResolvedValueOnce({ entries: [{ uri: '/orders/a.json', name: 'a.json', kind: 'document' }], nextCursor: { start: '/orders/a.json', exclusive: true } });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh documents' }));
    await userEvent.click(await screen.findByRole('button', { name: 'a.json' }));
    expect(await screen.findByText('{"answer":42}')).toBeInTheDocument();
    expect(screen.getByText('{"owner":"team"}')).toBeInTheDocument();
    vi.mocked(documentsApi.browse).mockResolvedValueOnce({ entries: [{ uri: '/orders/b.xml', name: 'b.xml', kind: 'document' }], nextCursor: null });
    await userEvent.click(screen.getByRole('button', { name: 'Next paths in root' }));
    expect(await screen.findByRole('button', { name: 'b.xml' })).toBeInTheDocument();
    expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '', { start: '/orders/a.json', exclusive: true }, { mode: 'any', collections: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Previous paths in root' }));
    await waitFor(() => expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '', null, { mode: 'any', collections: [] }));
  });

  it('combines collections with AND, saves sets per database, and restores them', async () => {
    const view = render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(screen.getByText('Choose collections'));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'red' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'blue' }));
    await userEvent.click(screen.getByRole('button', { name: 'All (AND)' }));
    await waitFor(() => expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '', null, { mode: 'all', collections: ['red', 'blue'] }));
    fireEvent.change(screen.getByLabelText('Collection set name'), { target: { value: 'Both colors' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save set' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await userEvent.selectOptions(screen.getByLabelText('Saved collection sets'), 'Both colors');
    expect(screen.getByRole('button', { name: 'All (AND)' })).toHaveAttribute('aria-pressed', 'true');
    view.unmount();
    render(<DocumentsWorkspace active connection={connection} />);
    expect(screen.getByRole('option', { name: 'Both colors' })).toBeInTheDocument();
  });

  it('ignores an old document response after switching databases', async () => {
    vi.mocked(documentsApi.browse).mockResolvedValue({ entries: [{ uri: '/a.json', name: 'a.json', kind: 'document' }], nextCursor: null });
    let finish!: (value: DocumentDetail) => void;
    vi.mocked(documentsApi.inspect).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const view = render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'a.json' }));
    view.rerender(<DocumentsWorkspace active connection={{ ...connection, database: 'Other' }} />);
    await act(async () => finish(detail('/old-response.json')));
    expect(screen.queryByText('/old-response.json')).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('Document viewer')).getByText('Explore your database')).toBeInTheDocument();
  });

  it('shows failed requests and lets users retry paths or enter exact collections', async () => {
    vi.mocked(documentsApi.browse).mockRejectedValueOnce(new Error('URI lexicon disabled'));
    vi.mocked(documentsApi.collections).mockRejectedValueOnce(new Error('Collection lexicon disabled'));
    render(<DocumentsWorkspace active connection={connection} />);
    expect(await screen.findByText('URI lexicon disabled')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry paths' }));
    expect(await screen.findByRole('button', { name: 'Expand /orders/' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('Choose collections'));
    expect(screen.getByText(/Collection lexicon disabled/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Collection prefix or URI'), { target: { value: 'exact/collection' } });
    await userEvent.click(screen.getByRole('button', { name: 'Add URI' }));
    await waitFor(() => expect(documentsApi.browse).toHaveBeenLastCalledWith(connection, '', null, { mode: 'any', collections: ['exact/collection'] }));
  });

  it('shows databases for the selected app even when the app uses the default database name', async () => {
    const appConnection: Connection = { server: 'local', appServer: 'FS', database: 'Documents' };
    vi.mocked(api.listDatabases).mockResolvedValue({
      capturedAt: '2026-01-01',
      data: ['Documents', 'FS', 'FS-content', 'FS-modules', 'FS-schemas', 'FS-triggers', 'FS2-content', 'Other-content', 'Security'],
    });
    render(<DocumentsWorkspace active connection={appConnection} />);
    await screen.findByRole('button', { name: 'FS-modules' });
    const databases = screen.getByRole('group', { name: 'Document databases' });
    expect(within(databases).getAllByRole('button').map(button => button.textContent)).toEqual([
      'Documents', 'FS', 'FS-content', 'FS-modules', 'FS-schemas', 'FS-triggers',
    ]);
  });

  it('paginates expanded folders and searches URIs with wildcards 100 per page', async () => {
    vi.mocked(documentsApi.browse).mockImplementation(async (_, prefix, cursor) => {
      if (prefix === '') return { entries: [{ uri: '/orders/', name: '/orders/', kind: 'folder' }], nextCursor: null };
      if (!cursor) return { entries: [{ uri: '/orders/001.json', name: '001.json', kind: 'document' }], nextCursor: { start: '/orders/001.json', exclusive: true } };
      return { entries: [{ uri: '/orders/101.json', name: '101.json', kind: 'document' }], nextCursor: null };
    });
    vi.mocked(documentsApi.searchUris)
      .mockResolvedValueOnce({ uris: ['/orders/001.json'], hasMore: true, offset: 0 })
      .mockResolvedValueOnce({ uris: ['/orders/101.json'], hasMore: false, offset: 100 });

    render(<DocumentsWorkspace active connection={connection} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Expand /orders/' }));
    expect(await screen.findByRole('button', { name: '001.json' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next paths in /orders/' }));
    expect(await screen.findByRole('button', { name: '101.json' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search URIs'), { target: { value: '*orders*.json' } });
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('button', { name: '/orders/001.json' })).toBeInTheDocument();
    expect(documentsApi.searchUris).toHaveBeenCalledWith(connection, '*orders*.json', 0, { mode: 'any', collections: [] });

    await userEvent.click(screen.getByRole('button', { name: 'Next URI matches' }));
    expect(await screen.findByRole('button', { name: '/orders/101.json' })).toBeInTheDocument();
    expect(documentsApi.searchUris).toHaveBeenLastCalledWith(connection, '*orders*.json', 100, { mode: 'any', collections: [] });

    await userEvent.click(screen.getByRole('button', { name: '/orders/101.json' }));
    await waitFor(() => expect(documentsApi.inspect).toHaveBeenCalledWith(connection, '/orders/101.json'));

    await userEvent.click(screen.getByRole('button', { name: 'Clear URI search' }));
    expect(await screen.findByRole('button', { name: 'Expand /orders/' })).toBeInTheDocument();
  });

  it('matches app server prefixes with suffixes and falls back cleanly when no app is selected', () => {
    const catalog = ['Documents', 'FS-content', 'FS-modules', 'FS-schemas', 'FS2-content', 'Modules', 'Security'];
    expect(appDatabases({ server: 'local', appServer: 'FS-http', database: 'FS-content' }, catalog))
      .toEqual(['FS-content', 'FS-modules', 'FS-schemas']);
    expect(appDatabases({ server: 'local', appServer: null, database: 'Documents' }, catalog))
      .toEqual(catalog);
  });

  it('saves edited documents against the active viewer database and guards unsaved edits', async () => {
    const onDirty = vi.fn();
    vi.mocked(documentsApi.browse).mockResolvedValue({
      entries: [
        { uri: '/a.json', name: 'a.json', kind: 'document' },
        { uri: '/b.json', name: 'b.json', kind: 'document' },
      ],
      nextCursor: null,
    });
    render(<DocumentsWorkspace active connection={connection} onDirty={onDirty} />);
    await userEvent.click(await screen.findByRole('button', { name: 'a.json' }));
    await screen.findByText('{"answer":42}');

    await userEvent.click(screen.getByRole('button', { name: 'Mock dirty' }));
    expect(onDirty).toHaveBeenLastCalledWith(true);

    vi.mocked(api.discardChanges).mockResolvedValueOnce(false);
    await userEvent.click(screen.getByRole('button', { name: 'b.json' }));
    expect(api.discardChanges).toHaveBeenCalledTimes(1);
    expect(screen.getByText('/a.json')).toBeInTheDocument();

    vi.mocked(documentsApi.inspect).mockResolvedValueOnce({ ...detail('/a.json'), content: '{"answer":43}', timestamp: '124' });
    await userEvent.click(screen.getByRole('button', { name: 'Mock save' }));
    await waitFor(() => expect(documentsApi.save).toHaveBeenCalledWith(connection, '/a.json', '{"answer":43}', '123'));
    expect(await screen.findByText('{"answer":43}')).toBeInTheDocument();
  });
});

it('resizes the document sidebar with the keyboard and remembers its width', async () => {
  const app = render(<DocumentsWorkspace active connection={connection} />);
  const handle = screen.getByRole('separator', { name: 'Resize documents sidebar' });
  expect(handle).toHaveAttribute('aria-valuenow', '360');
  handle.focus();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}');
  expect(handle).toHaveAttribute('aria-valuenow', '400');
  expect(screen.getByRole('region', { name: 'Documents workspace' })).toHaveStyle({ gridTemplateColumns: '400px 6px minmax(0,1fr)' });
  app.unmount();
  render(<DocumentsWorkspace active connection={connection} />);
  expect(screen.getByRole('separator', { name: 'Resize documents sidebar' })).toHaveAttribute('aria-valuenow', '400');
});
