import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '../api';
import { PrivateImage } from '../components/files';
import { CheckField, ConfirmDialog, Field, FormBox, FormDialog, orNull, TextField, useForm, whole, type Form } from '../components/form';
import { Table } from '../components/table';
import { Badge, Card, Icon, Notice, OnOff, PageHead, Ready, Tabs, useToast } from '../components/ui';
import { useAction, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { Client, Company, Settings } from '../types';

const TABS = { company: 'Company', clients: 'Clients', rules: 'Invoicing rules' } as const;
type Tab = keyof typeof TABS;

export function SettingsPage() {
  const view = useFilters(['tab']);
  const tab = (view.values.tab in TABS ? view.values.tab : 'company') as Tab;
  return (
    <>
      <PageHead title="Company and Settings" sub="Who invoices, who is billed, and the rules of the module. Documents already issued keep what they printed." />
      <Tabs name="Settings" value={tab} onChange={(t) => view.set({ tab: t === 'company' ? '' : t })} tabs={(Object.keys(TABS) as Tab[]).map((key) => ({ key, label: TABS[key] }))} />
      {tab === 'company' ? <CompanyTab /> : null}
      {tab === 'clients' ? <Clients /> : null}
      {tab === 'rules' ? <Rules /> : null}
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

/* ── The company: the seller on tax invoices (PRD §10.2) ───────────────────────────────────────────────────────────── */
function CompanyTab() {
  const company = useLoad<Company | null>('/company');
  if (!company.data && (company.loading || company.error)) return <Ready of={company}>{() => null}</Ready>;
  /* No company yet is an answer too: the empty form, which stays as it is while it is saved. */
  return <CompanyForm c={company.data} put={company.put} />;
}

const COMPANY = {
  name: '', address: '', state: '', state_code: '', country: 'India', gstin: '', pan: '', email: '', phone: '', bank_name: '', bank_account_name: '', bank_account_number: '', bank_ifsc: '', bank_branch: '',
  signatory_name: '', signatory_designation: '',
};
const fill = <T extends object>(empty: T, row: object | null): T => (row ? (Object.fromEntries(Object.entries(empty).map(([k, d]) => [k, (row as Record<string, unknown>)[k] ?? (typeof d === 'boolean' ? d : '')])) as T) : empty);
const bodyOf = (v: object) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && !['name', 'address', 'billing_address', 'state', 'state_code', 'country'].includes(k) ? orNull(x) : x]));

function Place<T extends { state: string; state_code: string; country: string; gstin: string }>({ form: f, gst, disabled }: { form: Form<T>; gst: string; disabled?: boolean }) {
  const form = f as unknown as Form<{ state: string; state_code: string; country: string; gstin: string }>;
  return (
    <>
      <TextField form={form} name="state" label="State" required disabled={disabled} maxLength={60} />
      <TextField form={form} name="state_code" label="GST state code" required disabled={disabled} inputMode="numeric" maxLength={2} hint="Two digits, for example 27 for Maharashtra. Decides CGST + SGST or IGST." />
      <TextField form={form} name="country" label="Country" required disabled={disabled} maxLength={60} />
      <TextField form={form} name="gstin" label={gst} upper disabled={disabled} maxLength={15} />
    </>
  );
}

