import { addressLines, date, inr, pct } from '../format';
import type { InvoiceContent } from '../types';
import { PrivateImage } from './files';

/*
 * The tax invoice on the page, laid out as its PDF (invoice_api, src/pdf/tax-invoice.ts) and the sample the client gave. Every
 * value is the one stored with the invoice when it was issued.
 */
const UNIT: Record<string, string> = { PER_CANDIDATE: 'Candidate', PER_MONTH: 'Month', PER_DAY: 'Day' };
const plain = (n: string | null) => pct(n ?? '0').replace('%', '');
/* 168000.00 → 1,68,000.00, as printed. */
const money = (v: string) => inr(v).replace('₹', '');
/* 2026-12-07 → 07/12/26, as printed. */
const shortDate = (iso: string) => date(iso).replace(/\d{2}(\d{2})$/, '$1');
const unlessIn = (address: string, name: string) => (address.toLowerCase().includes(name.toLowerCase()) ? null : name);

function gst(c: InvoiceContent): { head: string[]; cell: string[]; total: string } {
  const t = c.tax;
  if (t.supply_type === 'INTRA_STATE') return { head: [`CGST (${plain(t.cgst_rate)}%)`, '+', `SGST (${plain(t.sgst_rate)}%)`], cell: [money(t.cgst), '+', money(t.sgst)], total: money(t.gst) };
  if (t.supply_type === 'INTER_STATE') return { head: [`IGST (${plain(t.igst_rate)}%)`], cell: [money(t.igst)], total: money(t.igst) };
  const how = { EXEMPT: '(Exempt)', NOT_APPLICABLE: '(Not applicable)' }[c.financial.tax_treatment];
  return { head: how ? ['GST', how] : ['GST (0%)'], cell: ['0.00'], total: '0.00' };
}
const Lines = ({ of }: { of: (string | null | undefined | false)[] }) => (
  <>
    {of.filter(Boolean).map((l, i) => (
      <span key={i} className="line">
        {l}
      </span>
    ))}
  </>
);

/* `id`: of the invoice, whose logo is the one it was issued with. Each invoice is shown in the layout it was issued in. */
export function InvoiceSheet(p: { id: string; c: InvoiceContent; cancelled?: boolean }) {
  return p.c.format ? <TableSheet {...p} /> : <FirstSheet {...p} />;
}

