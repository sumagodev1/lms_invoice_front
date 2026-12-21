import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '../api';
import { PrivateImage, UploadButton } from '../components/files';
import { CheckField, ConfirmDialog, Field, FormBox, FormDialog, orNull, SelectField, TextField, useForm, whole, type Form } from '../components/form';
import { Table } from '../components/table';
import { Badge, Card, Icon, Modal, Notice, OnOff, PageHead, Ready, Tabs, useToast } from '../components/ui';
import { dateTime, label } from '../format';
import { useAction, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { Client, CompanyProfile, JobRow, Settings } from '../types';

const TABS = { company: 'Company profiles', clients: 'Clients', rules: 'Invoicing rules', jobs: 'Background jobs' } as const;
type Tab = keyof typeof TABS;

export function SettingsPage() {
  const view = useFilters(['tab']);
  const tab = (view.values.tab in TABS ? view.values.tab : 'company') as Tab;
  return (
    <>
      <PageHead title="Company and Settings" sub="Who invoices, who is billed, and the rules of the module. Documents already issued keep what they printed." />
      <Tabs name="Settings" value={tab} onChange={(t) => view.set({ tab: t === 'company' ? '' : t })} tabs={(Object.keys(TABS) as Tab[]).map((key) => ({ key, label: TABS[key] }))} />
      {tab === 'company' ? <Companies /> : null}
      {tab === 'clients' ? <Clients /> : null}
      {tab === 'rules' ? <Rules /> : null}
      {tab === 'jobs' ? <Jobs /> : null}
    </>
  );
}

const DefaultBadge = () => <Badge status="APPROVED">Default</Badge>;
function MakeDefault({ path, name, text, onDone }: { path: string; name: string; text: string; onDone: (m: string) => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <>
      <button type="button" className="btn ghost sm" onClick={() => setAsk(true)}>
        Make default
      </button>
      {ask ? (
        <ConfirmDialog title={`Make ${name} the default?`} yes="Make default" onClose={() => setAsk(false)} save={async () => onDone((await api.post(path)).message)}>
          <p>{text}</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/* ── Company profiles: the seller on tax invoices (PRD §10.2) ──────────────────────────────────────────────────────── */
function Companies() {
  const can = useCan();
  const toast = useToast();
  const may = can('settings.configure');
  const list = useLoad<CompanyProfile[]>('/company-profiles');
  const [edit, setEdit] = useState<CompanyProfile | 'new' | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  const shown = list.data?.find((c) => c.id === logo);
  return (
    <Card
      title="Company profiles"
      sub="The default one is the seller on new tax invoices."
      flush
      actions={
        may ? (
          <button type="button" className="btn" onClick={() => setEdit('new')}>
            <Icon name="plus" size={16} /> Add company
          </button>
        ) : null
      }
    >
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Company profiles"
            rows={rows}
            rowKey={(c) => c.id}
            empty="No company profile yet. An invoice cannot be generated without one."
            columns={[
              { key: 'name', label: 'Company', cell: (c) => (<><b>{c.name}</b> {c.is_default ? <DefaultBadge /> : null}<small>{c.address}</small></>) },
              { key: 'state', label: 'State', cell: (c) => `${c.state} (${c.state_code})` },
              { key: 'gstin', label: 'GSTIN', cell: (c) => c.gstin ?? '–' },
              { key: 'bank', label: 'Bank', cell: (c) => (c.bank_name ? (<>{c.bank_name}<small>{c.bank_ifsc}</small></>) : '–') },
              { key: 'logo', label: 'Logo', cell: (c) => (c.logo_document_id ? <PrivateImage path={`/company-profiles/${c.id}/logo`} version={c.logo_document_id} alt={`Logo of ${c.name}`} className="logo-thumb" /> : 'None') },
              { key: 'status', label: 'Status', cell: (c) => <OnOff on={c.is_active} /> },
              ...(may
                ? [
                    {
                      key: 'act',
                      label: 'Actions',
                      cell: (c: CompanyProfile) => (
                        <div className="row-actions">
                          <button type="button" className="btn ghost sm" onClick={() => setEdit(c)}>
                            Edit
                          </button>
                          <button type="button" className="btn ghost sm" onClick={() => setLogo(c.id)}>
                            {c.logo_document_id ? 'Logo' : 'Add logo'}
                          </button>
                          {!c.is_default && c.is_active ? <MakeDefault path={`/company-profiles/${c.id}/make-default`} name={c.name} text="New tax invoices name it as the seller." onDone={done} /> : null}
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Ready>
      {edit ? <CompanyDialog row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={done} reload={list.reload} /> : null}
      {shown ? <LogoDialog c={shown} onClose={() => setLogo(null)} onDone={done} reload={list.reload} /> : null}
    </Card>
  );
}

const COMPANY = {
  name: '', address: '', state: '', state_code: '', country: 'India', gstin: '', pan: '', email: '', phone: '', bank_name: '', bank_account_name: '', bank_account_number: '', bank_ifsc: '', bank_branch: '',
  signatory_name: '', signatory_designation: '', is_active: true,
};
const fill = <T extends object>(empty: T, row: object | null): T => (row ? (Object.fromEntries(Object.entries(empty).map(([k, d]) => [k, (row as Record<string, unknown>)[k] ?? (typeof d === 'boolean' ? d : '')])) as T) : empty);
const bodyOf = (v: object) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && !['name', 'address', 'billing_address', 'state', 'state_code', 'country'].includes(k) ? orNull(x) : x]));

function Place<T extends { state: string; state_code: string; country: string; gstin: string }>({ form: f, gst }: { form: Form<T>; gst: string }) {
  const form = f as unknown as Form<{ state: string; state_code: string; country: string; gstin: string }>;
  return (
    <>
      <TextField form={form} name="state" label="State" required maxLength={60} />
      <TextField form={form} name="state_code" label="GST state code" required inputMode="numeric" maxLength={2} hint="Two digits, for example 27 for Maharashtra. Decides CGST + SGST or IGST." />
      <TextField form={form} name="country" label="Country" required maxLength={60} />
      <TextField form={form} name="gstin" label={gst} upper maxLength={15} />
    </>
  );
}

function CompanyDialog({ row, onClose, onDone, reload }: { row: CompanyProfile | null; onClose: () => void; onDone: (m: string) => void; reload: () => void }) {
  const form = useForm(fill(COMPANY, row));
  const [logo, setLogo] = useState<File | null>(null);
  /* Saved, but its logo was not: trying again changes this company and does not add it twice. */
  const saved = useRef(row?.id ?? null);
  const save = async () => {
    const r = saved.current ? await api.put<CompanyProfile>(`/company-profiles/${saved.current}`, bodyOf(form.values)) : await api.post<CompanyProfile>('/company-profiles', bodyOf(form.values));
    saved.current = r.data.id;
    if (logo) {
      try {
        await api.upload(`/company-profiles/${r.data.id}/logo`, logo);
      } catch (e) {
        reload();
        throw new Error(`The company is saved, but not its logo: ${messageOf(e)}`);
      }
    }
    onDone(logo ? `${r.message}, with its logo` : r.message);
  };
  return (
    <FormDialog title={row ? `Edit ${row.name}` : 'Add company profile'} size="wide" form={form} onClose={onClose} save={save}>
      <div className="form-grid">
        <LogoField row={row} file={logo} pick={setLogo} />
        <TextField form={form} name="name" label="Company name" required wide maxLength={200} />
        <TextField form={form} name="address" label="Registered address" required wide rows={3} maxLength={600} />
        <Place form={form} gst="GSTIN" />
        <TextField form={form} name="pan" label="PAN" upper maxLength={10} />
        <TextField form={form} name="phone" label="Phone" maxLength={40} />
        <TextField form={form} name="email" label="Email" maxLength={200} />
      </div>
      <h3 style={{ margin: '18px 0 8px' }}>Bank, as printed on invoices</h3>
      <div className="form-grid">
        <TextField form={form} name="bank_name" label="Bank name" maxLength={120} />
        <TextField form={form} name="bank_branch" label="Branch" maxLength={200} />
        <TextField form={form} name="bank_account_name" label="Account name" maxLength={200} />
        <TextField form={form} name="bank_account_number" label="Account number" maxLength={34} />
        <TextField form={form} name="bank_ifsc" label="IFSC code" upper maxLength={11} />
      </div>
      <h3 style={{ margin: '18px 0 8px' }}>Signature</h3>
      <div className="form-grid">
        <TextField form={form} name="signatory_name" label="Signatory name" maxLength={120} />
        <TextField form={form} name="signatory_designation" label="Signatory designation" maxLength={120} />
        <CheckField form={form} name="is_active" label="Active" />
      </div>
    </FormDialog>
  );
}

const LOGO_HINT = 'PNG or JPG, at most 2 MB. Printed at the top left of new invoices; those already issued do not change.';
/* The logo in the company's form: chosen here, sent when the form is saved. */
function LogoField({ row, file, pick }: { row: CompanyProfile | null; file: File | null; pick: (f: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  const choose = (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    const no = !/\.(png|jpe?g)$/i.test(f.name) ? 'The logo must be a PNG or JPG file.' : f.size > 2 * 1024 * 1024 ? 'The logo is larger than 2 MB.' : null;
    setWrong(no);
    if (!no) pick(f);
  };
  const has = !!file || !!row?.logo_document_id;
  return (
    <div className="field wide">
      <span id="logo-label" className="label">Logo on the invoice</span>
      <div className="logo-field" role="group" aria-labelledby="logo-label" aria-describedby="logo-hint">
        {url ? <img className="logo-preview" src={url} alt="The logo chosen" /> : row?.logo_document_id ? <PrivateImage path={`/company-profiles/${row.id}/logo`} version={row.logo_document_id} alt={`Logo of ${row.name}`} /> : null}
        <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>
          {has ? 'Choose another logo' : 'Choose a logo'}
        </button>
        {file ? (
          <button type="button" className="link-btn" onClick={() => pick(null)}>
            Do not use {file.name}
          </button>
        ) : null}
        <input ref={input} type="file" hidden accept=".png,.jpg,.jpeg" data-testid="logo-file" onChange={(e) => choose(e.target.files?.[0])} />
      </div>
      {wrong ? <span className="err" role="alert">{wrong}</span> : null}
      <span id="logo-hint" className="hint">{LOGO_HINT}</span>
    </div>
  );
}

function LogoDialog({ c, onClose, onDone, reload }: { c: CompanyProfile; onClose: () => void; onDone: (m: string) => void; reload: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title={`Logo of ${c.name}`} onClose={onClose}>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <p className="dialog-text">{c.logo_document_id ? <PrivateImage path={`/company-profiles/${c.id}/logo`} version={c.logo_document_id} alt={`Logo of ${c.name}`} /> : 'No logo yet.'}</p>
      <p className="hint">{LOGO_HINT}</p>
      <div className="actions">
        {c.logo_document_id ? (
          <button type="button" className="btn danger" disabled={busy} onClick={() => void run(async () => onDone((await api.del(`/company-profiles/${c.id}/logo`)).message))}>
            Remove logo
          </button>
        ) : null}
        <UploadButton path={`/company-profiles/${c.id}/logo`} accept=".png,.jpg,.jpeg" maxMb={2} done="Logo saved" onDone={reload} className="btn">
          {c.logo_document_id ? 'Change logo' : 'Add logo'}
        </UploadButton>
      </div>
    </Modal>
  );
}

/* ── Clients: Bill To (PRD §10.3) ──────────────────────────────────────────────────────────────────────────────────── */
const CLIENT = { name: '', billing_address: '', state: '', state_code: '', country: 'India', gstin: '', buyer_name: '', vendor_code: '', engagement_order: '', is_active: true };
function Clients() {
  const can = useCan();
  const toast = useToast();
  const may = can('settings.configure');
  const list = useLoad<Client[]>('/clients');
  const [edit, setEdit] = useState<Client | 'new' | null>(null);
  const done = (m: string) => {
    toast(m);
    list.reload();
  };
  return (
    <Card
      title="Clients"
      sub="Who is billed. The default one is used for a batch that names none."
      flush
      actions={
        may ? (
          <button type="button" className="btn" onClick={() => setEdit('new')}>
            <Icon name="plus" size={16} /> Add client
          </button>
        ) : null
      }
    >
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Clients"
            rows={rows}
            rowKey={(c) => c.id}
            empty="No client yet. An invoice cannot be generated without one."
            columns={[
              { key: 'name', label: 'Client', cell: (c) => (<><b>{c.name}</b> {c.is_default ? <DefaultBadge /> : null}<small>{c.billing_address}</small></>) },
              { key: 'state', label: 'State', cell: (c) => `${c.state} (${c.state_code})` },
              { key: 'gstin', label: 'GST number', cell: (c) => c.gstin ?? '–' },
              { key: 'buyer', label: 'Buyer', cell: (c) => c.buyer_name ?? '–' },
              { key: 'vendor', label: 'Vendor code', cell: (c) => c.vendor_code ?? '–' },
              { key: 'status', label: 'Status', cell: (c) => <OnOff on={c.is_active} /> },
              ...(may
                ? [
                    {
                      key: 'act',
                      label: 'Actions',
                      cell: (c: Client) => (
                        <div className="row-actions">
                          <button type="button" className="btn ghost sm" onClick={() => setEdit(c)}>
                            Edit
                          </button>
                          {!c.is_default && c.is_active ? <MakeDefault path={`/clients/${c.id}/make-default`} name={c.name} text="New invoices of batches that name no client are billed to it." onDone={done} /> : null}
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Ready>
      {edit ? <ClientDialog row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={done} /> : null}
    </Card>
  );
}

function ClientDialog({ row, onClose, onDone }: { row: Client | null; onClose: () => void; onDone: (m: string) => void }) {
  const form = useForm(fill(CLIENT, row));
  return (
    <FormDialog title={row ? `Edit ${row.name}` : 'Add client'} size="wide" form={form} onClose={onClose} save={async () => onDone((row ? await api.put(`/clients/${row.id}`, bodyOf(form.values)) : await api.post('/clients', bodyOf(form.values))).message)}>
      <div className="form-grid">
        <TextField form={form} name="name" label="Client name" required wide maxLength={200} />
        <TextField form={form} name="billing_address" label="Billing address" required wide rows={3} maxLength={600} />
        <Place form={form} gst="GST number" />
        <TextField form={form} name="buyer_name" label="Buyer name" maxLength={200} hint="Printed only when it is filled in." />
        <TextField form={form} name="vendor_code" label="Vendor code" maxLength={60} />
        <TextField form={form} name="engagement_order" label="Engagement order" wide maxLength={200} hint="The client's order that engages you, printed on its invoices as it is written here, such as WO/2026-27/01 dated 01/12/2026." />
        <CheckField form={form} name="is_active" label="Active" />
      </div>
    </FormDialog>
  );
}

/* ── The rules (docs/OPEN_QUESTIONS.md: a confirmed answer is a change here, not in code) ──────────────────────────── */
function Rules() {
  const settings = useLoad<Settings>('/settings');
  return <Ready of={settings}>{(s) => <RulesForm s={s} put={settings.put} />}</Ready>;
}
function RulesForm({ s, put }: { s: Settings; put: (s: Settings) => void }) {
  const can = useCan();
  const toast = useToast();
  const may = can('settings.configure');
  const toForm = (x: Settings) => ({
    ...x,
    upcoming_window_days: String(x.upcoming_window_days),
    payment_terms_days: String(x.payment_terms_days),
    invoice_quantity_default: x.invoice_quantity_default as string,
    po_quantity_basis: x.po_quantity_basis as string,
    invoice_sac_code: x.invoice_sac_code ?? '',
    invoice_terms: x.invoice_terms ?? '',
    invoice_footer: x.invoice_footer ?? '',
    invoice_basis: x.invoice_basis ?? '',
    invoice_declaration: x.invoice_declaration ?? '',
    payment_modes: x.payment_modes.join('\n'),
  });
  const form = useForm(toForm(s));
  const [saved, setSaved] = useState(form.values);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form.values);
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      const v = form.values;
      const all: Record<string, unknown> = {
        ...v,
        upcoming_window_days: whole(v.upcoming_window_days) ?? '',
        payment_terms_days: whole(v.payment_terms_days) ?? '',
        invoice_sac_code: orNull(v.invoice_sac_code),
        invoice_terms: orNull(v.invoice_terms),
        invoice_footer: orNull(v.invoice_footer),
        invoice_basis: orNull(v.invoice_basis),
        invoice_declaration: orNull(v.invoice_declaration),
        payment_modes: v.payment_modes.split(/[\n,]/).map((m) => m.trim().toUpperCase().replace(/\s+/g, '_')).filter(Boolean),
      };
      /* Only what changed, so two people changing different rules do not undo each other. */
      const body = Object.fromEntries(Object.entries(all).filter(([k]) => v[k as keyof typeof v] !== saved[k as keyof typeof saved]));
      try {
        const r = await api.patch<Settings>('/settings', body);
        const now = toForm(r.data);
        form.patch(now);
        form.setErrors({});
        setSaved(now);
        put(r.data);
        toast(r.message);
      } catch (e) {
        const f = (e as { fields?: () => Record<string, string> }).fields?.() ?? {};
        form.setErrors(Object.fromEntries(Object.entries(f).map(([k, m]) => [k.replace(/\.\d+$/, ''), m])));
        throw e;
      }
    });
  return (
    <Card>
      <FormBox
        onSubmit={save}
        error={error}
        shown={Object.keys(form.values).flatMap((k) => [k, ...Array.from({ length: 30 }, (_, i) => `${k}.${i}`)])}
        actions={
          may ? (
            <button className="btn" disabled={busy || !dirty}>
              {busy ? 'Saving…' : dirty ? 'Save rules' : 'Saved'}
            </button>
          ) : null
        }
      >
        <h3 style={{ marginTop: 0 }}>Milestones and quantities</h3>
        <div className="form-grid">
          <TextField form={form} name="upcoming_window_days" label="Upcoming from (days before the expected date)" inputMode="numeric" required disabled={!may} />
          <SelectField form={form} name="invoice_quantity_default" label="First invoice quantity" disabled={!may} options={[{ value: 'APPROVED_ELSE_ORIGINAL', label: 'Approved candidates, else the batch quantity' }, { value: 'ORIGINAL', label: 'The batch quantity' }]} />
          <SelectField form={form} name="po_quantity_basis" label="A purchase order is valued on" disabled={!may} options={[{ value: 'ORIGINAL', label: 'The batch quantity' }, { value: 'APPROVED_ELSE_ORIGINAL', label: 'Approved candidates, else the batch quantity' }]} />
          <CheckField form={form} name="invoice_needs_verification" label="An invoice waits until the verifications of its milestone are approved" disabled={!may} hint="Off: Generate invoice is on as soon as the Annexure's own condition is met, such as its day. A placement milestone always needs its placement figures." />
          <CheckField form={form} name="invoice_references_required" label="An invoice is issued only with its Engagement Order and Batch-wise Order (number and date)" disabled={!may} hint="On: Generate invoice asks for what is empty, and an automatic invoice waits with a notification saying what is missing. Off: an empty reference is printed empty." />
          <CheckField form={form} name="verification_self_approval" label="Who submitted a verification may also approve it" disabled={!may} wide={false} />
        </div>
        <h3>Started courses</h3>
        <div className="form-grid">
          <CheckField form={form} name="configure_each_batch" label="Each started batch is configured on its own" disabled={!may} hint="On: a batch started in IPP waits in Started Courses until someone presses Save and start for it; the Annexure and fee of its course are filled in. Off: once a course has a fee, its later batches start by themselves." />
        </div>
        <h3>Invoices</h3>
        <div className="form-grid">
          <TextField form={form} name="invoice_number_format" label="Invoice number format" required disabled={!may} maxLength={60} hint="{FY} financial year, {YYYY} {YY} {MM} date, {SEQ:4} the counter with 4 digits. GST allows 16 characters in all, such as INV/2026-27/0001." />
          <TextField form={form} name="invoice_sac_code" label="SAC code" inputMode="numeric" disabled={!may} maxLength={6} hint="The accounting code for services, printed on tax invoices. Ask your accountant. A course can have its own." />
          <TextField form={form} name="payment_terms_days" label="Payment due after (days)" inputMode="numeric" required disabled={!may} hint="Unless the milestone says otherwise." />
          <TextField form={form} name="invoice_terms" label="Terms and conditions on invoices" wide rows={5} disabled={!may} maxLength={6000} />
          <TextField form={form} name="invoice_programme" label="Programme on invoices" wide required disabled={!may} maxLength={300} hint="Beside Programme at the top. {COURSE} {ANNEXURE} {DURATION} {PROGRAM} {BATCH} {CENTRE}. A part between dashes whose value is not known is left out." />
          <TextField form={form} name="invoice_basis" label="Basis under the amounts" wide rows={3} disabled={!may} maxLength={1000} hint="{PERCENTAGE} {BATCH} {QUANTITY} {RATE} {RATE_WITH_GST} {UNIT} {MILESTONE} {ANNEXURE} {COURSE} {PROGRAM}. Left out when empty." />
          <TextField form={form} name="invoice_declaration" label="Declaration on invoices" wide rows={2} disabled={!may} maxLength={1000} hint="Left out when empty." />
          <TextField form={form} name="invoice_footer" label="Footer on invoices" wide disabled={!may} maxLength={500} hint="At the foot of each page. When empty, the address of the company." />
        </div>
        <h3>Payments</h3>
        <div className="form-grid">
          <TextField form={form} name="payment_number_format" label="Payment number format" required disabled={!may} maxLength={60} />
          <CheckField form={form} name="payment_allow_overpayment" label="A payment may be more than what is outstanding" disabled={!may} wide={false} />
          <Field label="Payment modes" required error={form.errors.payment_modes} hint="One on each line." wide>
            {(a) => <textarea {...a} className="inp" rows={7} value={form.values.payment_modes} disabled={!may} onChange={(e) => form.set('payment_modes', e.target.value)} />}
          </Field>
        </div>
      </FormBox>
    </Card>
  );
}

/* ── Background jobs ───────────────────────────────────────────────────────────────────────────────────────────────── */
const every = (m: number) => (m === 1 ? 'Every minute' : m === 60 ? 'Every hour' : m % 60 ? `Every ${m} minutes` : `Every ${m / 60} hours`);
function Jobs() {
  const can = useCan();
  const toast = useToast();
  const list = useLoad<JobRow[]>('/jobs');
  const { busy, error, run } = useAction();
  return (
    <Card title="Background jobs" sub="They run by themselves; run one by hand when something must be up to date now." flush>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Background jobs"
            rows={rows}
            rowKey={(j) => j.key}
            empty="There are no background jobs."
            columns={[
              { key: 'label', label: 'Job', cell: (j) => j.label },
              { key: 'every', label: 'Runs', cell: (j) => every(j.every_minutes) },
              { key: 'last', label: 'Last run', nowrap: true, cell: (j) => dateTime(j.last_run?.started_at) },
              { key: 'status', label: 'Result', cell: (j) => (<><Badge status={j.last_run?.status} />{j.last_run?.error ? <small>{j.last_run.error}</small> : null}</>) },
              ...(can('settings.configure')
                ? [
                    {
                      key: 'act',
                      label: 'Actions',
                      cell: (j: JobRow) => (
                        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void run(async () => { toast((await api.post(`/jobs/${j.key}/run`)).message || `${label(j.key)} ran`); list.reload(); })}>
                          Run now
                        </button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Ready>
    </Card>
  );
}
