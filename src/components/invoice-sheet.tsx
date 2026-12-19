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

/* `id`: of the invoice, whose logo is the one it was issued with. */
export function InvoiceSheet({ id, c, cancelled }: { id: string; c: InvoiceContent; cancelled?: boolean }) {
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
