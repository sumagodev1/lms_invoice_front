import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { PdfDialog, PrivateImage, UploadButton } from '../components/files';
import { Pick } from '../components/filters';
import { CheckField, ConfirmDialog, FormBox, FormDialog, orNull, ReasonDialog, SelectField, TextField, useForm, type Form } from '../components/form';
import { HistoryTable } from '../components/history';
import { Table } from '../components/table';
import { Badge, Card, Details, Icon, Notice, PageHead, Ready, useToast } from '../components/ui';
import { count, dateTime } from '../format';
import { useAction, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, BatchListRow, HistoryRow, PoContent, PoTemplate, PoTemplateFull, PoTemplateVersion, Program } from '../types';

const scopeOf = (t: { annexure_name: string | null; program_name: string | null }) => [t.annexure_name, t.program_name].filter(Boolean).join(', ') || 'Every batch';

/* ── Templates (PRD §11.1–11.4) ────────────────────────────────────────────────────────────────────────────────────── */
export function TemplateList() {
  const can = useCan();
  const list = useLoad<PoTemplate[]>('/po-templates');
  return (
    <>
      <PageHead
        title="PO Templates"
        sub="How purchase orders look and what they say. The active version of the closest scope is used for a new PO."
        actions={
          can('po_templates.configure') ? (
            <Link className="btn" to="/po-templates/new">
              <Icon name="plus" size={16} /> New template
            </Link>
          ) : null
        }
      />
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="PO templates"
            rows={rows}
            rowKey={(t) => t.id}
            empty="There is no PO template yet. A purchase order needs one."
            columns={[
              { key: 'name', label: 'Template', cell: (t) => (<><Link to={`/po-templates/${t.id}`}>{t.name}</Link><small>{t.code}</small></>) },
              { key: 'scope', label: 'Used for', cell: scopeOf },
              { key: 'active', label: 'Active version', cell: (t) => (t.active_version ? (<>Version {t.active_version.version}<small>since {dateTime(t.active_version.activated_at)}</small></>) : <Badge status="DRAFT">None active</Badge>) },
              { key: 'latest', label: 'Versions', num: true, cell: (t) => count(t.latest_version) },
              { key: 'orders', label: 'POs made', num: true, cell: (t) => count(t.purchase_orders) },
            ]}
          />
        )}
      </Ready>
    </>
  );
}

