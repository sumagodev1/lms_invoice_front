import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, download, fetchFile, messageOf, saveBlob, type Query } from '../api';
import { useAction } from '../hooks';
import { Failure, Icon, Modal, Notice, useToast } from './ui';

/* Downloads a file behind the session; says so when it fails. */
/* `icon`: in a table row, where only the symbol fits; its text is then read out and shown on hover. */
export function DownloadButton({ path, query, children, className = 'btn ghost sm', icon, label }: { path: string; query?: Query; children?: ReactNode; className?: string; icon?: string; label?: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button type="button" className={icon ? 'icon-btn' : className} aria-label={icon ?? label} title={icon} disabled={busy} onClick={() => void run(() => download(path, query))}>
        <Icon name="download" size={icon ? 17 : 15} /> {icon ? null : busy ? 'Preparing…' : children}
      </button>
      {error ? (
        <span className="err" role="alert">
          {error.message}
        </span>
      ) : null}
    </>
  );
}

/* A PDF shown on the page, exactly as the server stores or draws it, with its download. */
/* `word`: how the same path gives it as a Word file, where it does. */
export function PdfDialog({ title, path, query, word, onClose }: { title: string; path: string; query?: Query; word?: Query; onClose: () => void }) {
  const [file, setFile] = useState<{ blob: Blob; name: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = JSON.stringify(query ?? {});
  useEffect(() => {
    const stop = new AbortController();
    let url = '';
    fetchFile(path, JSON.parse(q) as Query, stop.signal)
      .then((f) => {
        url = URL.createObjectURL(f.blob);
        setFile({ ...f, url });
      })
      .catch((e: unknown) => {
        if (!stop.signal.aborted) setError(messageOf(e));
      });
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, q]);
  return (
    <Modal title={title} onClose={onClose} size="full">
      {error ? <Notice tone="error">{error}</Notice> : file && navigator.pdfViewerEnabled === false ? <Notice tone="info">This browser cannot show a PDF on the page. Download it to open it.</Notice> : file ? <iframe className="pdf" src={`${file.url}#navpanes=0&view=FitH`} title={title} /> : <div className="loading">Loading the PDF…</div>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={onClose}>
          Close
        </button>
        {word ? (
          <DownloadButton path={path} query={word} className="btn ghost">
            Download Word
          </DownloadButton>
        ) : null}
        <button type="button" className="btn" disabled={!file} onClick={() => file && saveBlob(file.blob, file.name)}>
          <Icon name="download" size={16} /> {word ? 'Download PDF' : 'Download'}
        </button>
      </div>
    </Modal>
  );
}

/* An image behind the session (a logo). */
export function PrivateImage({ path, alt, version, className = 'logo-preview' }: { path: string; alt: string; version: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made = '';
    let live = true;
    fetchFile(path)
      .then((f) => {
        if (!live) return;
        made = URL.createObjectURL(f.blob);
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path, version]);
  return url ? <img className={className} src={url} alt={alt} /> : null;
}

const MB = 1024 * 1024;
export const DOCUMENTS = '.pdf,.png,.jpg,.jpeg,.xlsx,.xls,.docx,.doc,.csv';
/* Chooses one file and uploads it at once. */
export function UploadButton({ path, fields, accept = DOCUMENTS, maxMb = 10, children, done, onDone, className = 'btn ghost sm' }: {
  path: string;
  fields?: Record<string, string>;
  accept?: string;
  maxMb?: number;
  children: ReactNode;
  done: string;
  onDone: (r: { data: unknown }) => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const { busy, error, run } = useAction();
  const [tooBig, setTooBig] = useState(false);
  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setTooBig(file.size > maxMb * MB);
    if (file.size > maxMb * MB) return;
    const r = await run(() => api.upload(path, file, fields));
    if (r) {
      toast(done);
      onDone(r);
    }
  };
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : children}
      </button>
      <input ref={input} type="file" hidden accept={accept} data-testid="file" onChange={(e) => void pick(e.target.files?.[0])} />
      {tooBig ? <Notice tone="error">The file is larger than {maxMb} MB.</Notice> : <Failure error={error} />}
    </>
  );
}
export const fileSize = (n: number): string => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/* An issued invoice as PDF (as it was issued) and as Word. `of`: which one, read out where a page has several. */
export function InvoiceFiles({ id, of, className }: { id: string; of?: string; className?: string }) {
  return (
    <>
      {(['PDF', 'Word'] as const).map((kind) => (
        <DownloadButton key={kind} path={`/invoices/${id}/download`} query={kind === 'Word' ? { format: 'docx' } : undefined} className={className} label={of ? `Download ${kind}: ${of}` : undefined}>
          {of ? kind : `Download ${kind}`}
        </DownloadButton>
      ))}
    </>
  );
}
export const InvoicePdf = ({ i, onClose }: { i: { id: string; invoice_number: string }; onClose: () => void }) => (
  <PdfDialog title={`Tax invoice ${i.invoice_number}`} path={`/invoices/${i.id}/download`} query={{ inline: true }} word={{ format: 'docx' }} onClose={onClose} />
);
