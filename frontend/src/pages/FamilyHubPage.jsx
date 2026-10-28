// src/pages/FamilyHubPage.jsx — Family registry

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers, addFamilyMember, updateFamilyMember, deleteFamilyMember } from '../services/familyService';
import { FamilyMemberCard } from '../components/family/FamilyMemberCard';
import { isStudentMember, getFamilyHead } from '../utils/family';
import { AddFamilyMemberModal } from '../components/family/AddFamilyMemberModal';
import { Card, CardBody } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { Users, UserPlus } from 'lucide-react';

export function FamilyHubPage({ onSelectStudentForAid }) {
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  // The member being edited (null when adding a new one)
  const [editingMember, setEditingMember] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  // Accessible delete confirmation: store the member pending deletion
  const [pendingDelete, setPendingDelete] = useState(null);

  const familyId = user?.FamilyID || 'FAM-DEFAULT';

  const loadMembers = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchFamilyMembers(familyId);
      setMembers(data);
    } catch (err) {
      setError(err.message || 'Failed to load family members from server.');
    } finally {
      setIsLoading(false);
    }
  }, [familyId]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const closeMemberModal = () => {
    setIsAddModalOpen(false);
    setEditingMember(null);
  };

  const handleSaveMember = async (payload) => {
    try {
      const res = editingMember
        ? await updateFamilyMember(editingMember.FamilyMemberID, payload)
        : await addFamilyMember(payload);
      if (res.success) {
        setActionSuccess(
          editingMember ? `${payload.name} was updated.` : `${payload.name} was added to your family.`
        );
        setTimeout(() => setActionSuccess(null), 4000);
        await loadMembers();
        return { success: true };
      }
      return { success: false, message: res.message };
    } catch (err) {
      return { success: false, message: err.message };
    }
  };

  // Two-step accessible confirmation instead of window.confirm
  const handleDeleteRequest = (memberId) => {
    const member = members.find((m) => m.FamilyMemberID === memberId);
    setPendingDelete(member || { FamilyMemberID: memberId, Name: 'this member' });
  };

  const handleDeleteConfirm = async () => {
    if (!pendingDelete) return;
    const memberId = pendingDelete.FamilyMemberID;
    setPendingDelete(null);
    try {
      const res = await deleteFamilyMember(memberId);
      if (res.success) {
        setActionSuccess('Family member removed.');
        setTimeout(() => setActionSuccess(null), 3000);
        await loadMembers();
      }
    } catch (err) {
      setError(err.message || 'Failed to delete member.');
    }
  };

  const studentCount = members.filter(isStudentMember).length;
  const familyHead = getFamilyHead(members);
  const summary = [
    { label: members.length === 1 ? 'member' : 'members', value: members.length },
    { label: studentCount === 1 ? 'student' : 'students', value: studentCount },
  ];

  return (
    <div className="w-full animate-fade-in">
      {/* Header band */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="text-sm font-medium text-brand-300">Family ID {familyId}</p>
            <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">
              Family Hub
            </h2>
            {!isLoading && members.length > 0 && (
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {summary.map((s) => (
                  <div key={s.label} className="flex items-baseline gap-1.5">
                    <dd className="font-semibold text-slate-100 tabular-nums">{s.value}</dd>
                    <dt className="text-slate-400">{s.label}</dt>
                  </div>
                ))}
              </dl>
            )}
          </div>

          <Button
            variant="primary"
            icon={UserPlus}
            onClick={() => setIsAddModalOpen(true)}
            className="flex-shrink-0 self-start md:self-auto"
          >
            Add family member
          </Button>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {actionSuccess && (
          <Alert type="success" onDismiss={() => setActionSuccess(null)}>
            {actionSuccess}
          </Alert>
        )}

        {error && (
          <Alert type="error" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}

        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your family…</p>
          </div>
        ) : members.length === 0 ? (
          <Card glass className="py-14 px-6 text-center">
            <CardBody className="max-w-md mx-auto flex flex-col items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-brand-950 text-brand-300 flex items-center justify-center" aria-hidden="true">
                <Users className="w-7 h-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white mb-1 text-balance">
                  No family members yet
                </h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Start with yourself, then add your spouse, children and other dependents.
                </p>
              </div>
              <Button variant="primary" icon={UserPlus} onClick={() => setIsAddModalOpen(true)} className="mt-2">
                Add first member
              </Button>
            </CardBody>
          </Card>
        ) : (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-label="Family members">
            {members.map((m) => (
              <FamilyMemberCard
                key={m.FamilyMemberID || m._id}
                member={m}
                isHead={familyHead?.FamilyMemberID === m.FamilyMemberID}
                onEdit={setEditingMember}
                onDelete={handleDeleteRequest}
                onApplyAid={onSelectStudentForAid}
              />
            ))}
          </section>
        )}
      </div>

      {/* Accessible delete confirmation — replaces window.confirm */}
      {pendingDelete && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          aria-describedby="delete-confirm-desc"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
        >
          <div className="glass-panel rounded-xl p-6 max-w-sm w-full flex flex-col gap-4 shadow-raised">
            <h3 id="delete-confirm-title" className="text-base font-semibold text-white">
              Remove family member?
            </h3>
            <p id="delete-confirm-desc" className="text-sm text-slate-300">
              <span className="font-semibold text-white">{pendingDelete.Name}</span>{' '}
              will be removed from your family registry. This can't be undone.
            </p>
            <div className="flex items-center justify-end gap-3">
              <Button variant="ghost" size="sm" onClick={() => setPendingDelete(null)}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={handleDeleteConfirm}>
                Remove
              </Button>
            </div>
          </div>
        </div>
      )}

      <AddFamilyMemberModal
        isOpen={isAddModalOpen || Boolean(editingMember)}
        onClose={closeMemberModal}
        onMemberAdded={handleSaveMember}
        familyId={familyId}
        member={editingMember}
      />
    </div>
  );
}
