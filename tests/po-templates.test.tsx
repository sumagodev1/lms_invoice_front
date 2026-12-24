import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { TemplateList } from '../src/pages/po-templates';
import { person, sent, serve, show } from './server';

const template = (over: object = {}) => ({
  id: 't1', code: 'STD', name: 'Standard', description: null, annexure_type_id: null, annexure_name: null, program_id: null, program_name: null, active_version: null, latest_version: 1, purchase_orders: 0, ...over,
});
const list = (...permissions: string[]) => {
  const calls = serve({
    'GET /auth/me': { data: person('Asha', 'po_templates.view', ...permissions) },
    'GET /po-templates': { data: [template(), template({ id: 't2', code: 'ACT', name: 'In force', active_version: { id: 'v2', version: 2, activated_at: '2026-12-01T00:00:00Z' } })] },
    'DELETE /po-templates/t1': { message: 'PO template removed' },
  });
  show(<TemplateList />, '/po-templates');
  return calls;
};

describe('Edit and Delete of the PO templates', () => {
  it('deletes one without an active version, with a reason, and loads the list again', async () => {
    const calls = list('po_templates.configure');
    expect(await screen.findByRole('link', { name: 'Edit Standard' })).toHaveAttribute('href', '/po-templates/t1');
    await userEvent.click(screen.getByRole('button', { name: 'Delete Standard' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByRole('textbox'), 'Made by mistake');
    await userEvent.click(dialog.getByRole('button', { name: 'Delete template' }));
    expect(await screen.findByText('PO template removed')).toBeInTheDocument();
    expect(sent(calls, 'DELETE')[0]!.body).toEqual({ reason: 'Made by mistake' });
    expect(sent(calls, 'GET', '/po-templates').length).toBeGreaterThan(1);
  });
  it('says that an active version is deactivated first', async () => {
    const calls = list('po_templates.configure');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete In force' }));
    const dialog = within(screen.getByRole('alertdialog', { name: 'In force cannot be deleted' }));
    expect(dialog.getByRole('link', { name: 'version 2' })).toHaveAttribute('href', '/po-template-versions/v2');
    expect(sent(calls, 'DELETE')).toHaveLength(0);
  });
  it('offers only View without the permission', async () => {
    list();
    expect(await screen.findByRole('link', { name: 'View Standard' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
  });
});
