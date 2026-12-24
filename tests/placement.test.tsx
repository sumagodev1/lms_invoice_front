import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Verifications } from '../src/pages/verifications';
import type { Batch } from '../src/types';
import { person, sent, serve, show } from './server';

const batch = { id: 'b1', name: 'Batch 1', status: 'APPROVED', milestones: [{ code: 'M3', needs_placement: true, required_documents: [{ code: 'PLACEMENT_EVIDENCE', label: 'Placement evidence' }] }] } as unknown as Batch;
const placement = (documents: object[]) => ({
  id: 'v1', batch_id: 'b1', kind: 'PLACEMENT', status: 'SUBMITTED', event_date: '2026-12-20', remarks: null, submitted_at: '2026-12-20T05:00:00Z', submitted_by: 'u9', submitted_by_name: 'Ravi', decided_at: null, decided_by_name: null,
  decision_reason: null, placement: { successful_candidates: 20, employed: 14, self_employed: 3, in_both: 0, placement_percentage: '85.00' }, documents,
});
const approve = async (documents: object[]) => {
  const calls = serve({
    'GET /auth/me': { data: person('Asha', 'verifications.view', 'verifications.create', 'verifications.approve') },
    'GET /batches/b1/verifications': { data: [placement(documents)] },
    'POST /verifications/v1/approve': { message: 'Verification approved' },
  });
  show(<Verifications batch={batch} onChanged={() => {}} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
  return { calls, dialog: within(screen.getByRole('dialog', { name: 'Approve the placement' })) };
};

describe('approving a placement', () => {
  it('says first which document the invoice still needs, since none can be added afterwards', async () => {
    const { calls, dialog } = await approve([]);
    expect(dialog.getByText(/Add first: Placement evidence\. .*cannot be added after the approval/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(sent(calls, 'POST')).toHaveLength(0);
  });
  it('has nothing to warn about when its evidence is there', async () => {
    const { calls, dialog } = await approve([{ id: 'd1', kind: 'PLACEMENT_EVIDENCE', file_name: 'evidence.pdf', size_bytes: 1000 }]);
    expect(dialog.queryByText(/Add first/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Verification approved')).toBeInTheDocument();
    expect(sent(calls, 'POST')[0]!.path).toBe('/verifications/v1/approve');
  });
});