function CompanyForm({ c, put }: { c: Company | null; put: (c: Company) => void }) {
  const toast = useToast();
  const no = !useCan()('settings.configure');
  const [saved, setSaved] = useState(() => fill(COMPANY, c));
  const form = useForm(saved);
  const [logo, setLogo] = useState<File | null>(null);
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useAction();
  const dirty = !!logo || JSON.stringify(saved) !== JSON.stringify(form.values);
  const save = () =>
    run(async () => {
      let r;
      try {
        r = await api.put<Company>('/company', bodyOf(form.values));
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
      const now = fill(COMPANY, r.data);
      form.setErrors({});
      form.patch(now);
      setSaved(now);
      put(r.data);
      if (logo) {
        try {
          put((await api.upload<Company>('/company/logo', logo)).data);
        } catch (e) {
          throw new Error(`The company is saved, but not its logo: ${messageOf(e)}`);
        }
        setLogo(null);
      }
      toast(logo ? `${r.message}, with its logo` : r.message);
    });
  return (
    <Card title="Company" sub="The seller on new tax invoices.">
      {c ? null : <Notice tone="warn">No company yet. An invoice cannot be generated without it.</Notice>}
      <FormBox
        onSubmit={save}
        error={error}
        shown={Object.keys(COMPANY)}
        actions={
          no ? null : (
            <button className="btn" disabled={busy || !dirty}>
              {busy ? 'Saving…' : dirty || !c ? 'Save company' : 'Saved'}
            </button>
          )
        }
      >
        <div className="form-grid">
          <LogoField c={c} file={logo} pick={setLogo} remove={() => setRemoving(true)} disabled={no} />
          <TextField form={form} name="name" label="Company name" required wide disabled={no} maxLength={200} />
          <TextField form={form} name="address" label="Registered address" required wide rows={3} disabled={no} maxLength={600} />
          <Place form={form} gst="GSTIN" disabled={no} />
          <TextField form={form} name="pan" label="PAN" upper disabled={no} maxLength={10} />
        </div>
        <h3>Bank, as printed on invoices</h3>
        <div className="form-grid">
          <TextField form={form} name="bank_name" label="Bank name" disabled={no} maxLength={120} />
          <TextField form={form} name="bank_branch" label="Branch" disabled={no} maxLength={200} />
          <TextField form={form} name="bank_account_name" label="Account name" disabled={no} maxLength={200} />
          <TextField form={form} name="bank_account_number" label="Account number" disabled={no} maxLength={34} />
          <TextField form={form} name="bank_ifsc" label="IFSC code" upper disabled={no} maxLength={11} />
        </div>
        <h3>Signature</h3>
        <div className="form-grid">
          <TextField form={form} name="signatory_name" label="Signatory name" disabled={no} maxLength={120} />
          <TextField form={form} name="signatory_designation" label="Signatory designation" disabled={no} maxLength={120} />
        </div>
      </FormBox>
      {removing ? (
        <ConfirmDialog
          title="Remove the logo?"
          yes="Remove logo"
          danger
          onClose={() => setRemoving(false)}
          save={async () => {
            const r = await api.del<Company>('/company/logo');
            put(r.data);
            toast(r.message);
          }}
        >
          <p>New invoices are printed without it. Those already issued keep theirs.</p>
        </ConfirmDialog>
      ) : null}
    </Card>
  );
}

const LOGO_HINT = 'PNG or JPG, at most 2 MB. Printed at the top left of new invoices; those already issued do not change.';
/* The logo: chosen here, sent when the form is saved. */
function LogoField({ c, file, pick, remove, disabled }: { c: Company | null; file: File | null; pick: (f: File | null) => void; remove: () => void; disabled: boolean }) {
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
  const stored = !file && !!c?.logo_document_id;
  return (
    <div className="field wide">
      <span id="logo-label" className="label">Logo on the invoice</span>
      <div className="logo-field" role="group" aria-labelledby="logo-label" aria-describedby="logo-hint">
        {url ? <img className="logo-preview" src={url} alt="The logo chosen" /> : c?.logo_document_id ? <PrivateImage path="/company/logo" version={c.logo_document_id} alt={`Logo of ${c.name}`} /> : disabled ? <span className="muted">None</span> : null}
        {disabled ? null : (
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>
            {file || stored ? 'Choose another logo' : 'Choose a logo'}
          </button>
        )}
        {stored && !disabled ? (
          <button type="button" className="link-btn" onClick={remove}>
            Remove logo
          </button>
        ) : null}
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
  const can = useCan();
  const form = useForm(fill(CLIENT, row));
  /* A client without an order: the default client's, else the last one entered, is filled in to keep or change. */
  const suggested = useLoad<{ order: string | null }>(!row?.engagement_order && can('batches.view') ? '/batches/engagement-order' : null).data?.order;
  useEffect(() => {
    if (suggested && !form.values.engagement_order.trim()) form.set('engagement_order', suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested]);
  return (
    <FormDialog title={row ? `Edit ${row.name}` : 'Add client'} size="wide" form={form} onClose={onClose} save={async () => onDone((row ? await api.put(`/clients/${row.id}`, bodyOf(form.values)) : await api.post('/clients', bodyOf(form.values))).message)}>
      <div className="form-grid">
        <TextField form={form} name="name" label="Client name" required wide maxLength={200} />
        <TextField form={form} name="billing_address" label="Billing address" required wide rows={3} maxLength={600} />
        <Place form={form} gst="GST number" />
        <TextField form={form} name="buyer_name" label="Buyer name" maxLength={200} hint="Printed only when it is filled in." />
        <TextField form={form} name="vendor_code" label="Vendor code" maxLength={60} />
        <TextField form={form} name="engagement_order" label="Engagement order" wide maxLength={200} hint={`The client's order that engages you, printed on its invoices as it is written here, such as WO/2026-27/01 dated 01/12/2026.${suggested && form.values.engagement_order === suggested ? ' Filled in from the one used before: saved only when you press Save.' : ''}`} />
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
        <h3 style={{ marginTop: 0 }}>Milestones</h3>
        <div className="form-grid">
          <TextField form={form} name="upcoming_window_days" label="Upcoming from (days before the expected date)" inputMode="numeric" required disabled={!may} />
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
          <Field label="Payment modes" required error={form.errors.payment_modes} hint="One on each line." wide>
            {(a) => <textarea {...a} className="inp" rows={7} value={form.values.payment_modes} disabled={!may} onChange={(e) => form.set('payment_modes', e.target.value)} />}
          </Field>
        </div>
      </FormBox>
    </Card>
  );
}
