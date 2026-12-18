import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ticks } from '../src/components/charts';
import { whole } from '../src/components/form';
import { Change, valueText } from '../src/components/history';
import { actionLabel, count, date, dateTime, duration, fieldLabel, fromPaise, inr, inrShort, label, month, paise, pct } from '../src/format';
import { monthsBetween } from '../src/pages/dashboard';

describe('amounts', () => {
  it('are grouped the Indian way, from text, without losing a paisa', () => {
    expect(inr('168000.00')).toBe('₹1,68,000.00');
    expect(inr('999')).toBe('₹999.00');
    expect(inr('100000')).toBe('₹1,00,000.00');
    expect(inr('-12500.5')).toBe('−₹12,500.50');
    expect(inr('0.00')).toBe('₹0.00');
    /* Beyond what a JavaScript number can hold exactly. */
    expect(inr('90071992547409931.07')).toBe('₹90,07,19,92,54,74,09,931.07');
  });
  it('that are missing show a dash', () => {
    expect(inr(null)).toBe('–');
    expect(inr(undefined)).toBe('–');
    expect(inr('')).toBe('–');
  });
  it('typed by a user become whole paise, or are refused', () => {
    expect(paise('12500')).toBe(1250000n);
    expect(paise(' 12500.5 ')).toBe(1250050n);
    expect(paise('0.07')).toBe(7n);
    for (const wrong of ['', '12,500', '1.234', '-5', '1e5', 'abc', '.5', '5.']) expect(paise(wrong), wrong).toBeNull();
  });
  it('are subtracted exactly', () => {
    expect(fromPaise(paise('1000.10')! - paise('999.90')!)).toBe('0.20');
    expect(fromPaise(-5n)).toBe('-0.05');
    expect(fromPaise(0n)).toBe('0.00');
  });
  it('on an axis are shortened to lakh and crore', () => {
    expect(inrShort(168000)).toBe('₹1.68 L');
    expect(inrShort(24000000)).toBe('₹2.4 Cr');
    expect(inrShort(1500)).toBe('₹1.5K');
    expect(inrShort(0)).toBe('₹0');
  });
});

describe('dates and numbers', () => {
  it('a day is DD/MM/YYYY and never moves with the time zone', () => {
    expect(date('2026-12-01')).toBe('01/12/2026');
    expect(date(null)).toBe('–');
  });
  it('a moment is shown in Indian time', () => {
    expect(dateTime('2026-12-14T20:35:00.000Z')).toBe('15/12/2026, 02:05');
    expect(dateTime('nonsense')).toBe('–');
  });
  it('counts, percentages, months and durations', () => {
    expect(count(0)).toBe('0');
    expect(count(null)).toBe('–');
    expect(pct('50.00')).toBe('50%');
    expect(pct('33.33')).toBe('33.33%');
    expect(pct('12.50')).toBe('12.5%');
    expect(pct('100')).toBe('100%');
    expect(pct('0.00')).toBe('0%');
    expect(month('2026-11')).toBe('Nov 2026');
    expect(duration(1, 'MONTHS')).toBe('1 month');
    expect(duration(45, 'DAYS')).toBe('45 days');
  });
  it('a chart by month shows the months without any amount too', () => {
    expect(monthsBetween(['2027-02', '2026-11'])).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween([])).toEqual([]);
  });
  it('the axis ends at or above the highest amount, in round steps', () => {
    for (const max of [1, 7, 480000, 1359680]) {
      const t = ticks(max);
      expect(t[0]).toBe(0);
      expect(t.at(-1)).toBeGreaterThanOrEqual(max);
      expect(t.length).toBeLessThanOrEqual(6);
    }
  });
  it('a typed whole number keeps wrong text, for the server to name the field', () => {
    expect(whole('')).toBeNull();
    expect(whole(' 30 ')).toBe(30);
    expect(whole('3.5')).toBe('3.5');
  });
});

describe('names', () => {
  it('codes, fields and actions read as words', () => {
    expect(label('PARTIALLY_PAID')).toBe('Partially Paid');
    expect(label('NEFT')).toBe('NEFT');
    expect(label(null)).toBe('–');
    expect(fieldLabel('approved_quantity')).toBe('Approved quantity');
    expect(fieldLabel('gst_percentage')).toBe('GST percentage');
    expect(actionLabel('invoice.generate')).toBe('Invoice: generated');
    expect(actionLabel('auth.login')).toBe('Account: signed in');
  });
});

describe('the history', () => {
  it('shows amounts and dates as everywhere else', () => {
    expect(valueText('100000.00', 'total')).toBe('₹1,00,000.00');
    expect(valueText('2026-12-01', 'start_date')).toBe('01/12/2026');
    expect(valueText(true)).toBe('Yes');
    /* A transaction reference that looks like an amount is not one. */
    expect(valueText('100000', 'transaction_reference')).toBe('100000');
  });
  it('shows what changed, and leaves out checksums and lone ids', () => {
    const id = '3fa859bb-32f5-452d-a113-2d773d45b807';
    const { container } = render(<Change before={{ quantity: 30, client_id: id }} after={{ quantity: 28, client_id: id.replace('3', '4'), sha256: 'ab', invoice_id: id, remarks: '' }} />);
    expect(container.textContent).toBe('Quantity: 30 → 28Client: changed');
  });
});