/* ── One template with its versions ────────────────────────────────────────────────────────────────────────────────── */
export function TemplatePage() {
  const { id } = useParams();
  const can = useCan();
  const go = useNavigate();
  const toast = useToast();
  const template = useLoad<PoTemplateFull>(`/po-templates/${id}`);
  const history = useLoad<HistoryRow[]>(can('po_templates.view_history') ? `/po-templates/${id}/history` : null);
  const [dialog, setDialog] = useState<'rename' | 'remove' | null>(null);
  const copy = useAction();
  const newVersion = (from?: string) =>
    void copy.run(async () => {
      const r = await api.post<{ id: string }>(`/po-templates/${id}/versions`, from ? { from_version_id: from } : {});
      toast(r.message);
      go(`/po-template-versions/${r.data.id}`);
    });
  return (
    <Ready of={template}>
      {(t) => (
        <>
          <PageHead
            title={t.name}
            sub={`${t.code}. Used for: ${scopeOf(t)}`}
            back={{ to: '/po-templates', label: 'PO templates' }}
            actions={
              can('po_templates.configure') ? (
                <>
                  {!t.active_version ? (
                    <button type="button" className="btn danger" onClick={() => setDialog('remove')}>
                      Remove
                    </button>
                  ) : null}
                  <button type="button" className="btn ghost" onClick={() => setDialog('rename')}>
                    Rename
                  </button>
                  <button type="button" className="btn" onClick={() => newVersion()} disabled={copy.busy}>
                    {copy.busy ? 'Creating…' : 'New version'}
                  </button>
                </>
              ) : null
            }
          />
          {copy.error ? <Notice tone="error">{copy.error.message}</Notice> : null}
          {t.description ? <p className="dialog-text">{t.description}</p> : null}
          <Card title="Versions" sub="A version that was activated is never changed; a change is a new version." flush>
            <Table
              caption="Versions"
              rows={t.versions}
              rowKey={(v) => v.id}
              empty="No versions."
              columns={[
                { key: 'version', label: 'Version', cell: (v) => <Link to={`/po-template-versions/${v.id}`}>Version {v.version}</Link> },
                { key: 'title', label: 'Title', cell: (v) => v.title },
                { key: 'format', label: 'Number format', cell: (v) => v.number_format },
                { key: 'status', label: 'Status', cell: (v) => <Badge status={v.status} /> },
                { key: 'activated', label: 'Activated', cell: (v) => (v.activated_at ? `${dateTime(v.activated_at)} by ${v.activated_by_name}` : '–') },
                { key: 'orders', label: 'POs made', num: true, cell: (v) => count(v.purchase_orders) },
                ...(can('po_templates.configure')
                  ? [
                      {
                        key: 'copy',
                        label: 'Copy',
                        cell: (v: PoTemplateFull['versions'][number]) => (
                          <button type="button" className="btn ghost sm" disabled={copy.busy} onClick={() => newVersion(v.id)}>
                            Copy to a new version
                          </button>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </Card>
          {can('po_templates.view_history') ? (
            <Card title="History" flush>
              <Ready of={history}>{(rows) => <HistoryTable rows={rows} caption="History of the template" />}</Ready>
            </Card>
          ) : null}
          {dialog === 'rename' ? (
            <RenameDialog
              t={t}
              onClose={() => setDialog(null)}
              onDone={(m) => {
                toast(m);
                template.reload();
                history.reload();
              }}
            />
          ) : null}
          {dialog === 'remove' ? (
            <ReasonDialog
              title={`Remove ${t.name}`}
              text="The template leaves the list. The purchase orders made with it keep it."
              saveLabel="Remove template"
              danger
              onClose={() => setDialog(null)}
              save={async (reason) => {
                toast((await api.del(`/po-templates/${t.id}`, { reason })).message);
                go('/po-templates', { replace: true });
              }}
            />
          ) : null}
        </>
      )}
    </Ready>
  );
}

function RenameDialog({ t, onClose, onDone }: { t: PoTemplateFull; onClose: () => void; onDone: (m: string) => void }) {
  const form = useForm({ name: t.name, description: t.description ?? '' });
  return (
    <FormDialog title="Rename the template" form={form} onClose={onClose} save={async () => onDone((await api.patch(`/po-templates/${t.id}`, { name: form.values.name, description: orNull(form.values.description) })).message)}>
      <div className="form-grid">
        <TextField form={form} name="name" label="Template name" required wide maxLength={120} />
        <TextField form={form} name="description" label="Description" wide rows={3} maxLength={1000} />
      </div>
    </FormDialog>
  );
}

/* ── What a version prints ─────────────────────────────────────────────────────────────────────────────────────────── */
const FIELDS: [string, string][] = [
  ['PROGRAM', 'Program'],
  ['COURSE', 'Course'],
  ['BATCH', 'Batch'],
  ['CENTRE', 'Centre'],
  ['ANNEXURE', 'Annexure type'],
  ['BATCH_QUANTITY', 'Batch quantity'],
  ['APPROVED_QUANTITY', 'Approved candidates'],
  ['START_DATE', 'Batch start date'],
  ['END_DATE', 'Batch end date'],
  ['DURATION', 'Course duration'],
  ['CLIENT_PO_NUMBER', 'Client PO number'],
  ['BATCH_REFERENCE', 'Batch reference (third party)'],
];
const TEXTS = [
  'company_gstin', 'company_contact', 'recipient_name', 'recipient_address', 'recipient_gstin', 'intro_text', 'terms_and_conditions', 'signatory_name', 'signatory_designation', 'footer_text', 'notes',
] as const;
type Nullable = (typeof TEXTS)[number];
type ContentForm = Omit<PoContent, Nullable> & Record<Nullable, string>;
const EMPTY: ContentForm = {
  title: 'PURCHASE ORDER',
  company_name: '',
  company_address: '',
  number_format: 'SARTHI/PO/{FY}/{SEQ:4}',
  batch_fields: ['PROGRAM', 'COURSE', 'BATCH', 'ANNEXURE', 'BATCH_QUANTITY', 'START_DATE', 'END_DATE'],
  show_financial_details: true,
  show_gst: true,
  show_milestone_schedule: true,
  ...(Object.fromEntries(TEXTS.map((k) => [k, ''])) as Record<Nullable, string>),
};
const CONTENT_KEYS = Object.keys(EMPTY) as (keyof ContentForm)[];
const fromVersion = (v: PoTemplateVersion): ContentForm => Object.fromEntries(CONTENT_KEYS.map((k) => [k, v[k] ?? ''])) as unknown as ContentForm;
const toBody = (v: ContentForm): PoContent => ({ ...(Object.fromEntries(CONTENT_KEYS.map((k) => [k, v[k]])) as unknown as PoContent), ...(Object.fromEntries(TEXTS.map((k) => [k, orNull(v[k])])) as Record<Nullable, string | null>) });

function ContentFields<T extends ContentForm>({ form, disabled }: { form: Form<T>; disabled?: boolean }) {
  const f = form as unknown as Form<ContentForm>;
  const chosen = f.values.batch_fields;
  const toggle = (key: string) => f.set('batch_fields', chosen.includes(key) ? chosen.filter((k) => k !== key) : FIELDS.map(([k]) => k).filter((k) => k === key || chosen.includes(k)));
  return (
    <>
      <h3>Heading and company</h3>
      <div className="form-grid">
        <TextField form={f} name="title" label="Title" required disabled={disabled} maxLength={60} />
        <TextField form={f} name="number_format" label="PO number format" required disabled={disabled} maxLength={60} hint="{FY} financial year, {YYYY} {YY} {MM} date, {SEQ:4} the counter with 4 digits." />
        <TextField form={f} name="company_name" label="Company name" required disabled={disabled} maxLength={200} />
        <TextField form={f} name="company_gstin" label="Company GSTIN" upper disabled={disabled} maxLength={15} />
        <TextField form={f} name="company_address" label="Company address" required rows={3} wide disabled={disabled} maxLength={600} />
        <TextField form={f} name="company_contact" label="Company contact" wide disabled={disabled} maxLength={300} hint="Phone, email or website, printed under the address." />
      </div>
      <h3>Addressed to</h3>
      <div className="form-grid">
        <TextField form={f} name="recipient_name" label="Name" disabled={disabled} maxLength={200} />
        <TextField form={f} name="recipient_gstin" label="GSTIN" upper disabled={disabled} maxLength={15} />
        <TextField form={f} name="recipient_address" label="Address" rows={3} wide disabled={disabled} maxLength={600} />
      </div>
      <h3>Content</h3>
      <div className="form-grid">
        <TextField form={f} name="intro_text" label="Introduction" rows={3} wide disabled={disabled} maxLength={2000} />
        <fieldset className="wide" disabled={disabled}>
          <legend>Batch details to print</legend>
          <div className="checks">
            {FIELDS.map(([key, name]) => (
              <label key={key}>
                <input type="checkbox" checked={chosen.includes(key)} onChange={() => toggle(key)} /> {name}
              </label>
            ))}
          </div>
          {f.errors.batch_fields ? <span className="err" role="alert">{f.errors.batch_fields}</span> : null}
        </fieldset>
        <CheckField form={f} name="show_financial_details" label="Print the fee and the amounts" disabled={disabled} />
        <CheckField form={f} name="show_gst" label="Print GST" disabled={disabled} />
        <CheckField form={f} name="show_milestone_schedule" label="Print the milestone schedule" disabled={disabled} />
        <TextField form={f} name="terms_and_conditions" label="Terms and conditions" rows={7} wide disabled={disabled} maxLength={6000} />
      </div>
      <h3>Signature and footer</h3>
      <div className="form-grid">
        <TextField form={f} name="signatory_name" label="Signatory name" disabled={disabled} maxLength={120} />
        <TextField form={f} name="signatory_designation" label="Signatory designation" disabled={disabled} maxLength={120} />
        <TextField form={f} name="footer_text" label="Footer" wide disabled={disabled} maxLength={500} />
        <TextField form={f} name="notes" label="Notes for the team" rows={2} wide disabled={disabled} maxLength={2000} hint="Not printed." />
      </div>
    </>
  );
}

export function TemplateNew() {
  const go = useNavigate();
  const toast = useToast();
  const annexures = useLoad<AnnexureType[]>(useCan()('annexure_config.view', 'batches.view', 'financial_config.view', 'milestone_config.view') ? '/annexure-types' : null);
  const programs = useLoad<Program[]>(useCan()('masters.view', 'batches.view', 'financial_config.view') ? '/programs' : null);
  const form = useForm({ code: '', name: '', description: '', annexure_type_id: '', program_id: '', ...EMPTY });
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      const v = form.values;
      try {
        const r = await api.post<PoTemplateFull>('/po-templates', {
          code: v.code,
          name: v.name,
          description: orNull(v.description),
          annexure_type_id: v.annexure_type_id || null,
          program_id: v.program_id || null,
          content: toBody(v),
        });
        toast(r.message);
        go(`/po-templates/${r.data.id}`);
      } catch (e) {
        form.setErrors(strip((e as { fields?: () => Record<string, string> }).fields?.() ?? {}));
        throw e;
      }
    });
  return (
    <>
      <PageHead title="New PO template" sub="Saved as a draft, version 1. It is used once it is activated." back={{ to: '/po-templates', label: 'PO templates' }} />
      <Card>
        <FormBox
          onSubmit={save}
          error={error}
          shown={[...Object.keys(form.values), ...CONTENT_KEYS.map((k) => `content.${k}`)]}
          actions={
            <>
              <Link className="btn ghost" to="/po-templates">
                Cancel
              </Link>
              <button className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save draft'}
              </button>
            </>
          }
        >
          <div className="form-grid">
            <TextField form={form} name="name" label="Template name" required maxLength={120} />
            <TextField form={form} name="code" label="Code" required upper maxLength={30} hint="Letters, digits, - or _. It never changes." />
            <SelectField form={form} name="annexure_type_id" label="For Annexure" empty="Both Annexures" options={(annexures.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
            <SelectField form={form} name="program_id" label="For program" empty="Every program" options={(programs.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
            <TextField form={form} name="description" label="Description" wide rows={2} maxLength={1000} />
          </div>
          <ContentFields form={form} />
        </FormBox>
      </Card>
    </>
  );
}
/* content.title → title, to show the message at its field. */
const strip = (e: Record<string, string>) => Object.fromEntries(Object.entries(e).map(([k, m]) => [k.replace(/^content\./, ''), m]));

/* ── One version: edited while a draft, activated, previewed ───────────────────────────────────────────────────────── */
export function TemplateVersionPage() {
  const { id } = useParams();
  const version = useLoad<PoTemplateVersion>(`/po-template-versions/${id}`);
  return <Ready of={version}>{(v) => <Version key={`${v.id} ${v.status}`} v={v} reload={version.reload} />}</Ready>;
}

function Version({ v, reload }: { v: PoTemplateVersion; reload: () => void }) {
  const can = useCan();
  const go = useNavigate();
  const toast = useToast();
  const draft = v.status === 'DRAFT';
  const editable = draft && can('po_templates.configure');
  const form = useForm<ContentForm>(fromVersion(v));
  const [saved, setSaved] = useState(form.values);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form.values);
  const batches = useLoad<BatchListRow[]>(can('batches.view') ? '/batches' : null, { status: 'APPROVED', limit: 200 });
  const [sample, setSample] = useState('');
  const [dialog, setDialog] = useState<'preview' | 'activate' | 'deactivate' | 'delete' | null>(null);
  const close = () => setDialog(null);
  const { busy, error, run } = useAction();
  const logo = useAction();
  const save = () =>
    run(async () => {
      try {
        const r = await api.put<PoTemplateVersion>(`/po-template-versions/${v.id}`, toBody(form.values));
        form.setErrors({});
        setSaved(form.values);
        toast(r.message);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  return (
    <>
      <PageHead
        title={`${v.template_name}, version ${v.version}`}
        sub={draft ? 'A draft: it can be changed until it is activated.' : 'This version was activated and can no longer be changed. Copy it to a new version to change it.'}
        back={{ to: `/po-templates/${v.template_id}`, label: v.template_name }}
        actions={
          <>
            <Badge status={v.status} />
            {editable ? (
              <button type="button" className="btn danger" onClick={() => setDialog('delete')}>
                Delete draft
              </button>
            ) : null}
            {v.status === 'ACTIVE' && can('po_templates.activate') ? (
              <button type="button" className="btn danger" onClick={() => setDialog('deactivate')}>
                Deactivate
              </button>
            ) : null}
            {v.status !== 'ACTIVE' && can('po_templates.activate') ? (
              <button type="button" className="btn" onClick={() => setDialog('activate')} disabled={dirty} title={dirty ? 'Save the changes first' : undefined}>
                Activate
              </button>
            ) : null}
          </>
        }
      />
      <div className="cols wide-left">
        <Card>
          <FormBox
            onSubmit={save}
            error={error}
            shown={CONTENT_KEYS}
            actions={
              editable ? (
                <button className="btn" disabled={busy || !dirty}>
                  {busy ? 'Saving…' : dirty ? 'Save draft' : 'Saved'}
                </button>
              ) : null
            }
          >
            <ContentFields form={form} disabled={!editable} />
          </FormBox>
        </Card>
        <div>
          <Card title="Preview" sub="The PDF as a new PO would look. Nothing is stored or numbered.">
            {batches.data?.length ? (
              <div className="filters">
                <Pick label="Values from" all="Example values" value={sample} onChange={setSample} options={batches.data.map((b) => ({ value: b.id, label: b.name }))} />
              </div>
            ) : null}
            {dirty ? <p className="muted small dialog-text">The preview shows the saved draft, without your latest changes.</p> : null}
            <button type="button" className="btn ghost" onClick={() => setDialog('preview')}>
              Preview the PDF
            </button>
          </Card>
          <Card title="Logo">
            {v.logo_document_id ? <PrivateImage path={`/po-template-versions/${v.id}/logo`} version={v.logo_document_id} alt="Logo of this version" /> : <p className="muted">No logo.</p>}
            {editable ? (
              <div className="row-actions" style={{ marginTop: 12 }}>
                <UploadButton path={`/po-template-versions/${v.id}/logo`} accept=".png,.jpg,.jpeg" maxMb={2} done="Logo saved" onDone={reload}>
                  {v.logo_document_id ? 'Change logo' : 'Add logo'}
                </UploadButton>
                {v.logo_document_id ? (
                  <button
                    type="button"
                    className="btn danger sm"
                    disabled={logo.busy}
                    onClick={() =>
                      void logo.run(async () => {
                        toast((await api.del(`/po-template-versions/${v.id}/logo`)).message);
                        reload();
                      })
                    }
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ) : null}
            {editable ? <p className="hint" style={{ marginTop: 8 }}>PNG or JPG, at most 2 MB.</p> : null}
            {logo.error ? <Notice tone="error">{logo.error.message}</Notice> : null}
          </Card>
          <Card title="Use">
            <Details items={[['Code', v.template_code], ['POs made with this version', count(v.purchase_orders)]]} />
          </Card>
        </div>
      </div>
      {dialog === 'preview' ? <PdfDialog title={`Preview: ${v.template_name}, version ${v.version}`} path={`/po-template-versions/${v.id}/preview`} query={{ batch_id: sample }} onClose={close} /> : null}
      {dialog === 'activate' ? (
        <ReasonDialog
          title={`Activate version ${v.version}`}
          text="New purchase orders of its scope use this version from now on; the version active until now is deactivated. Purchase orders already issued do not change."
          saveLabel="Activate"
          optional
          onClose={close}
          save={async (reason) => {
            toast((await api.post(`/po-template-versions/${v.id}/activate`, { reason: orNull(reason) })).message);
            reload();
          }}
        />
      ) : null}
      {dialog === 'deactivate' ? (
        <ReasonDialog
          title={`Deactivate version ${v.version}`}
          text="No template then applies to its scope until another version is activated."
          saveLabel="Deactivate"
          danger
          onClose={close}
          save={async (reason) => {
            toast((await api.post(`/po-template-versions/${v.id}/deactivate`, { reason })).message);
            reload();
          }}
        />
      ) : null}
      {dialog === 'delete' ? (
        <ConfirmDialog
          title="Delete this draft?"
          yes="Delete draft"
          danger
          onClose={close}
          save={async () => {
            toast((await api.del(`/po-template-versions/${v.id}`)).message);
            go(`/po-templates/${v.template_id}`, { replace: true });
          }}
        >
          <p>
            Version {v.version} was never activated, so no purchase order uses it. It cannot be brought back.
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
