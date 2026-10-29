// src/components/family/FamilyMemberCard.jsx — A short summary of one person. Everything else is on their own page.
// The whole card opens the person; the Apply button (students only) is the only other thing you can press.

import { ChevronRight } from 'lucide-react';
import { isStudentMember, ageLabel, getInitials, missingDetails, isSelfRelation } from '../../utils/family';

export function FamilyMemberCard({ member, isHead, onOpen, onApplyAid }) {
  const isStudent = isStudentMember(member);
  const isYou = isSelfRelation(member.Relation);
  const meta = [isYou ? 'You' : (member.Relation || '').replace(/\s*\(.*\)$/, ''), ageLabel(member.DOB)].filter(Boolean).join(' · ');
  const missing = missingDetails(member);
  // Two useful lines, so every card is about the same height: where they study and what, or what they do and how far they studied
  const lines = isStudent
    ? [member.SchoolCollege, member.Education && `Studying ${member.Education}`]
    : [member.Occupation, member.EducationLevel && `Education: ${member.EducationLevel}`];

  return (
    <article className="relative rounded-xl glass-card flex flex-col transition-colors hover:border-brand-700 focus-within:ring-2 focus-within:ring-brand-400">
      <div className="p-5 pb-4 flex items-start gap-3 flex-1">
        <div
          className="w-11 h-11 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-sm font-semibold"
          aria-hidden="true"
        >
          {getInitials(member.Name)}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold">
            {/* The stretched link makes the whole card clickable */}
            <button
              type="button"
              onClick={() => onOpen(member)}
              className="max-w-full truncate text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
            >
              {member.Name}
            </button>
          </h3>
          {meta && <p className="text-sm text-slate-400 truncate">{meta}</p>}

          {(isHead || isStudent) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {isHead && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-brand-950 text-brand-300">Family head</span>}
              {isStudent && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-info-950 text-info-300">Student</span>}
            </div>
          )}

          {lines.filter(Boolean).length > 0 && (
            <div className="mt-2 text-sm text-slate-300">
              {lines.filter(Boolean).map((line) => <p key={line} className="line-clamp-1">{line}</p>)}
            </div>
          )}
          {missing.length > 0 && (
            <p className="mt-2 inline-block text-xs font-medium px-1.5 py-0.5 rounded bg-warning-950 text-warning-300">
              Add {missing.join(' and ')}
            </p>
          )}
        </div>
        <ChevronRight className="w-5 h-5 flex-shrink-0 text-slate-500 mt-3" aria-hidden="true" />
      </div>

      {isStudent && onApplyAid && (
        <div className="px-5 pb-4">
          <button
            type="button"
            onClick={() => onApplyAid(member)}
            aria-label={`Apply for a loan or scholarship for ${member.Name}`}
            className="relative z-10 w-full sm:w-auto px-3 h-9 rounded-lg border border-brand-700 text-sm font-medium cursor-pointer transition-colors text-brand-300 hover:text-white hover:bg-brand-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            Apply for support
          </button>
        </div>
      )}
    </article>
  );
}
