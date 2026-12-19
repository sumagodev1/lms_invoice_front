import { useState } from 'react';
import { api } from '../api';
import { DownloadButton, fileSize, UploadButton } from '../components/files';
import { FormDialog, orNull, ReasonDialog, SelectField, TextField, useForm, whole } from '../components/form';
import { Pick } from '../components/filters';
import { Badge, Card, Details, Notice, Ready, useToast } from '../components/ui';
import { count, date, dateTime, label, pct, today } from '../format';
import { useLoad } from '../hooks';
import { useCan, useSession } from '../session';
import type { Batch, StoredDocument, Verification } from '../types';

export const KINDS = ['COMMENCEMENT', 'MID_COURSE', 'COMPLETION', 'CERTIFICATION', 'ASSESSMENT', 'PLACEMENT', 'ATTENDANCE'];
const OTHER = 'SUPPORTING_DOCUMENT';
type Dialog = { is: 'submit' } | { is: 'approve' | 'reject' | 'withdraw'; v: Verification } | { is: 'remove'; d: StoredDocument };

/*
 * The verifications of a batch (PRD §19, §6.2): commencement, mid-course, completion, certification, assessment, placement.
 * Submitted with a date and its documents, then approved or rejected; each decision opens or closes a milestone.
 */
export function Verifications({ batch, onChanged }: { batch: Batch; onChanged: () => void }) {
  const can = useCan();
  const { user } = useSession();
  const toast = useToast();
  const list = useLoad<Verification[]>(`/batches/${batch.id}/verifications`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const reload = () => {
    list.reload();
    onChanged();
  };
  const send = async (path: string, body: unknown) => {
    toast((await api.post(path, body)).message);
    reload();
  };
  const open = batch.status === 'APPROVED';
  const live = new Set((list.data ?? []).filter((v) => v.status === 'SUBMITTED' || v.status === 'APPROVED').map((v) => v.kind));
  const needed = [...new Set(batch.milestones.flatMap((m) => m.needed_verifications))];
  const missing = needed.filter((k) => !live.has(k));
  /* The documents each milestone asks for with this kind of verification. */
  const documentsFor = (kind: string) => {
    const out = new Map<string, string>();
    for (const m of batch.milestones) if (m.needed_verifications.includes(kind)) for (const d of m.required_documents) out.set(d.code, d.label);
    return [...out].map(([value, text]) => ({ value, label: text }));
  };
  return (
    <>
      <Card
        title="Verifications"
        sub={needed.length ? `These are needed before the milestones that ask for them can be invoiced: ${needed.map(label).join(', ')}.` : 'No milestone of this batch needs one: each can be invoiced as soon as its day is reached. They can still be recorded.'}
        actions={
          open && can('verifications.create') ? (
            <button type="button" className="btn" onClick={() => setDialog({ is: 'submit' })}>
              Submit verification
            </button>
          ) : null
        }
      >
        {batch.status === 'DRAFT' ? <Notice tone="info">Verifications can be submitted once the batch is approved.</Notice> : null}
        {open && missing.length ? <p className="muted small">Not submitted yet: {missing.map(label).join(', ')}.</p> : null}
        <Ready of={list}>
          {(rows) =>
            rows.length ? (
              <div style={{ marginTop: 14 }}>
                {rows.map((v) => {
                  const waiting = v.status === 'SUBMITTED';
                  const docs = documentsFor(v.kind);
                  const lacking = docs.filter((d) => !v.documents.some((x) => x.kind === d.value));
                  return (
                    <article key={v.id} className="item-card">
                      <header>
                        <h3 style={{ margin: 0 }}>
                          {label(v.kind)} <Badge status={v.status}>{waiting ? 'Waiting for approval' : undefined}</Badge>
                        </h3>
                        <div className="row-actions">
                          {waiting && can('verifications.approve') ? (
                            <button type="button" className="btn sm" onClick={() => setDialog({ is: 'approve', v })}>
                              Approve
                            </button>
                          ) : null}
                          {waiting && can('verifications.reject') ? (
                            <button type="button" className="btn danger sm" onClick={() => setDialog({ is: 'reject', v })}>
                              Reject
                            </button>
                          ) : null}
                          {(waiting && can('verifications.create', 'verifications.approve')) || (v.status === 'APPROVED' && can('verifications.approve')) ? (
                            <button type="button" className="btn ghost sm" onClick={() => setDialog({ is: 'withdraw', v })}>
                              Withdraw
                            </button>
                          ) : null}
                        </div>
                      </header>
                      <Details
                        items={[
                          ['Date', date(v.event_date)],
                          ['Submitted', `${dateTime(v.submitted_at)} by ${v.submitted_by_name}${v.submitted_by === user?.id ? ' (you)' : ''}`],
                          v.decided_at ? [v.status === 'REJECTED' ? 'Rejected' : 'Approved', `${dateTime(v.decided_at)} by ${v.decided_by_name}`] : null,
                          v.remarks ? ['Remarks', v.remarks] : null,
                          v.decision_reason ? [v.status === 'APPROVED' ? 'Note of the approver' : 'Reason', v.decision_reason] : null,
                          v.placement ? ['Placement', pct(v.placement.placement_percentage)] : null,
                          v.placement ? ['Successful candidates', count(v.placement.successful_candidates)] : null,
                          v.placement ? ['Employed / self-employed / both', `${count(v.placement.employed)} / ${count(v.placement.self_employed)} / ${count(v.placement.in_both)}`] : null,
                        ]}
                      />
                      {v.documents.length || (waiting && can('verifications.create')) ? <h3>Documents</h3> : null}
                      {v.documents.length ? (
                        <ul className="blockers">
                          {v.documents.map((d) => (
                            <li key={d.id}>
                              {docs.find((x) => x.value === d.kind)?.label ?? label(d.kind)}: {d.file_name} <span className="muted">({fileSize(d.size_bytes)})</span>{' '}
                              <DownloadButton path={`/verification-documents/${d.id}/download`} className="link-btn">
                                Download
                              </DownloadButton>{' '}
                              {waiting && can('verifications.create') ? (
                                <button type="button" className="link-btn" onClick={() => setDialog({ is: 'remove', d })}>
                                  Remove
                                </button>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {waiting && lacking.length ? <p className="muted small">Still needed: {lacking.map((d) => d.label).join(', ')}.</p> : null}
                      {waiting && can('verifications.create') ? <AddDocument id={v.id} docs={docs} onDone={reload} /> : null}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty small">No verification has been submitted for this batch.</div>
            )
          }
        </Ready>
      </Card>
      {dialog?.is === 'submit' ? <Submit batch={batch} missing={missing} live={live} onClose={close} onDone={(m) => { toast(m); reload(); }} /> : null}
      {dialog?.is === 'approve' ? (
        <ReasonDialog
          title={`Approve the ${label(dialog.v.kind).toLowerCase()} verification`}
          text={`Dated ${date(dialog.v.event_date)}, submitted by ${dialog.v.submitted_by_name}.`}
          label="Remarks"
          field="remarks"
          optional
          saveLabel="Approve"
          onClose={close}
          save={(remarks) => send(`/verifications/${dialog.v.id}/approve`, { remarks: orNull(remarks) })}
        />
      ) : null}
      {dialog?.is === 'reject' ? (
        <ReasonDialog title={`Reject the ${label(dialog.v.kind).toLowerCase()} verification`} saveLabel="Reject" danger onClose={close} save={(reason) => send(`/verifications/${dialog.v.id}/reject`, { reason })} />
      ) : null}
      {dialog?.is === 'withdraw' ? (
        <ReasonDialog
          title={`Withdraw the ${label(dialog.v.kind).toLowerCase()} verification`}
          text="For a verification entered by mistake. It stays in the history, and a new one can be submitted."
          saveLabel="Withdraw"
          danger
          onClose={close}
          save={(reason) => send(`/verifications/${dialog.v.id}/withdraw`, { reason })}
        />
      ) : null}
      {dialog?.is === 'remove' ? (
        <ReasonDialog
          title={`Remove ${dialog.d.file_name}`}
          saveLabel="Remove document"
          danger
          onClose={close}
          save={async (reason) => {
            toast((await api.del(`/verification-documents/${dialog.d.id}`, { reason })).message);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function AddDocument({ id, docs, onDone }: { id: string; docs: { value: string; label: string }[]; onDone: () => void }) {
  const [kind, setKind] = useState(docs[0]?.value ?? OTHER);
  return (
    <div className="filters" style={{ margin: '12px 0 0' }}>
      <Pick label="Document" value={kind} onChange={setKind} options={[...docs, { value: OTHER, label: 'Other supporting document' }]} />
      <UploadButton path={`/verifications/${id}/documents`} fields={{ kind }} done="Document added" onDone={onDone} className="btn ghost sm clear">
        Choose file and add
      </UploadButton>
    </div>
  );
}

const EMPTY = { kind: '', event_date: today(), remarks: '', 'placement.successful_candidates': '', 'placement.employed': '', 'placement.self_employed': '', 'placement.in_both': '' };
function Submit({ batch, missing, live, onClose, onDone }: { batch: Batch; missing: string[]; live: Set<string>; onClose: () => void; onDone: (message: string) => void }) {
  const form = useForm({ ...EMPTY, kind: missing[0] ?? '' });
  const v = form.values;
  const placement = v.kind === 'PLACEMENT';
  return (
    <FormDialog
      title={`Submit a verification for ${batch.name}`}
      form={form}
      saveLabel="Submit"
      onClose={onClose}
      check={(x): Record<string, string> => (x.kind ? {} : { kind: 'Choose the verification' })}
      save={async () => {
        const r = await api.post(`/batches/${batch.id}/verifications`, {
          kind: v.kind,
          event_date: v.event_date || undefined,
          remarks: orNull(v.remarks),
          ...(placement
            ? {
                placement: {
                  successful_candidates: whole(v['placement.successful_candidates']) ?? undefined,
                  employed: whole(v['placement.employed']) ?? undefined,
                  self_employed: whole(v['placement.self_employed']) ?? undefined,
                  in_both: whole(v['placement.in_both']) ?? 0,
                },
              }
            : {}),
        });
        onDone(`${r.message}. Add its documents below.`);
      }}
    >
      <div className="form-grid">
        <SelectField form={form} name="kind" label="Verification" required empty="Choose" options={KINDS.filter((k) => !live.has(k)).map((k) => ({ value: k, label: missing.includes(k) ? `${label(k)} (needed)` : label(k) }))} />
        <TextField form={form} name="event_date" label="Date" type="date" required hint="The day it took place." />
        {placement ? (
          <>
            <TextField form={form} name="placement.successful_candidates" label="Successful candidates" inputMode="numeric" required />
            <TextField form={form} name="placement.employed" label="Employed" inputMode="numeric" required />
            <TextField form={form} name="placement.self_employed" label="Self-employed" inputMode="numeric" required />
            <TextField form={form} name="placement.in_both" label="Counted in both" inputMode="numeric" hint="Counted once in the placement percentage." />
          </>
        ) : null}
        <TextField form={form} name="remarks" label="Remarks" wide rows={3} maxLength={2000} />
      </div>
    </FormDialog>
  );
}
