import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { date } from '../format';
import { useAction } from '../hooks';
import type { ConfigStatus } from '../types';
import { CheckField, ConfirmDialog, FormDialog, ReasonDialog, useForm } from './form';
import { Badge, Notice, useToast } from './ui';

interface Versioned {
  id: string;
  version: number;
  status: ConfigStatus;
  effective_from: string;
  batches: number;
}

/*
 * The life of a versioned configuration (fees, milestones): a draft is changed freely and activated; an active version is
 * never changed, only copied to a new draft or deactivated with a reason. Batches keep the terms they started with.
 */
export function VersionActions({ c, base, list, back = list, may, dirty, blocked, reload }: {
  c: Versioned;
  base: '/financial-configs' | '/milestone-configs';
  /* The page of the list, and of one configuration under it. */
  list: string;
  /* Where a deleted draft leads, when that is not the list. */
  back?: string;
  may: { configure: boolean; activate: boolean };
  dirty: boolean;
  /* Why it cannot be activated yet. */
  blocked?: string;
  reload: () => void;
}) {
  const go = useNavigate();
  const toast = useToast();
  const copy = useAction();
  const [dialog, setDialog] = useState<'activate' | 'deactivate' | 'delete' | null>(null);
  const close = () => setDialog(null);
  const send = async (path: string, body: unknown) => {
    toast((await api.post(`${base}/${c.id}${path}`, body)).message);
    reload();
  };
  const draft = c.status === 'DRAFT';
  return (
    <>
      <Badge status={c.status} />
      {draft && may.configure ? (
        <button type="button" className="btn danger" onClick={() => setDialog('delete')}>
          Delete draft
        </button>
      ) : null}
      {c.status === 'ACTIVE' && may.activate ? (
        <button type="button" className="btn danger" onClick={() => setDialog('deactivate')}>
          Deactivate
        </button>
      ) : null}
      {!draft && may.configure ? (
        <button
          type="button"
          className="btn"
          disabled={copy.busy}
          onClick={() =>
            void copy.run(async () => {
              const r = await api.post<{ id: string }>(`${base}/${c.id}/new-version`);
              toast(r.message);
              go(`${list}/${r.data.id}`);
            })
          }
        >
          {copy.busy ? 'Creating…' : 'New version'}
        </button>
      ) : null}
      {draft && may.activate ? (
        <button type="button" className="btn" disabled={dirty || !!blocked} title={dirty ? 'Save the changes first' : blocked} onClick={() => setDialog('activate')}>
          Activate
        </button>
      ) : null}
      {copy.error ? <span className="err" role="alert">{copy.error.message}</span> : null}

      {dialog === 'activate' ? <Activate c={c} onClose={close} save={(supersede) => send('/activate', { supersede })} /> : null}
      {dialog === 'deactivate' ? (
        <ReasonDialog
          title={`Deactivate version ${c.version}`}
          text="New batches can no longer use it. Batches that already use it keep their terms."
          saveLabel="Deactivate"
          danger
          onClose={close}
          save={(reason) => send('/deactivate', { reason })}
        />
      ) : null}
      {dialog === 'delete' ? (
        <ConfirmDialog
          title="Delete this draft?"
          yes="Delete draft"
          danger
          onClose={close}
          save={async () => {
            toast((await api.del(`${base}/${c.id}`)).message);
            go(back, { replace: true });
          }}
        >
          <p>It was never in force, so no batch uses it. It cannot be brought back.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function Activate({ c, onClose, save }: { c: Versioned; onClose: () => void; save: (supersede: boolean) => Promise<unknown> }) {
  const form = useForm({ supersede: false });
  return (
    <FormDialog title={`Activate version ${c.version}`} form={form} saveLabel="Activate" onClose={onClose} save={() => save(form.values.supersede)}>
      <div className="dialog-text">
        <p>
          Batches that start on or after {date(c.effective_from)} use it once they are approved. After activation it can no longer be changed.
        </p>
      </div>
      <CheckField form={form} name="supersede" label="End the version now in force on the day before" hint="Needed when another active version covers the same dates." />
    </FormDialog>
  );
}

export const FixedNote = ({ c }: { c: Versioned }) =>
  c.status === 'DRAFT' ? null : (
    <Notice tone="info">
      This version {c.status === 'ACTIVE' ? 'is in force' : 'was in force'} and cannot be changed{c.batches ? `; ${c.batches} ${c.batches === 1 ? 'batch uses' : 'batches use'} it` : ''}. To change something, create a new version.
    </Notice>
  );