/* The first layout, of the invoices issued before 2026-12-21. */
function FirstSheet({ id, c, cancelled }: { id: string; c: InvoiceContent; cancelled?: boolean }) {
  const { seller: s, buyer: b, line: l, tax: t } = c;
  const unit = UNIT[l.pricing_method] ?? 'Unit';
  const many = l.pricing_method === 'PER_MONTH' || l.pricing_method === 'PER_DAY';
  const share = plain(l.percentage);
  const tax = gst(c);
  return (
    <div className="sheet-wrap" tabIndex={0} role="region" aria-label="The tax invoice">
      <article className={cancelled ? 'sheet cancelled' : 'sheet'}>
        {cancelled ? (
          <p className="stamp" aria-hidden="true">
            CANCELLED
          </p>
        ) : null}
        <div className="sheet-top">
          <div className="sheet-title">
            <div>{s.logo_document_id ? <PrivateImage path={`/invoices/${id}/logo`} version={s.logo_document_id} alt={`Logo of ${s.name}`} className="sheet-logo" /> : null}</div>
            <h2>{c.title}</h2>
          </div>
          <div className="sheet-head">
            <address>
              <b>{s.name}</b>
              <Lines of={[...addressLines(s.address), unlessIn(s.address, s.state)]} />
              {s.gstin ? <b>GSTIN No. : {s.gstin}</b> : null}
              {s.pan ? <b>Pan No.- {s.pan}</b> : null}
            </address>
            <div className="refs">
              <b>DATE: {shortDate(c.invoice_date)}</b>
              <b>INVOICE No. – {c.invoice_number}</b>
              <b>P.O. No.- {c.po?.number}</b>
              <span>
                <strong>Vendor Code:-</strong> {b.vendor_code}
              </span>
              {c.replaces ? <span>Replaces invoice {c.replaces.invoice_number}</span> : null}
            </div>
          </div>
        </div>
        <address className="bill-to">
          <b>BILL TO:</b>
          <b>{b.name}</b>
          <Lines of={[...addressLines(b.billing_address), unlessIn(b.billing_address, b.state), unlessIn(b.billing_address, b.country)]} />
          {b.gstin ? <b>Gst No.- {b.gstin}</b> : null}
          {b.buyer_name ? <b>Buyer Name :- {b.buyer_name}</b> : null}
          {t.supply_type === 'INTER_STATE' ? (
            <span>
              Place of supply: {b.state} ({b.state_code})
            </span>
          ) : null}
        </address>
        <table>
          <caption className="sr-only">What is invoiced</caption>
          <thead>
            <tr>
              <th scope="col">P.O. Line Item</th>
              <th scope="col">Description of Service</th>
              <th scope="col">Days/Qty</th>
              <th scope="col">
                <Lines of={['UNIT PRICE', `(Per ${unit})`]} />
              </th>
              <th scope="col">Total</th>
              <th scope="col">
                <Lines of={tax.head} />
              </th>
              <th scope="col">Total Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="mid">{c.po?.line_item || '1'}</td>
              <td>
                {/* Quantity × unit price is the whole fee: the share invoiced now is said, unless the wording already does. */}
                <Lines of={[l.description, share !== '100' && !l.description.includes(`${share}%`) && `${share}% of the fee`, c.sac_code && `SAC: ${c.sac_code}`]} />
              </td>
              <td className="mid">
                <Lines of={[String(l.quantity), many && `× ${plain(l.billing_units)} ${unit.toLowerCase()}s`]} />
              </td>
              <td className="amt">{money(l.unit_price)}</td>
              <td className="amt">{money(t.taxable)}</td>
              <td className="amt">
                <Lines of={tax.cell} />
              </td>
              <td className="amt">{money(t.total)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td className="mid">TOTAL</td>
              <td />
              <td />
              <td className="amt">{money(t.taxable)}</td>
              <td className="amt">{tax.total}</td>
              <td className="amt">{money(t.total)}</td>
            </tr>
          </tfoot>
        </table>
        <p>
          <b>In Word- {c.amount_in_words}.</b>
        </p>
        {c.rate_note ? <p>{c.rate_note}</p> : null}
        <div className="bank">
          <b>Bank Details:</b>
          {s.bank_name ? <b>{s.bank_name}</b> : null}
          <b>Account Name: {s.bank_account_name}</b>
          <b>A/C No.: {s.bank_account_number}</b>
          <b>IFSC Code: {s.bank_ifsc}</b>
          <b>BRANCH: {s.bank_branch}</b>
        </div>
        <div className="signed">
          <b>{s.name.toUpperCase()}</b>
          <Lines of={s.signatory_name || s.signatory_designation ? [s.signatory_name, s.signatory_designation] : ['Authorised Signatory']} />
        </div>
        {c.terms_and_conditions ? (
          <div className="terms">
            <b>Terms and Conditions:</b>
            <pre className="terms">{c.terms_and_conditions}</pre>
          </div>
        ) : null}
        {c.footer_text ? <p className="foot">{c.footer_text}</p> : null}
      </article>
    </div>
  );
}

/*
 * The layout of the client's samples of 2026-12-21 and 2027-01-01, as the PDF prints it (invoice_api, src/pdf/tax-invoice.ts): the logo over a red
 * rule, the references, supplier and recipient, the amounts, the amount in words, the basis, the bank, the documents enclosed,
 * the declaration and the signature, and the seller's address at the foot.
 */
function TableSheet({ id, c, cancelled }: { id: string; c: InvoiceContent; cancelled?: boolean }) {
  const { seller: s, buyer: b, line: l, tax: t } = c;
  const unit = UNIT[l.pricing_method] ?? 'Unit';
  const many = l.pricing_method === 'PER_MONTH' || l.pricing_method === 'PER_DAY';
  const share = plain(l.percentage);
  const order = c.po ? `${c.po.number}${c.po.date ? ` dated ${date(c.po.date)}` : ''}` : '';
  const split = (text: string) => text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const gstRows: [string, string][] =
    t.supply_type === 'INTRA_STATE'
      ? [
          [`CGST @ ${plain(t.cgst_rate)}%`, money(t.cgst)],
          [`SGST @ ${plain(t.sgst_rate)}%`, money(t.sgst)],
        ]
      : t.supply_type === 'INTER_STATE'
        ? [[`IGST @ ${plain(t.igst_rate)}%`, money(t.igst)]]
        : [[{ EXEMPT: 'GST (Exempt)', NOT_APPLICABLE: 'GST (Not applicable)' }[c.financial.tax_treatment] ?? 'GST @ 0%', '0.00']];
  const bank: [string, string | null][] = [
    ['Account Name', s.bank_account_name],
    ['Account No.', s.bank_account_number],
    ['IFSC', s.bank_ifsc],
    ['Bank', s.bank_name],
    ['Branch', s.bank_branch],
  ];
  const signer = [s.signatory_name, s.signatory_designation].filter(Boolean).join(', ');
  return (
    <div className="sheet-wrap" tabIndex={0} role="region" aria-label="The tax invoice">
      <article className={cancelled ? 'sheet v2 cancelled' : 'sheet v2'}>
        {cancelled ? (
          <p className="stamp" aria-hidden="true">
            CANCELLED
          </p>
        ) : null}
        <header className="banner">
          {s.logo_document_id ? <PrivateImage path={`/invoices/${id}/logo`} version={s.logo_document_id} alt={`Logo of ${s.name}`} className="banner-logo" /> : <p className="banner-name">{s.name}</p>}
        </header>
        <h2>{c.title}</h2>
        <table className="grid refs-table">
          <caption className="sr-only">The invoice and its orders</caption>
          <colgroup>
            <col style={{ width: '23.86%' }} />
            <col style={{ width: '26.14%' }} />
            <col style={{ width: '23.86%' }} />
            <col style={{ width: '26.14%' }} />
          </colgroup>
          <tbody>
            <tr>
              <th scope="row">Invoice No.</th>
              <td>{c.invoice_number}</td>
              <th scope="row">Invoice Date</th>
              <td>{date(c.invoice_date)}</td>
            </tr>
            <tr>
              <th scope="row">Engagement Order</th>
              <td>{b.engagement_order}</td>
              <th scope="row">Batch-wise Order</th>
              <td>{order}</td>
            </tr>
            <tr>
              <th scope="row">Programme</th>
              <td>{c.programme ?? c.course?.name}</td>
              <th scope="row">Place of Supply</th>
              <td>{b.state}</td>
            </tr>
            {c.replaces ? (
              <tr>
                <th scope="row">Replaces Invoice</th>
                <td colSpan={3}>{c.replaces.invoice_number}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <table className="grid parties">
          <caption className="sr-only">Supplier and recipient</caption>
          <thead>
            <tr>
              <th scope="col">Supplier</th>
              <th scope="col">Bill To (Recipient)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <b>{s.name}</b>
                <Lines of={[...split(s.address), s.gstin && `GSTIN: ${s.gstin}`, s.pan && `PAN: ${s.pan}`, `State: ${s.state}`]} />
              </td>
              <td>
                {b.buyer_name ? (
                  <>
                    <b>{b.buyer_name}</b>
                    <Lines of={[b.name]} />
                  </>
                ) : (
                  <b>{b.name}</b>
                )}
                <Lines of={[...split(b.billing_address), b.gstin && `GSTIN: ${b.gstin}`, `State: ${b.state}`, b.vendor_code && `Vendor Code: ${b.vendor_code}`]} />
              </td>
            </tr>
          </tbody>
        </table>
        <table className="grid amounts">
          <caption className="sr-only">What is invoiced</caption>
          <colgroup>
            <col style={{ width: '5.71%' }} />
            <col style={{ width: '43.45%' }} />
            <col style={{ width: '10.89%' }} />
            <col style={{ width: '12.97%' }} />
            <col style={{ width: '13.49%' }} />
            <col style={{ width: '13.49%' }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Sr.</th>
              <th scope="col">Description</th>
              <th scope="col" className="amt-head">
                Candidates
              </th>
              <th scope="col" className="amt-head">
                Rate per {unit} (excl. GST)
              </th>
              <th scope="col" className="amt-head">
                Batch Value (excl. GST)
              </th>
              <th scope="col" className="amt-head">
                Amount Claimed – {share}% (excl. GST)
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>
                <Lines of={[l.description, many && `For ${plain(l.billing_units)} ${unit.toLowerCase()}s`, c.sac_code && `SAC: ${c.sac_code}`]} />
              </td>
              <td className="amt">{l.quantity}</td>
              <td className="amt">{money(l.unit_price_excl ?? l.unit_price)}</td>
              <td className="amt">{l.batch_value ? money(l.batch_value) : null}</td>
              <td className="amt">{money(t.taxable)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr className="strong">
              <th scope="row" colSpan={5}>
                Total Taxable Value
              </th>
              <td className="amt">{money(t.taxable)}</td>
            </tr>
            {gstRows.map(([k, v]) => (
              <tr key={k}>
                <th scope="row" colSpan={5}>
                  {k}
                </th>
                <td className="amt">{v}</td>
              </tr>
            ))}
            <tr className="strong">
              <th scope="row" colSpan={5}>
                Total Invoice Value (incl. GST)
              </th>
              <td className="amt">{money(t.total)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="words">
          <strong>Amount in words: </strong>
          {c.amount_in_words}
        </p>
        {c.basis ? <p className="small">{c.basis}</p> : null}
        {c.rate_note && (!c.basis || t.supply_type === 'NO_GST') ? <p className="small">{c.rate_note}</p> : null}
        <table className="grid bank-table">
          <caption className="sr-only">Bank details for payment</caption>
          <colgroup>
            <col style={{ width: '26.98%' }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" colSpan={2}>
                Bank Details for Payment
              </th>
            </tr>
          </thead>
          <tbody>
            {bank.map(([k, v]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {c.documents?.length ? (
          <p className="small">
            <strong>Supporting documents enclosed: </strong>
            {c.documents.join(', ')}.
          </p>
        ) : null}
        {c.declaration ? (
          <p className="small">
            <strong>Declaration: </strong>
            {c.declaration}
          </p>
        ) : null}
        {c.terms_and_conditions ? (
          <p className="small pre">
            <strong>Terms and Conditions: </strong>
            {c.terms_and_conditions}
          </p>
        ) : null}
        <div className={c.format === 3 ? 'sign roomy' : 'sign'}>
          <p>
            For <strong>{s.name}</strong>
          </p>
          <p className="signatory">
            <strong>{c.format === 3 ? 'Authorised Signatory' : 'Authorised Signatory (Signature & Seal)'}</strong>
            {signer ? <span className="line">{signer}</span> : null}
          </p>
        </div>
        <footer className="page-foot">{c.footer_text || s.address.replace(/\s*\r?\n\s*/g, ' ')}</footer>
      </article>
    </div>
  );
}
