// src/components/applications/ApplyModal.jsx — React-native application modal

import { useState, useRef, useEffect } from 'react';
import { Card, CardHeader, CardBody, CardFooter } from '../common/Card';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { submitApplication } from '../../services/applicationService';
import { X, GraduationCap, Calculator } from 'lucide-react';

const CATEGORIES = [
  'Education Loan',
  'Scholarship',
  'Medical Grant',
  'Welfare Assistance',
];

// Shared input/select class strings
const inputCls =
  'w-full px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-sm text-white' +
  ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:border-brand-500' +
  ' placeholder:text-slate-500';

const selectCls =
  'w-full px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800 text-sm text-white cursor-pointer' +
  ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:border-brand-500';

export function ApplyModal({ isOpen, onClose, onSubmitted, user, familyMembers = [] }) {
  const [formData, setFormData] = useState({
    applicantName: user?.Name || '',
    category: 'Education Loan',
    subCategory: 'Higher Education',
    academicYear: '2024-25',
    courseName: '',
    institutionName: '',
    marksPercent: '',
    amountRequested: '',
    parentContribution: '',
    remarks: '',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Focus first field on open
  const firstFieldRef = useRef(null);
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => firstFieldRef.current?.focus(), 50);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSelectStudent = (e) => {
    const name = e.target.value;
    const member = familyMembers.find((m) => m.Name === name);
    setFormData((prev) => ({
      ...prev,
      applicantName: name,
      courseName: member?.Education || prev.courseName,
      institutionName: member?.SchoolCollege || prev.institutionName,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!formData.applicantName || !formData.amountRequested) {
      setError('Applicant name and requested amount are required.');
      firstFieldRef.current?.focus();
      return;
    }

    setIsLoading(true);
    try {
      const payload = {
        memberId: user?.MemberID,
        familyId: user?.FamilyID,
        applicantName: formData.applicantName,
        category: formData.category,
        subCategory: formData.subCategory,
        academicYear: formData.academicYear,
        courseName: formData.courseName,
        institutionName: formData.institutionName,
        marksPercent: formData.marksPercent,
        amountRequested: formData.amountRequested,
        remarks: formData.remarks,
      };

      const res = await submitApplication(payload);
      if (res && res.success) {
        if (onSubmitted) onSubmitted(res.application);
        onClose();
      } else {
        setError(res?.message || 'Failed to submit application.');
      }
    } catch (err) {
      setError(err.message || 'An error occurred while submitting.');
    } finally {
      setIsLoading(false);
    }
  };

  // Keyboard: Escape closes modal
  const handleKeyDown = (e) => {
    if (e.key === 'Escape') onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-modal-title"
      onKeyDown={handleKeyDown}
    >
      <Card glass glow className="w-full max-w-xl max-h-[90vh] overflow-y-auto border-slate-700/80">
        <CardHeader className="flex items-center justify-between pb-4">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-accent-400" aria-hidden="true" />
            <h2 id="apply-modal-title" className="font-bold text-lg text-white">
              Apply for Education Grant / Loan
            </h2>
          </div>
          <button
            onClick={onClose}
            type="button"
            aria-label="Close application dialog"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </CardHeader>

        <form onSubmit={handleSubmit} noValidate>
          <CardBody className="flex flex-col gap-4">
            {error && <Alert type="error">{error}</Alert>}

            {/* Quick Pick Beneficiary from Family */}
            {familyMembers.length > 0 && (
              <div>
                <label htmlFor="familyMemberPicker" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Pick Beneficiary from Family Tree
                </label>
                <select
                  id="familyMemberPicker"
                  onChange={handleSelectStudent}
                  autoComplete="off"
                  className={selectCls}
                >
                  <option value="">— Select registered family member —</option>
                  {familyMembers.map((m) => (
                    <option key={m.FamilyMemberID || m._id} value={m.Name} className="bg-slate-900">
                      {m.Name} ({m.Relation})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Student Name */}
            <div>
              <label htmlFor="applicantName" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Applicant / Student Name <span aria-hidden="true">*</span>
              </label>
              <input
                ref={firstFieldRef}
                id="applicantName"
                type="text"
                name="applicantName"
                required
                aria-required="true"
                value={formData.applicantName}
                onChange={handleChange}
                placeholder="Full name of student…"
                autoComplete="name"
                className={inputCls}
              />
            </div>

            {/* Category & Academic Year */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="category" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Application Category <span aria-hidden="true">*</span>
                </label>
                <select
                  id="category"
                  name="category"
                  value={formData.category}
                  onChange={handleChange}
                  autoComplete="off"
                  className={selectCls}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c} className="bg-slate-900">{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="academicYear" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Academic Year
                </label>
                <select
                  id="academicYear"
                  name="academicYear"
                  value={formData.academicYear}
                  onChange={handleChange}
                  autoComplete="off"
                  className={selectCls}
                >
                  <option value="2024-25" className="bg-slate-900">2024–25</option>
                  <option value="2023-24" className="bg-slate-900">2023–24</option>
                </select>
              </div>
            </div>

            {/* Course & Institution */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="courseName" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Course / Degree Name
                </label>
                <input
                  id="courseName"
                  type="text"
                  name="courseName"
                  placeholder="e.g. B.Tech Computer Engineering…"
                  value={formData.courseName}
                  onChange={handleChange}
                  autoComplete="off"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="institutionName" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  School / College Name
                </label>
                <input
                  id="institutionName"
                  type="text"
                  name="institutionName"
                  placeholder="e.g. Somaiya College, Mumbai…"
                  value={formData.institutionName}
                  onChange={handleChange}
                  autoComplete="organization"
                  className={inputCls}
                />
              </div>
            </div>

            {/* Marks & Amount Requested */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="marksPercent" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Last Result / Percentage (%)
                </label>
                <input
                  id="marksPercent"
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  name="marksPercent"
                  placeholder="e.g. 78.5…"
                  inputMode="decimal"
                  value={formData.marksPercent}
                  onChange={handleChange}
                  autoComplete="off"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="amountRequested" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Amount Requested (₹) <span aria-hidden="true">*</span>
                </label>
                <input
                  id="amountRequested"
                  type="number"
                  name="amountRequested"
                  required
                  aria-required="true"
                  placeholder="e.g. 150000…"
                  inputMode="decimal"
                  min="0"
                  value={formData.amountRequested}
                  onChange={handleChange}
                  autoComplete="off"
                  className={inputCls}
                />
              </div>
            </div>

            {/* Remarks / Purpose */}
            <div>
              <label htmlFor="remarks" className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Remarks / Purpose of Grant
              </label>
              <textarea
                id="remarks"
                name="remarks"
                rows={2}
                placeholder="Mention semester fees, hostel fees, or any special considerations…"
                value={formData.remarks}
                onChange={handleChange}
                autoComplete="off"
                className={`${inputCls} resize-none`}
              />
            </div>

            {/* Policy Info Box */}
            <div className="p-3 rounded-xl bg-slate-950/40 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-brand-400 flex-shrink-0" aria-hidden="true" />
              <span>
                Under Policy 2023–24, applications are screened for 2+ years Mandal membership and academic performance.
              </span>
            </div>
          </CardBody>

          <CardFooter className="flex items-center justify-end gap-3 pt-4">
            <Button variant="ghost" size="md" onClick={onClose} disabled={isLoading} type="button">
              Cancel
            </Button>
            <Button variant="primary" size="md" type="submit" isLoading={isLoading}>
              Submit Application
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
