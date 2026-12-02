import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { DocumentViewer } from './DocumentViewer';
import type { DocumentDetail } from './documents-api';

vi.mock('@uiw/react-codemirror', () => ({
  default: ({ value, editable, onChange }: { value: string; editable?: boolean; onChange?: (value: string) => void }) => (
    editable
      ? <textarea data-testid="content" aria-label="Document editor" value={value} onChange={event => onChange?.(event.target.value)} />
      : <pre data-testid="content">{value}</pre>
  ),
}));

const detail = (format: DocumentDetail['format'], content: string, warnings: string[] = []): DocumentDetail => ({
  uri: '/document', format, content, collections: [], metadata: {}, permissions: [], quality: null, timestamp: null, properties: '', warnings,
});

beforeEach(() => {
  vi.restoreAllMocks();
});

it.each([
  ['xml', '<root><a>value</a><b/></root>', '<root>\n  <a>value</a>\n  <b/>\n</root>'],
  ['json', '{"a":{"b":1}}', '{\n  "a": {\n    "b": 1\n  }\n}'],
] as const)('shows formatted %s by default and switches to and from raw', async (format, raw, formatted) => {
  render(<DocumentViewer document={detail(format, raw)} />);
  expect(screen.getByTestId('content')).toHaveTextContent(formatted, { normalizeWhitespace: false });
  await userEvent.click(screen.getByRole('button', { name: 'Raw' }));
  expect(screen.getByTestId('content')).toHaveTextContent(raw, { normalizeWhitespace: false });
  expect(screen.getByRole('button', { name: 'Raw' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'Raw' }));
  expect(screen.getByTestId('content')).toHaveTextContent(formatted, { normalizeWhitespace: false });
});

it('leaves significant XML mixed content intact', () => {
  const raw = '<p>Hello <b>world</b>!</p>';
  render(<DocumentViewer document={detail('xml', raw)} />);
  expect(screen.getByTestId('content')).toHaveTextContent(raw, { normalizeWhitespace: false });
});

it('allows editing and saving document content and reports dirty state', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onDirtyChange = vi.fn();
  render(<DocumentViewer document={detail('json', '{"a":1}')} onSave={onSave} onDirtyChange={onDirtyChange} />);
  expect(screen.getByText(/Read only/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByText(/Editing/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

  const editor = screen.getByLabelText('Document editor');
  fireEvent.change(editor, { target: { value: '{\n  "a": 2\n}' } });
  expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith('{\n  "a": 2\n}'));
  await waitFor(() => expect(screen.getByText(/Read only/)).toBeInTheDocument());
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
});

it('keeps edits on save failure and confirms before discarding dirty edits on cancel', async () => {
  const onSave = vi.fn().mockRejectedValueOnce(new Error('Invalid XML'));
  vi.spyOn(api, 'discardChanges').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<DocumentViewer document={detail('xml', '<root/>')} onSave={onSave} />);
  await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByLabelText('Document editor'), { target: { value: '<root>' } });
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid XML');
  expect(screen.getByLabelText('Document editor')).toHaveValue('<root>');

  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(api.discardChanges).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Document editor')).toHaveValue('<root>');

  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByLabelText('Document editor')).not.toBeInTheDocument());
});

it('does not offer editing for binary or oversized documents', () => {
  const onSave = vi.fn();
  const { rerender } = render(<DocumentViewer document={detail('binary', '')} onSave={onSave} />);
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  rerender(<DocumentViewer document={detail('text', '', ['Content exceeds the 8 MiB viewer limit. Metadata is still available.'])} onSave={onSave} />);
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
});
