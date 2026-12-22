import { useCallback, useEffect, useState } from 'react';
import {
  SelectInput,
  TextInput,
  validateEmail,
} from '../components/forms/index.js';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const ROLE_OPTIONS = [
  { value: 'owner', label: 'Owner' },
  { value: 'admin', label: 'Admin' },
  { value: 'pharmacist', label: 'Pharmacist' },
  { value: 'inventory_manager', label: 'Inventory Manager' },
  { value: 'staff', label: 'Staff' },
  { value: 'viewer', label: 'Read-only Viewer' },
];

export default function TeamManagementPage({ embedded = false }) {
  const { organization, stores, isMultiStore, role: myRole, can } = useOrganization();
  const canManage = can('team.manage');

  const orgId = organization?.id;
  const initialMembers = orgId ? getCachedGet('/team/members', orgId, null)?.data : null;
  const initialInvites = orgId ? getCachedGet('/team/invitations', orgId, null)?.data : null;
  const initialRoles = getCachedGet('/roles', null, null)?.data;

  const [members, setMembers] = useState(() => initialMembers ?? []);
  const [invitations, setInvitations] = useState(() => initialInvites ?? []);
  const [roles, setRoles] = useState(() => initialRoles ?? []);
  const [loading, setLoading] = useState(() => !(initialMembers && initialInvites));
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Invite modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    role: 'pharmacist',
    all_stores_access: true,
    store_id: '',
  });
  const [inviteErr, setInviteErr] = useState('');
  const [inviting, setInviting] = useState(false);
  const [latestInviteToken, setLatestInviteToken] = useState('');

  // Edit member modal
  const [editingMember, setEditingMember] = useState(null);
  const [memberForm, setMemberForm] = useState({
    role: 'staff',
    status: 'active',
    all_stores_access: true,
    store_ids: [],
  });
  const [memberSaving, setMemberSaving] = useState(false);
  const [memberErr, setMemberErr] = useState('');

  const [refreshTick, setRefreshTick] = useState(0);

  const reloadTeam = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function fetchTeam() {
      const cachedMembers = getCachedGet('/team/members', orgId, null)?.data;
      const cachedInvites = getCachedGet('/team/invitations', orgId, null)?.data;
      const cachedRoles = getCachedGet('/roles', null, null)?.data;
      if (cachedMembers && cachedInvites) {
        setMembers(cachedMembers);
        setInvitations(cachedInvites);
        if (cachedRoles) setRoles(cachedRoles);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const reqOpts = { organizationId: orgId, signal: controller.signal };
        const [mRes, iRes, rRes] = await Promise.all([
          apiRequest('/team/members', reqOpts),
          apiRequest('/team/invitations', reqOpts),
          apiRequest('/roles', { signal: controller.signal }),
        ]);
        setMembers(mRes.data ?? []);
        setInvitations(iRes.data ?? []);
        setRoles(rRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchTeam();
    return () => controller.abort();
  }, [orgId, refreshTick]);

  const assignableRoles = ROLE_OPTIONS.filter(
    (opt) => myRole === 'owner' || opt.value !== 'owner'
  );

  async function handleInviteSubmit(event) {
    event.preventDefault();
    if (inviting) return;
    const emailErr = validateEmail(inviteForm.email);
    if (emailErr) {
      setInviteErr(emailErr);
      return;
    }

    setInviting(true);
    setInviteErr('');
    setLatestInviteToken('');
    try {
      const res = await apiRequest('/team/invitations', {
        method: 'POST',
        organizationId: organization.id,
        body: JSON.stringify({
          email: inviteForm.email.trim(),
          role: inviteForm.role,
          all_stores_access: inviteForm.all_stores_access,
          store_id: inviteForm.all_stores_access ? null : inviteForm.store_id || stores[0]?.id || null,
        }),
      });
      const token = res.data?.invite_token;
      if (token) {
        setLatestInviteToken(`${window.location.origin}/accept-invite?token=${token}`);
      }
      setBanner(`Invitation created for ${inviteForm.email.trim()}.`);
      setInviteOpen(false);
      setInviteForm({ email: '', role: 'pharmacist', all_stores_access: true, store_id: '' });
      reloadTeam();
    } catch (err) {
      setInviteErr(err.message);
    } finally {
      setInviting(false);
    }
  }

  async function handleRevokeInvite(inviteId) {
    try {
      await apiRequest(`/team/invitations/${inviteId}`, {
        method: 'DELETE',
        organizationId: organization.id,
      });
      setBanner('Invitation revoked.');
      reloadTeam();
    } catch (err) {
      setError(err.message);
    }
  }

  function openMemberEditor(member) {
    setEditingMember(member);
    setMemberForm({
      role: member.role,
      status: member.status,
      all_stores_access: member.all_stores_access,
      store_ids: member.store_ids ?? [],
    });
    setMemberErr('');
  }

  async function handleSaveMember(event) {
    event.preventDefault();
    if (!editingMember || memberSaving) return;
    setMemberSaving(true);
    setMemberErr('');
    try {
      await apiRequest(`/team/members/${editingMember.id}`, {
        method: 'PUT',
        organizationId: organization.id,
        body: JSON.stringify(memberForm),
      });
      setEditingMember(null);
      setBanner(`Updated permissions for ${editingMember.full_name}.`);
      reloadTeam();
    } catch (err) {
      setMemberErr(err.message);
    } finally {
      setMemberSaving(false);
    }
  }

  const inviteButton = canManage ? (
    <button
      type="button"
      onClick={() => {
        setInviteErr('');
        setInviteOpen(true);
      }}
      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-teal px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:opacity-90"
    >
      <Icon name="plus" className="h-4 w-4" />
      Invite Member
    </button>
  ) : null;

  return (
    <>
      {embedded ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Team & Permissions</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {isMultiStore
                ? `Manage staff access, store assignments, and roles for ${organization?.name}.`
                : 'Manage staff access and roles for your pharmacy store.'}
            </p>
          </div>
          {inviteButton}
        </div>
      ) : (
        <PageHeader
          title="Team & Permissions"
          description={
            isMultiStore
              ? `Manage staff access, store assignments, and roles for ${organization?.name}.`
              : 'Manage staff access and roles for your pharmacy store.'
          }
          actions={inviteButton}
        />
      )}

      {banner && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {banner}
        </div>
      )}

      {latestInviteToken && (
        <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 p-4 text-xs text-slate-800">
          <p className="font-semibold">Shareable Invitation Link (copy now — shown once):</p>
          <p className="mt-1 break-all font-mono text-slate-700">{latestInviteToken}</p>
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="space-y-6">
        <Panel title="Team Members" bodyClassName="p-0">
          {loading ? (
            <div className="p-5">
              <TableSkeleton rows={4} columns={4} />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Member</th>
                    <th className="px-4 py-3">Role</th>
                    {isMultiStore && <th className="px-4 py-3">Store Access</th>}
                    <th className="px-4 py-3">Status</th>
                    {canManage && <th className="px-5 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.map((member) => (
                    <tr key={member.id}>
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{member.full_name}</p>
                        <p className="text-xs text-slate-500">{member.email}</p>
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-700">
                        {member.role.replaceAll('_', ' ')}
                      </td>
                      {isMultiStore && (
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {member.all_stores_access
                            ? 'All stores'
                            : `${member.store_ids?.length || 0} assigned store(s)`}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                          member.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {member.status}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openMemberEditor(member)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Manage
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Invitations" bodyClassName="p-0">
          {invitations.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No invitations sent yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    {isMultiStore && <th className="px-4 py-3">Scope</th>}
                    <th className="px-4 py-3">Status</th>
                    {canManage && <th className="px-5 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-5 py-3 font-medium text-slate-900">{inv.email}</td>
                      <td className="px-4 py-3 capitalize text-slate-700">{inv.role.replaceAll('_', ' ')}</td>
                      {isMultiStore && (
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {inv.all_stores_access ? 'All stores' : inv.store_name || 'Assigned store'}
                        </td>
                      )}
                      <td className="px-4 py-3 capitalize text-xs text-slate-600">{inv.status}</td>
                      {canManage && (
                        <td className="px-5 py-3 text-right">
                          {inv.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Role Capabilities">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((r) => (
              <div key={r.name} className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3.5">
                <p className="text-sm font-semibold text-slate-900">{r.display_name}</p>
                <p className="mt-1 text-xs text-slate-600">{r.description}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Invite Team Member</h2>
              <button type="button" onClick={() => !inviting && setInviteOpen(false)} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            {inviteErr && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {inviteErr}
              </div>
            )}
            <form onSubmit={handleInviteSubmit} noValidate className="space-y-4">
              <TextInput
                name="email"
                type="email"
                label="Email address"
                value={inviteForm.email}
                onChange={(e) => setInviteForm((p) => ({ ...p, email: e.target.value }))}
                required
                disabled={inviting}
              />
              <SelectInput
                name="role"
                label="Role"
                value={inviteForm.role}
                onChange={(e) => setInviteForm((p) => ({ ...p, role: e.target.value }))}
                options={assignableRoles}
                disabled={inviting}
              />
              {isMultiStore ? (
                <>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={inviteForm.all_stores_access}
                      onChange={(e) => setInviteForm((p) => ({ ...p, all_stores_access: e.target.checked }))}
                    />
                    Grant access to all organization stores
                  </label>
                  {!inviteForm.all_stores_access && stores.length > 0 && (
                    <SelectInput
                      name="store_id"
                      label="Assigned store"
                      value={inviteForm.store_id || stores[0]?.id}
                      onChange={(e) => setInviteForm((p) => ({ ...p, store_id: e.target.value }))}
                      options={stores.map((s) => ({ value: s.id, label: s.name }))}
                      disabled={inviting}
                    />
                  )}
                </>
              ) : (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  Single Pharmacy mode: invited team member will automatically access your pharmacy store.
                </p>
              )}
              <div className="flex justify-end gap-2.5 pt-2">
                <button type="button" onClick={() => setInviteOpen(false)} disabled={inviting} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={inviting} className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {inviting ? 'Sending...' : 'Send Invitation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Manage Member</h2>
                <p className="text-xs text-slate-500">{editingMember.full_name} ({editingMember.email})</p>
              </div>
              <button type="button" onClick={() => !memberSaving && setEditingMember(null)} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            {memberErr && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {memberErr}
              </div>
            )}
            <form onSubmit={handleSaveMember} className="space-y-4">
              <SelectInput
                name="role"
                label="Role"
                value={memberForm.role}
                onChange={(e) => setMemberForm((p) => ({ ...p, role: e.target.value }))}
                options={assignableRoles}
                disabled={memberSaving}
              />
              <SelectInput
                name="status"
                label="Status"
                value={memberForm.status}
                onChange={(e) => setMemberForm((p) => ({ ...p, status: e.target.value }))}
                options={[
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                  { value: 'suspended', label: 'Suspended' },
                ]}
                disabled={memberSaving}
              />
              {isMultiStore && (
                <>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={memberForm.all_stores_access}
                      onChange={(e) => setMemberForm((p) => ({ ...p, all_stores_access: e.target.checked }))}
                    />
                    Access to all stores
                  </label>
                  {!memberForm.all_stores_access && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-slate-700">Authorized stores</p>
                      <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2.5">
                        {stores.map((s) => {
                          const checked = memberForm.store_ids.includes(s.id);
                          return (
                            <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setMemberForm((p) => ({
                                    ...p,
                                    store_ids: e.target.checked
                                      ? [...p.store_ids, s.id]
                                      : p.store_ids.filter((id) => id !== s.id),
                                  }));
                                }}
                              />
                              {s.name}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-end gap-2.5 pt-2">
                <button type="button" onClick={() => setEditingMember(null)} disabled={memberSaving} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={memberSaving} className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {memberSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
