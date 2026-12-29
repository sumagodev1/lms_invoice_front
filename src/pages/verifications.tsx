import { useState } from 'react';
import { api } from '../api';
import { DownloadButton, fileSize, UploadButton } from '../components/files';
import { FormDialog, orNull, ReasonDialog, TextField, useForm, whole } from '../components/form';
import { Pick } from '../components/filters';
import { Badge, Card, Details, Notice, Ready, useToast } from '../components/ui';
import { batchText, count, date, dateTime, label, pct, today } from '../format';
import { useLoad } from '../hooks';
import { useCan, useSession } from '../session';
import type { Batch, StoredDocument, Verification } from '../types';

const OTHER = 'SUPPORTING_DOCUMENT';
type Dialog = { is: 'submit' } | { is: 'approve' | 'reject' | 'withdraw'; v: Verification } | { is: 'remove'; d: StoredDocument };

/*
 * The placement of a batch (PRD §6.2, §19): its figures are submitted with a date and documents, then approved or rejected, which
 * opens or closes the placement milestone. Verifications of other kinds, recorded before, are shown and not changed any more.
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
  const live = (list.data ?? []).some((v) => v.kind === 'PLACEMENT' && (v.status === 'SUBMITTED' || v.status === 'APPROVED'));
  const waits = batch.milestones.filter((m) => m.needs_placement);
  /* The documents its milestones ask for with the placement. */
  const docs = [...new Map(waits.flatMap((m) => m.required_documents).map((d) => [d.code, d.label]))].map(([value, text]) => ({ value, label: text }));
  const lackingOf = (v: Verification) => docs.filter((d) => !v.documents.some((x) => x.kind === d.value));
  return (
    <>
      <Card
        title="Placement"
        sub={waits.length ? `Needed before ${waits.map((m) => m.code).join(', ')} can be invoiced.` : 'No milestone of this batch waits for the placement.'}
        actions={
          open && !!list.data && !live && can('verifications.create') ? (
            <button type="button" className="btn" onClick={() => setDialog({ is: 'submit' })}>
              Enter placement
            </button>
          ) : null
        }
      >
        {batch.status === 'DRAFT' ? <Notice tone="info">The placement is entered once the batch is approved.</Notice> : null}
        <Ready of={list}>
          {(rows) =>
            rows.length ? (
              <div style={{ marginTop: 14 }}>
                {rows.map((v) => {
                  /* One of an earlier kind is history. */
                  const now = v.kind === 'PLACEMENT';
                  const waiting = now && v.status === 'SUBMITTED';
                  const lacking = lackingOf(v);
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
                          {(waiting && can('verifications.create', 'verifications.approve')) || (now && v.status === 'APPROVED' && can('verifications.approve')) ? (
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
              <div className="empty small">The placement of this batch has not been entered.</div>
            )
          }
        </Ready>
      </Card>
      {dialog?.is === 'submit' ? <Submit batch={batch} onClose={close} onDone={(m) => { toast(m); reload(); }} /> : null}
      {dialog?.is === 'approve' ? (
        <ReasonDialog
          title={"Approve the placement"}
          text={`Dated ${date(dialog.v.event_date)}, submitted by ${dialog.v.submitted_by_name}.${lackingOf(dialog.v).length ? ` Add first: ${lackingOf(dialog.v).map((d) => d.label).join(', ')}. The invoice cannot be generated without it, and documents cannot be added after the approval.` : ''}`}
          label="Remarks"
          field="remarks"
          optional
          saveLabel="Approve"
          onClose={close}
          save={(remarks) => send(`/verifications/${dialog.v.id}/approve`, { remarks: orNull(remarks) })}
        />
      ) : null}
      {dialog?.is === 'reject' ? (
        <ReasonDialog title={"Reject the placement"} saveLabel="Reject" danger onClose={close} save={(reason) => send(`/verifications/${dialog.v.id}/reject`, { reason })} />
      ) : null}
      {dialog?.is === 'withdraw' ? (
        <ReasonDialog
          title={"Withdraw the placement"}
          text="For a placement entered by mistake. It stays in the history, and a new one can be submitted."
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

const EMPTY = { event_date: today(), remarks: '', 'placement.successful_candidates': '', 'placement.employed': '', 'placement.self_employed': '', 'placement.in_both': '' };
function Submit({ batch, onClose, onDone }: { batch: Batch; onClose: () => void; onDone: (message: string) => void }) {
  const form = useForm(EMPTY);
  const v = form.values;
  return (
    <FormDialog
      title={`Placement of ${batchText(batch)}`}
      form={form}
      saveLabel="Submit"
      onClose={onClose}
      save={async () => {
        const r = await api.post(`/batches/${batch.id}/verifications`, {
          event_date: v.event_date || undefined,
          placement: {
            successful_candidates: whole(v['placement.successful_candidates']) ?? undefined,
            employed: whole(v['placement.employed']) ?? undefined,
            self_employed: whole(v['placement.self_employed']) ?? undefined,
            in_both: whole(v['placement.in_both']) ?? 0,
          },
        });
        onDone(`${r.message}. Add its documents below.`);
      }}
    >
      <div className="form-grid">
        <TextField form={form} name="event_date" label="Date" type="date" required hint="The day of these figures." />
        <TextField form={form} name="placement.successful_candidates" label="Successful candidates" inputMode="numeric" required />
        <TextField form={form} name="placement.employed" label="Employed" inputMode="numeric" required />
        <TextField form={form} name="placement.self_employed" label="Self-employed" inputMode="numeric" required />
        <TextField form={form} name="placement.in_both" label="Counted in both" inputMode="numeric" hint="Counted once in the placement percentage." />
      </div>
    </FormDialog>
  );
}
