import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { ChangeConfiguration, feeText, issuedOf } from '../components/batch-configuration';
import { DownloadButton, PdfDialog } from '../components/files';
import { FilterBar } from '../components/filters';
import { ConfirmDialog, FormBox, orNull, ReasonDialog, SelectField, TextField, useForm, whole } from '../components/form';
import { HistoryTable, valueText } from '../components/history';
import { Pager, Table } from '../components/table';
import { Badge, Card, Details, Icon, Notice, PageHead, Ready, Tabs, useToast } from '../components/ui';
import { batchSearch, batchText, count, date, dateTime, fieldLabel, inr, label, listed, pct } from '../format';
import { useAction, useFilters, useLoad } from '../hooks';
import { useCan } from '../session';
import type { AnnexureType, Batch, BatchListRow, BatchMilestone, Centre, Client, Conflict, Course, HistoryRow, Program, PurchaseOrder } from '../types';
import { Verifications } from './verifications';

/* ── The list (PRD §4) ─────────────────────────────────────────────────────────────────────────────────────────────── */
export function BatchList() {
  const can = useCan();
  const filters = useFilters(['search', 'program_id', 'course_id', 'centre_id', 'annexure_type_id', 'status', 'source', 'conflicts']);
  const list = useLoad<BatchListRow[]>('/batches', { ...filters.values, page: filters.page });
  return (
    <>
      <PageHead
        title="Batch Management"
        sub="Batches from the API and those entered by hand, with the state of their milestones."
        actions={
          can('batches.create') ? (
            <Link className="btn" to="/batches/new">
              <Icon name="plus" size={16} /> Add batch
            </Link>
          ) : null
        }
      />
      <FilterBar
        filters={filters}
        show={['search', 'program_id', 'course_id', 'centre_id', 'annexure_type_id']}
        searchLabel="Search batch, course or centre"
        extra={[
          { key: 'status', label: 'Status', all: 'All statuses', options: ['DRAFT', 'APPROVED', 'CANCELLED'].map((value) => ({ value, label: label(value) })) },
          { key: 'source', label: 'Source', all: 'API and manual', options: [{ value: 'API', label: 'API' }, { value: 'MANUAL', label: 'Entered by hand' }] },
          { key: 'conflicts', label: 'API differences', all: 'All', options: [{ value: 'true', label: 'To review' }, { value: 'false', label: 'None' }] },
        ]}
      />
      <Ready of={list}>
        {(rows, meta) => (
          <>
            <Table
              caption="Batches"
              pin
              rows={rows}
              rowKey={(b) => b.id}
              dim={(b) => b.status === 'CANCELLED'}
              empty={filters.active ? 'No batch matches these filters.' : 'There are no batches yet.'}
              columns={[
                {
                  key: 'name',
                  label: 'Batch',
                  cell: (b) => (
                    <>
                      <Link to={`/batches/${b.id}`}>{batchText(b)}</Link>
                      {b.centre_name ? <small>{b.centre_name}</small> : null}
                      {b.open_conflicts ? (
                        <small>
                          <Badge status="OPEN">
                            {b.open_conflicts} API {b.open_conflicts === 1 ? 'difference' : 'differences'}
                          </Badge>
                        </small>
                      ) : null}
                    </>
                  ),
                },
                { key: 'course', label: 'Course and program', cell: (b) => (<>{b.course_name ?? '–'}<small>{b.program_name}</small></>) },
                { key: 'annexure', label: 'Annexure', nowrap: true, cell: (b) => b.annexure_name ?? '–' },
                { key: 'dates', label: 'Start and end', nowrap: true, cell: (b) => (<>{date(b.start_date)}<small>{listed(date(b.end_date), b.external_ended_at && 'ended')}</small></>) },
                { key: 'quantity', label: 'Batch quantity', num: true, cell: (b) => count(b.batch_quantity) },
                { key: 'approved', label: 'Approved', num: true, cell: (b) => count(b.approved_quantity) },
                { key: 'status', label: 'Status', cell: (b) => (<><Badge status={b.status} /><small>{b.source === 'API' ? 'From the API' : 'Entered by hand'}</small></>) },
                {
                  key: 'milestones',
                  label: 'Milestones',
                  cell: (b) =>
                    b.milestones.length ? (
                      <div className="row-actions">
                        {b.milestones.map((m) => (
                          <Badge key={m.code} status={m.status} title={m.name}>
                            {m.code} {label(m.status)}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="muted">{b.status === 'APPROVED' ? 'Not created yet' : '–'}</span>
                    ),
                },
              ]}
            />
            <Pager meta={meta} onPage={filters.setPage} />
          </>
        )}
      </Ready>
    </>
  );
}

/* ── One batch ─────────────────────────────────────────────────────────────────────────────────────────────────────── */
type Dialog = { is: 'approve' | 'cancel' | 'delete' | 'change' } | { is: 'mark' | 'unmark'; m: BatchMilestone } | { is: 'accept' | 'dismiss'; c: Conflict };
const TABS = { overview: 'Overview', verifications: 'Placement', orders: 'Purchase orders', history: 'History' } as const;
type Tab = keyof typeof TABS;

export function BatchPage() {
  const { id } = useParams();
  const can = useCan();
  const go = useNavigate();
  const toast = useToast();
  const batch = useLoad<Batch>(`/batches/${id}`);
  const view = useFilters(['tab']);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const start = useAction();
  const close = () => setDialog(null);
  const send = async (path: string, body?: unknown) => {
    toast((await api.post(path, body)).message);
    batch.reload();
  };
  const allowed = (Object.keys(TABS) as Tab[]).filter(
    (t) => t === 'overview' || (t === 'verifications' && can('verifications.view')) || (t === 'orders' && can('purchase_orders.view')) || (t === 'history' && can('batches.view_history')),
  );
  const tab = allowed.find((t) => t === view.values.tab) ?? 'overview';
  return (
    <Ready of={batch}>
      {(b) => (
        <>
          <PageHead
            title={batchText(b)}
            sub={`${b.course_name ?? 'No course yet'}, ${b.program_name ?? 'no program yet'}`}
            back={{ to: '/batches', label: 'Batches' }}
            actions={<BatchActions b={b} ask={setDialog} />}
          />
          {b.status === 'CANCELLED' ? (
            <Notice tone="info">
              Cancelled on {dateTime(b.cancelled_at)}. Reason: {b.cancel_reason}
            </Notice>
          ) : null}
          {b.status === 'DRAFT' && b.source === 'API' ? (
            <Notice tone="info">
              This batch came from the other system and waits for its configuration. <Link to={configureLink(b)}>See what is missing</Link>
            </Notice>
          ) : null}
          {b.status === 'APPROVED' && !b.snapshot ? (
            <Notice tone="warn">
              The milestones of this batch are not created yet: {b.terms_problem ?? 'its configuration is missing'}.{' '}
              {can('batches.approve') ? (
                <button type="button" className="link-btn" disabled={start.busy} onClick={() => void start.run(() => send(`/batches/${b.id}/initialize`))}>
                  {start.busy ? 'Creating…' : 'Create them now'}
                </button>
              ) : null}
              {start.error ? <div>{start.error.message}</div> : null}
            </Notice>
          ) : null}
          {b.status === 'APPROVED' && b.snapshot ? (
            <Notice tone="info">
              The invoice for this batch is already configured: {b.annexure_name}, {feeText(b.snapshot.terms.financial)}. It is read only
              {can('financial_config.activate', 'batches.edit') ? '; a change asks first, needs a reason and is kept in the history' : ''}.
            </Notice>
          ) : null}
          {b.conflicts.length ? <Conflicts rows={b.conflicts} can={can('batches.edit')} ask={setDialog} /> : null}
          {allowed.length > 1 ? (
            <Tabs name="Batch" value={tab} onChange={(t) => view.set({ tab: t === 'overview' ? '' : t })} tabs={allowed.map((key) => ({ key, label: TABS[key] }))} />
          ) : null}
          {tab === 'overview' ? <Overview b={b} ask={setDialog} /> : null}
          {tab === 'verifications' ? <Verifications batch={b} onChanged={batch.reload} /> : null}
          {tab === 'orders' ? <Orders batch={b} /> : null}
          {tab === 'history' ? <History id={b.id} /> : null}

          {dialog?.is === 'approve' ? (
            <ConfirmDialog title="Approve this batch?" yes="Approve batch" onClose={close} save={() => send(`/batches/${b.id}/approve`)}>
              <p>
                {batchText(b)} enters the invoicing workflow. Its milestones are created from the configuration in force on its start date ({date(b.start_date)}).
              </p>
              <p>After approval the program, course, Annexure and batch quantity can no longer be changed.</p>
            </ConfirmDialog>
          ) : null}
          {dialog?.is === 'delete' ? (
            <ConfirmDialog
              title="Delete this draft?"
              yes="Delete draft"
              danger
              onClose={close}
              save={async () => {
                toast((await api.del(`/batches/${b.id}`)).message);
                go('/batches', { replace: true });
              }}
            >
              <p>{batchText(b)} is a draft: no purchase order, milestone or invoice depends on it. It disappears from the list.</p>
            </ConfirmDialog>
          ) : null}
          {dialog?.is === 'cancel' ? (
            <ReasonDialog
              title={`Cancel ${batchText(b)}`}
              text="The batch stays in the history and nothing more can be invoiced for it. This cannot be taken back."
              saveLabel="Cancel batch"
              danger
              onClose={close}
              save={(reason) => send(`/batches/${b.id}/cancel`, { reason })}
            />
          ) : null}
          {dialog?.is === 'change' ? (
            <ChangeConfiguration
              id={b.id}
              onClose={close}
              done={(message) => {
                toast(message);
                batch.reload();
              }}
            />
          ) : null}
          {dialog?.is === 'mark' ? (
            <ReasonDialog
              title={`Mark ${dialog.m.code} Not Eligible`}
              text={`${dialog.m.name} no longer counts as receivable.`}
              saveLabel="Mark Not Eligible"
              danger
              onClose={close}
              save={(reason) => send(`/batch-milestones/${dialog.m.id}/not-eligible`, { reason })}
            />
          ) : null}
          {dialog?.is === 'unmark' ? (
            <ReasonDialog title={`Make ${dialog.m.code} eligible again`} saveLabel="Make eligible again" onClose={close} save={(reason) => send(`/batch-milestones/${dialog.m.id}/eligible-again`, { reason })} />
          ) : null}
          {dialog?.is === 'accept' || dialog?.is === 'dismiss' ? (
            <ReasonDialog
              title={dialog.is === 'accept' ? 'Take the API value' : 'Keep the SARTHI value'}
              text={
                dialog.is === 'accept'
                  ? `${fieldLabel(dialog.c.field)}: ${valueText(dialog.c.local_value)} becomes ${valueText(dialog.c.api_value)}.`
                  : `${fieldLabel(dialog.c.field)} stays ${valueText(dialog.c.local_value)}.`
              }
              label="Note"
              field="note"
              saveLabel={dialog.is === 'accept' ? 'Take API value' : 'Keep ours'}
              onClose={close}
              save={(note) => send(`/batch-conflicts/${dialog.c.id}/${dialog.is}`, { note })}
            />
          ) : null}
        </>
      )}
    </Ready>
  );
}

/* A batch from the API is configured in Started Courses before it can be approved. */
const toConfigure = (b: Batch) => b.status === 'DRAFT' && b.source === 'API' && !b.configured_at;
const configureLink = (b: Batch) => `/lobby?state=WAITING&search=${batchSearch(b)}`;

function BatchActions({ b, ask }: { b: Batch; ask: (d: Dialog) => void }) {
  const can = useCan();
  const approved = b.status === 'APPROVED';
  const draft = b.status === 'DRAFT';
  return (
    <>
      <Badge status={b.status} />
      {approved && can('invoices.view') && b.milestones.length ? (
        <Link className="btn ghost" to={`/invoicing/batches?search=${batchSearch(b)}`}>
          Invoicing
        </Link>
      ) : null}
      {(approved || draft) && can('batches.edit') ? (
        <Link className="btn ghost" to={`/batches/${b.id}/edit`}>
          Edit
        </Link>
      ) : null}
      {approved && b.snapshot && can('financial_config.activate') ? (
        <button type="button" className="btn ghost" onClick={() => ask({ is: 'change' })}>
          Change configuration
        </button>
      ) : null}
      {draft && can('batches.delete') ? (
        <button type="button" className="btn danger" onClick={() => ask({ is: 'delete' })}>
          Delete draft
        </button>
      ) : null}
      {approved && can('batches.cancel') ? (
        <button type="button" className="btn danger" onClick={() => ask({ is: 'cancel' })}>
          Cancel batch
        </button>
      ) : null}
      {toConfigure(b) && can('financial_config.configure') && can('financial_config.activate') ? (
        <Link className="btn" to={configureLink(b)}>
          Configure
        </Link>
      ) : null}
      {draft && !toConfigure(b) && can('batches.approve') ? (
        <button type="button" className="btn" onClick={() => ask({ is: 'approve' })}>
          Approve batch
        </button>
      ) : null}
    </>
  );
}

function Conflicts({ rows, can, ask }: { rows: Conflict[]; can: boolean; ask: (d: Dialog) => void }) {
  return (
    <Card title="The API sends different values" sub="SARTHI keeps its own value until someone decides." flush>
      <Table
        caption="API differences"
        rows={rows}
        rowKey={(c) => c.id}
        empty=""
        columns={[
          { key: 'field', label: 'Field', cell: (c) => fieldLabel(c.field) },
          { key: 'local', label: 'In SARTHI', cell: (c) => valueText(c.local_value) },
          { key: 'api', label: 'From the API', cell: (c) => <b>{valueText(c.api_value)}</b> },
          { key: 'detected', label: 'Found on', nowrap: true, cell: (c) => dateTime(c.detected_at) },
          {
            key: 'act',
            label: 'Decision',
            cell: (c) =>
              can ? (
                <div className="row-actions">
                  <button type="button" className="btn sm" onClick={() => ask({ is: 'accept', c })}>
                    Take API value
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => ask({ is: 'dismiss', c })}>
                    Keep ours
                  </button>
                </div>
              ) : (
                'Waiting for review'
              ),
          },
        ]}
      />
    </Card>
  );
}

function Overview({ b, ask }: { b: Batch; ask: (d: Dialog) => void }) {
  const can = useCan();
  /* On a batch from the API, the fields someone entered by hand are named: the sync does not overwrite them. */
  const own = (field: string) => (b.source === 'API' && b.field_sources[field] === 'MANUAL' ? ' (entered by hand)' : '');
  const f = b.snapshot?.terms.financial;
  return (
    <>
      <Card title="Batch">
        <Details
          items={[
            ['Program', b.program_name],
            ['Course', b.course_name],
            ['Centre', b.centre_name ? `${listed(b.centre_name, b.district_name)}${b.centre_from ? ` (kept in ${b.centre_from})` : ''}` : null],
            ['Annexure', b.annexure_name],
            ['Batch quantity', `${count(b.batch_quantity)}${own('batch_quantity')}`],
            ['Approved candidates', `${count(b.approved_quantity)}${b.students_from ? ` (kept in ${b.students_from})` : own('approved_quantity')}`],
            ['Start date', `${date(b.start_date)}${own('start_date')}`],
            ['End date', `${date(b.end_date)}${b.end_from && !b.external_ended_at ? ` (planned: not ended in ${b.end_from} yet)` : own('end_date')}`],
            ['Client (Bill To)', b.client_name ?? 'The default client'],
            ['Client PO number', b.client_po_number],
            b.client_po_line_item ? ['Client PO line item', b.client_po_line_item] : null,
            ['Client PO date', b.client_po_date ? date(b.client_po_date) : null],
            ['Engagement Order', b.engagement_order ?? 'The one of the client'],
            ['Source', b.source === 'API' ? `API (${b.external_code ?? `id ${b.external_id}`})` : 'Entered by hand'],
            b.external_started_at ? ['Started in the other system', dateTime(b.external_started_at)] : null,
            b.external_ended_at ? ['Ended in the other system', dateTime(b.external_ended_at)] : null,
            b.last_synced_at ? ['Last synchronized', dateTime(b.last_synced_at)] : null,
            b.approved_at ? ['Approved', `${dateTime(b.approved_at)} ${b.approved_by_name ? `by ${b.approved_by_name}` : 'by the system, when it started'}`] : null,
            b.remarks ? ['Remarks', b.remarks] : null,
          ]}
        />
      </Card>
      {b.milestones.length ? (
        <Card title="Milestones" sub="From the milestone configuration fixed for this batch." flush>
          <Table
            caption="Milestones"
            pin
            rows={b.milestones}
            rowKey={(m) => m.id}
            empty=""
            columns={[
              {
                key: 'name',
                label: 'Milestone',
                cell: (m) => (
                  <>
                    {can('invoices.view') ? <Link to={`/invoicing/milestones/${m.id}`}>{m.code}</Link> : <b>{m.code}</b>}
                    <small>{m.name}</small>
                  </>
                ),
              },
              { key: 'pct', label: 'Share', num: true, cell: (m) => pct(m.percentage) },
              { key: 'date', label: 'Expected date', nowrap: true, cell: (m) => date(m.expected_date) },
              { key: 'qty', label: 'Invoice quantity', num: true, cell: (m) => count(m.invoice_quantity) },
              { key: 'condition', label: 'Condition', cell: (m) => m.eligibility_condition },
              { key: 'status', label: 'Status', cell: (m) => <Badge status={m.status} /> },
              { key: 'blockers', label: 'Still needed', cell: (m) => <StillNeeded m={m} /> },
              ...(can('verifications.mark_not_eligible') && b.status === 'APPROVED'
                ? [
                    {
                      key: 'act',
                      label: 'Eligibility',
                      cell: (m: BatchMilestone) =>
                        m.not_eligible ? (
                          <button type="button" className="btn ghost sm" onClick={() => ask({ is: 'unmark', m })}>
                            Eligible again
                          </button>
                        ) : ['NOT_DUE', 'UPCOMING', 'DUE'].includes(m.status) ? (
                          <button type="button" className="btn ghost sm" onClick={() => ask({ is: 'mark', m })}>
                            Mark Not Eligible
                          </button>
                        ) : (
                          '–'
                        ),
                    },
                  ]
                : []),
            ]}
          />
        </Card>
      ) : null}
      {f && b.snapshot ? (
        <Card title="Financial terms" sub={`Fixed for this batch on ${dateTime(b.snapshot.created_at)}, revision ${b.snapshot.revision}. Later changes of the configuration do not change them.`}>
          <Details
            items={[
              ['Course fee per student', `${inr(f.fee_per_student)} ${f.fee_includes_gst ? 'including GST' : 'excluding GST'}${f.own_fee ? ', for this batch only' : ''}`],
              ['Pricing', `${label(f.pricing_method)}${f.billing_units ? `, ${f.billing_units} units` : ''}`],
              ['GST', f.tax_treatment === 'TAXABLE' ? pct(f.gst_rate) : label(f.tax_treatment)],
              f.bid_reference ? ['Bid reference', f.bid_reference] : null,
              ['Milestone configuration', `${b.snapshot.terms.milestone_set.name}, version ${b.snapshot.terms.milestone_set.version}`],
              b.snapshot.reason ? ['Reason of the revision', b.snapshot.reason] : null,
            ]}
          />
        </Card>
      ) : null}
    </>
  );
}

/* What is missing before the milestone can be invoiced. */
export function StillNeeded({ m }: { m: { blockers: string[]; can_generate: boolean; not_eligible_reason: string | null } }) {
  if (m.not_eligible_reason) return <>Not Eligible: {m.not_eligible_reason}</>;
  if (m.can_generate) return <>Nothing, ready to invoice</>;
  if (!m.blockers.length) return <>–</>;
  return (
    <ul className="blockers">
      {m.blockers.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
}

function Orders({ batch }: { batch: Batch }) {
  const can = useCan();
  const toast = useToast();
  const mayGenerate = batch.status === 'APPROVED' && can('purchase_orders.generate');
  const list = useLoad<PurchaseOrder[]>(`/batches/${batch.id}/purchase-orders`);
  const template = useLoad<{ template_name?: string; version?: number } | null>(mayGenerate ? '/po-templates/applicable' : null, { batch_id: batch.id });
  const [ask, setAsk] = useState(false);
  const [pdf, setPdf] = useState<PurchaseOrder | null>(null);
  const noTemplate = mayGenerate && !template.loading && !template.error && !template.data;
  const issued = list.data?.some((p) => p.status === 'ISSUED');
  return (
    <Card
      title="Purchase orders"
      flush
      actions={
        mayGenerate && list.data && !issued ? (
          <button type="button" className="btn" onClick={() => setAsk(true)} disabled={noTemplate || template.loading}>
            Generate PO
          </button>
        ) : null
      }
    >
      {noTemplate && !issued ? <Notice tone="warn">No active PO template applies to this batch. Activate one under PO Templates first.</Notice> : null}
      {batch.status === 'DRAFT' ? <Notice tone="info">A purchase order can be generated once the batch is approved.</Notice> : null}
      <Ready of={list}>
        {(rows) => (
          <Table
            caption="Purchase orders of this batch"
            rows={rows}
            rowKey={(p) => p.id}
            dim={(p) => p.status === 'CANCELLED'}
            empty="No purchase order has been generated for this batch."
            columns={[
              { key: 'number', label: 'PO number', cell: (p) => <Link to={`/purchase-orders/${p.id}`}>{p.po_number}</Link> },
              { key: 'date', label: 'Date', nowrap: true, cell: (p) => date(p.po_date) },
              { key: 'quantity', label: 'Quantity', num: true, cell: (p) => count(p.quantity) },
              { key: 'total', label: 'Total', num: true, cell: (p) => inr(p.total_amount) },
              { key: 'status', label: 'Status', cell: (p) => (<><Badge status={p.status} />{p.cancel_reason ? <small>{p.cancel_reason}</small> : null}</>) },
              {
                key: 'act',
                label: 'Document',
                cell: (p) =>
                  can('purchase_orders.download') ? (
                    <div className="row-actions">
                      <button type="button" className="btn ghost sm" onClick={() => setPdf(p)}>
                        View
                      </button>
                      <DownloadButton path={`/purchase-orders/${p.id}/download`} icon={`Download ${p.po_number}`} />
                    </div>
                  ) : (
                    '–'
                  ),
              },
            ]}
          />
        )}
      </Ready>
      {ask ? (
        <ConfirmDialog
          title="Generate the purchase order?"
          yes="Generate PO"
          onClose={() => setAsk(false)}
          save={async () => {
            toast((await api.post(`/batches/${batch.id}/purchase-orders`)).message);
            list.reload();
          }}
        >
          <p>
            {batchText(batch)} gets a numbered purchase order{template.data?.template_name ? ` from the template ${template.data.template_name}` : ''}. An issued PO is never changed; it can only be cancelled with a reason.
          </p>
        </ConfirmDialog>
      ) : null}
      {pdf ? <PdfDialog title={pdf.po_number} path={`/purchase-orders/${pdf.id}/download`} query={{ inline: true }} onClose={() => setPdf(null)} /> : null}
    </Card>
  );
}

function History({ id }: { id: string }) {
  const list = useLoad<HistoryRow[]>(`/batches/${id}/history`);
  return (
    <Card title="History" sub="Every change of the batch, its milestones, invoices, verifications and API differences." flush>
      <Ready of={list}>{(rows) => <HistoryTable rows={rows} caption="History of the batch" />}</Ready>
    </Card>
  );
}

/* ── Add and edit (manual fallback, PRD §4.3) ──────────────────────────────────────────────────────────────────────── */
const EMPTY = {
  program_id: '',
  course_id: '',
  name: '',
  batch_quantity: '',
  approved_quantity: '',
  start_date: '',
  end_date: '',
  annexure_type_id: '',
  centre_id: '',
  client_po_number: '',
  client_po_date: '',
  engagement_order: '',
  client_id: '',
  reason: '',
};
type Values = typeof EMPTY;
const KEYS = Object.keys(EMPTY) as (keyof Values)[];

export const BatchNew = () => (
  <>
    <PageHead title="Add batch" sub="For a batch the API does not deliver. It is saved as a draft and starts its workflow when it is approved." back={{ to: '/batches', label: 'Batches' }} />
    <BatchForm />
  </>
);
export function BatchEdit() {
  const { id } = useParams();
  const batch = useLoad<Batch>(`/batches/${id}`);
  const [sure, setSure] = useState(false);
  return (
    <Ready of={batch}>
      {(b) => (
        <>
          <PageHead title={`Edit ${batchText(b)}`} back={{ to: `/batches/${b.id}`, label: batchText(b) }} />
          {b.status === 'CANCELLED' ? (
            <Notice tone="info">This batch is cancelled and can no longer be changed.</Notice>
          ) : b.status === 'APPROVED' && b.snapshot && !sure ? (
            <Card>
              <Notice tone="warn">The invoice for this batch is already configured, so the batch is read only.</Notice>
              <p>
                You can still change its name, Annexure, dates, client and client PO number, with a reason. Once an invoice is issued, the Annexure is changed with Change configuration. Other dates move the invoices that are not issued yet. Its fee is changed with Change configuration on the page of the batch.
              </p>
              <div className="actions">
                <Link className="btn ghost" to={`/batches/${b.id}`}>
                  Keep it as it is
                </Link>
                <button type="button" className="btn" onClick={() => setSure(true)}>
                  Edit it anyway
                </button>
              </div>
            </Card>
          ) : (
            <BatchForm batch={b} />
          )}
        </>
      )}
    </Ready>
  );
}

const pick = <T extends { id: string; name: string; is_active?: boolean }>(rows: T[] | null, current: string) =>
  (rows ?? []).filter((r) => r.is_active !== false || r.id === current).map((r) => ({ value: r.id, label: r.name }));

/* What the hint under Engagement Order says: printed on the invoices, and where a filled-in value comes from. */
function orderHint(own: string | null, value: string, s: { order: string | null; from: string | null } | null): string {
  const base = 'Printed on the invoices of this batch.';
  if (own && value === own) return base;
  if (s?.order && value === s.order)
    return `${base} ${{ CLIENT: 'Filled in from the client.', LAST_BATCH: 'Filled in from the last batch that has one: change it if this batch has another order.', OTHER_CLIENT: 'Filled in from a client: change it if this batch has another order.' }[s.from ?? 'CLIENT'] ?? ''}`;
  return value.trim() ? base : `${base} It can also be kept on the client (Settings, Clients) to be filled in by itself.`;
}

function BatchForm({ batch }: { batch?: Batch }) {
  const go = useNavigate();
  const toast = useToast();
  const can = useCan();
  const approved = batch?.status === 'APPROVED';
  /* The Annexure of a configured batch: a new revision of its terms, while no invoice is issued (Q-58). */
  const issued = batch?.snapshot && approved ? issuedOf(batch).length > 0 : false;
  const mayAnnexure = !approved || Boolean(batch?.snapshot && !issued && can('financial_config.activate'));
  const [first] = useState<Values>(() =>
    batch ? (Object.fromEntries(KEYS.map((k) => [k, String((batch as unknown as Record<string, unknown>)[k] ?? '')])) as Values) : EMPTY,
  );
  const form = useForm<Values>(first);
  const v = form.values;
  const programs = useLoad<Program[]>('/programs');
  const courses = useLoad<Course[]>(v.program_id ? '/courses' : null, { program_id: v.program_id });
  const annexures = useLoad<AnnexureType[]>('/annexure-types');
  const centres = useLoad<Centre[]>('/centres');
  const clients = useLoad<Client[]>('/clients', { active: true });
  /* The engagement order to fill in when the batch has none: the client's, else the last one entered. */
  const suggestion = useLoad<{ order: string | null; from: 'CLIENT' | 'LAST_BATCH' | 'OTHER_CLIENT' | null; batch_order?: { number: string; date: string } | null }>('/batches/engagement-order', v.client_id ? { client_id: v.client_id } : undefined);
  const suggested = suggestion.data;
  useEffect(() => {
    if (suggested?.order && !form.values.engagement_order.trim()) form.set('engagement_order', suggested.order);
    /* The Batch-wise Order with its date, unless the batch has one, or a purchase order issued here that is printed instead. */
    const po = suggested?.batch_order;
    if (po && !form.values.client_po_number.trim() && !form.values.client_po_date && !batch?.purchase_orders?.some((x) => x.status === 'ISSUED')) {
      form.set('client_po_number', po.number);
      form.set('client_po_date', po.date);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested]);
  const { busy, error, run } = useAction();
  const changed = (k: keyof Values) => v[k] !== first[k];
  const save = async () => {
    /* Compulsory: every invoice of the batch prints it. */
    if (!v.engagement_order.trim()) {
      form.setErrors({ engagement_order: 'Enter the engagement order: it is printed on the invoices of this batch' });
      return;
    }
    const all: Partial<Record<keyof Values, unknown>> = {
      program_id: v.program_id || undefined,
      course_id: v.course_id || undefined,
      name: v.name,
      batch_quantity: whole(v.batch_quantity) ?? undefined,
      approved_quantity: whole(v.approved_quantity),
      start_date: v.start_date || undefined,
      end_date: v.end_date || undefined,
      annexure_type_id: v.annexure_type_id || undefined,
      centre_id: v.centre_id || null,
      client_po_number: orNull(v.client_po_number),
      client_po_date: v.client_po_date || null,
      engagement_order: orNull(v.engagement_order),
      client_id: v.client_id || null,
    };
    await run(async () => {
      try {
        /* An edit sends only what changed, so API values nobody touched stay API values. */
        const body = batch ? { ...Object.fromEntries(Object.entries(all).filter(([k]) => changed(k as keyof Values))), ...(approved ? { reason: v.reason } : {}) } : all;
        const r = batch ? await api.patch<Batch>(`/batches/${batch.id}`, body) : await api.post<Batch>('/batches', body);
        toast(r.message);
        go(`/batches/${r.data.id}`);
      } catch (e) {
        form.setErrors((e as { fields?: () => Record<string, string> }).fields?.() ?? {});
        throw e;
      }
    });
  };
  return (
    <Card>
      {approved ? <Notice tone="info">This batch is approved: its program, course{mayAnnexure ? '' : ', Annexure'} and batch quantity are fixed. Other changes need a reason.</Notice> : null}
      <FormBox
        onSubmit={save}
        error={error}
        shown={KEYS}
        actions={
          <>
            <Link className="btn ghost" to={batch ? `/batches/${batch.id}` : '/batches'}>
              Cancel
            </Link>
            <button className="btn" disabled={busy || (!!batch && !KEYS.some((k) => k !== 'reason' && changed(k)))}>
              {busy ? 'Saving…' : batch ? 'Save changes' : 'Save draft'}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <SelectField form={form} name="program_id" label="Program" required empty="Choose a program" disabled={approved} options={pick(programs.data, v.program_id)} onPick={() => form.set('course_id', '')} />
          <SelectField form={form} name="course_id" label="Course" required empty={v.program_id ? 'Choose a course' : 'Choose the program first'} disabled={approved || !v.program_id} options={pick(courses.data, v.course_id)} onPick={(c) => { const its = courses.data?.find((x) => x.id === c)?.annexures ?? []; if (its.length === 1) form.set('annexure_type_id', its[0]!.id); }} />
          <TextField form={form} name="name" label="Batch name" required maxLength={200} />
          <SelectField form={form} name="annexure_type_id" label="Annexure" required empty="Choose the Annexure" disabled={!mayAnnexure} options={pick(annexures.data, v.annexure_type_id)} hint={!approved ? 'Decides the milestones and the invoice of the batch. Filled in when the course has one.' : issued ? 'An invoice of the batch is issued: change it with Change configuration on the page of the batch.' : mayAnnexure ? 'Another Annexure changes the invoices of the batch and takes the course fee under it. For another fee use Change configuration.' : undefined} />
          <SelectField form={form} name="centre_id" label="Centre" empty="Not known" disabled={!!batch?.centre_from} options={pick((centres.data ?? []).map((c) => ({ ...c, name: listed(c.name, c.district_name) })), v.centre_id)} hint={batch?.centre_from ? `Kept in ${batch.centre_from}: a change there comes here by itself.` : 'Where the batch is held. Centres are added under Courses and Centres.'} />
          <TextField form={form} name="batch_quantity" label="Batch quantity" required inputMode="numeric" disabled={approved} />
          <TextField form={form} name="approved_quantity" label="Approved candidates" inputMode="numeric" disabled={!!batch?.students_from} hint={batch?.students_from ? `Kept in ${batch.students_from}: a change there comes here by itself. The count of one invoice is changed in Course Invoicing.` : 'When known. Not more than the batch quantity.'} />
          <TextField form={form} name="start_date" label="Start date" type="date" required />
          <TextField form={form} name="end_date" label="End date" type="date" required hint={batch?.end_from ? (batch.external_ended_at ? `The batch ended in ${batch.end_from}.` : `The planned day. When the batch ends in ${batch.end_from}, the real one comes here by itself.`) : undefined} />
          <TextField form={form} name="client_po_number" label="Client PO number" maxLength={60} hint={`The client's own order number (Batch-wise Order), printed on the invoices.${suggested?.batch_order && !batch?.client_po_number && v.client_po_number === suggested.batch_order.number ? ' Filled in from the last batch that has one: change it if this batch has another order.' : ''}`} />
          <TextField form={form} name="client_po_date" label="Client PO date" type="date" hint="Printed with the order number: 6500000000 dated 02/12/2026." />
          <TextField form={form} name="engagement_order" label="Engagement Order" required wide maxLength={200} hint={orderHint(batch?.engagement_order ?? null, v.engagement_order, suggested ?? null)} />
          <SelectField form={form} name="client_id" label="Client (Bill To)" empty="The default client" options={pick(clients.data, v.client_id)} />
          {approved ? <TextField form={form} name="reason" label="Reason for the change" wide rows={2} required maxLength={1000} /> : null}
        </div>
      </FormBox>
    </Card>
  );
}
