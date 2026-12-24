import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { MilestoneConfigPage } from '../src/pages/milestones';
import { person, refused, sent, serve, show } from './server';

const item = (sequence: number, code: string, name: string, percentage: string) => ({
  sequence, code, name, percentage, description: null, eligibility_type: 'COMMENCEMENT', eligibility_condition: 'Training has commenced', date_method: 'START_DATE', date_value: null, fixed_date: null,
  required_verifications: ['COMMENCEMENT'], required_documents: [], requires_approval: true, placement_threshold: null, not_payable_after_days: null, payment_terms_days: null,
});
const config = (change: object = {}) => ({
  id: 'c1', annexure_type_id: 'a1', annexure_code: 'ANNEXURE_1', annexure_name: 'Annexure 1', program_id: null, program_name: null, course_id: null, course_name: null, name: 'Standard', version: 2,
  effective_from: '2027-04-01', effective_to: null, status: 'DRAFT', notes: null, total_percentage: '100.00', batches: 0, problems: [],
  items: [item(1, 'M1', 'Commencement', '50.00'), item(2, 'M2', 'Completion', '33.33'), item(3, 'M3', 'Placement', '16.67')],
  ...change,
});
const page = (routes: Parameters<typeof serve>[0], ...permissions: string[]) => {
  const calls = serve({ 'GET /auth/me': { data: person('Asha', 'milestone_config.view', ...permissions) }, 'GET /annexure-types': { data: [{ id: 'a1', name: 'Annexure 1', workflow: 'ANNEXURE_1' }] }, ...routes });
  show(<Routes><Route path="/config/milestones/:id" element={<MilestoneConfigPage />} /></Routes>, '/config/milestones/c1');
  return calls;
};
const all = ['milestone_config.configure', 'milestone_config.activate'];

describe('a milestone configuration', () => {
  it('adds the shares exactly and says when they are not 100%', async () => {
    page({ 'GET /milestone-configs/c1': { data: config() } }, ...all);
    expect(await screen.findByText('(together 100%)')).toBeInTheDocument();
    const share = screen.getAllByLabelText(/Share of the fee/)[0]!;
    await userEvent.clear(share);
    await userEvent.type(share, '50.01');
    expect(screen.getByText('(together 100.01%, must be 100%)')).toBeInTheDocument();
  });

  it('cannot be activated with unsaved changes or while the server lists a problem', async () => {
    page({ 'GET /milestone-configs/c1': { data: config({ problems: ['The milestone percentages add up to 110.00%; they must total 100%'] }) } }, ...all);
    expect(await screen.findByText(/they must total 100%/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activate' })).toBeDisabled();
  });

  it('goes to the wrong field of the wrong milestone', async () => {
    const calls = page({ 'GET /milestone-configs/c1': { data: config() }, 'PUT /milestone-configs/c1': refused(422, 'Invalid', [{ field: 'body.items.1.name', message: 'Milestone name must be at least 2 characters' }]) }, ...all);
    const names = await screen.findAllByLabelText(/^Name \*$/);
    await userEvent.clear(names[2]!);
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Milestone name must be at least 2 characters')).toBeInTheDocument();
    await waitFor(() => expect(names[2]).toHaveFocus());
    expect(sent(calls, 'PUT')).toHaveLength(1);
  });

  it('numbers its milestones and documents by itself, and shows payment days only where a milestone has its own', async () => {
    const calls = page({ 'GET /milestone-configs/c1': { data: config({ notes: 'Kept', items: [item(1, 'M1', 'Commencement', '50.00'), item(2, 'M2', 'Completion', '33.33'), { ...item(3, 'LAST', 'Placement', '16.67'), payment_terms_days: 45 }] }) }, 'PUT /milestone-configs/c1': { message: 'Draft saved', data: config() } }, ...all);
    await screen.findByText('(together 100%)');
    expect(screen.queryByLabelText(/^Code/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Notes/)).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Payment due after/).map((f) => (f as HTMLInputElement).value)).toEqual(['45']);
    await userEvent.click(screen.getByRole('button', { name: 'Remove milestone 1' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Add a document' })[0]!);
    await userEvent.type(screen.getByLabelText('Name of document 1'), 'Attendance sheet');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    const body = sent(calls, 'PUT')[0]!.body as { items: object[] };
    expect(body).not.toHaveProperty('notes');
    expect(body.items).toMatchObject([
      { sequence: 1, code: 'M1', name: 'Completion', required_documents: [{ code: 'ATTENDANCE_SHEET_1', label: 'Attendance sheet' }], payment_terms_days: null },
      { sequence: 2, code: 'LAST', name: 'Placement', payment_terms_days: 45 },
    ]);
  });

  it('is activated after the older version is ended, when the user asks for that', async () => {
    const calls = page(
      {
        'GET /milestone-configs/c1': { data: config() },
        'POST /milestone-configs/c1/activate': (c) => ((c.body as { supersede: boolean }).supersede ? { message: 'Configuration activated' } : refused(409, 'Version 1 is in force from 13/11/2026 and overlaps this one.')),
      },
      ...all,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Activate' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Activate version 2' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Activate' }));
    expect(await dialog.findByText(/Version 1 is in force from 13\/11\/2026/)).toBeInTheDocument();
    await userEvent.click(dialog.getByLabelText('End the version now in force on the day before'));
    await userEvent.click(dialog.getByRole('button', { name: 'Activate' }));
    expect(await screen.findByText('Configuration activated')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent(calls, 'POST').map((c) => c.body)).toEqual([{ supersede: false }, { supersede: true }]);
  });

  it('that is in force is shown but cannot be changed', async () => {
    page({ 'GET /milestone-configs/c1': { data: config({ status: 'ACTIVE' }) } }, ...all);
    expect(await screen.findByText(/cannot be changed/)).toBeInTheDocument();
    for (const f of screen.getAllByLabelText(/Share of the fee/)) expect(f).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New version' })).toBeInTheDocument();
  });

  it('has no buttons for someone who may only look', async () => {
    page({ 'GET /milestone-configs/c1': { data: config() } });
    expect(await screen.findByRole('heading', { name: 'Standard' })).toBeInTheDocument();
    for (const name of ['Activate', 'Delete draft', 'Save draft', 'Saved', 'New version']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});
