// src/components/family/FamilyMemberCard.jsx — A short summary of one person. Everything else is on their own page.
// The whole card opens the person; the Apply button is the only other thing you can press.

import { ArrowRight } from 'lucide-react';
import { isStudentMember, ageLabel, getInitials, missingDetails, isSelfRelation } from '../../utils/family';

export function FamilyMemberCard({ member, isHead, onOpen, onApplyAid }) {
  const isStudent = isStudentMember(member);
  const isYou = isSelfRelation(member.Relation);
  const meta = [isYou ? 'You' : member.Relation, ageLabel(member.DOB)].filter(Boolean).join(' · ');
  const missing = missingDetails(member);
  // One useful line: where they study, otherwise what they do
  const detail = isStudent ? member.SchoolCollege || member.Education : member.Occupation || member.Education;

  return (
    <article className="relative rounded-xl glass-card flex flex-col transition-colors hover:border-brand-700 focus-within:ring-2 focus-within:ring-brand-400">
      <div className="p-5 flex items-start gap-3 flex-1">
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
            <div className="mt-2 flex flex-wrap gap-1.5">
              {isHead && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-brand-950 text-brand-300">Family head</span>}
              {isStudent && <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-info-950 text-info-300">Student</span>}
            </div>
          )}

          {detail && <p className="mt-2 text-sm text-slate-300 line-clamp-2">{detail}</p>}
          {missing.length > 0 && (
            <p className="mt-2 inline-block text-xs font-medium px-1.5 py-0.5 rounded bg-warning-950 text-warning-300">
              Add {missing.join(' and ')}
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-slate-800 px-3 py-2 flex items-center justify-between gap-2 min-h-[3rem]">
        <span className="px-2 py-1 text-sm font-medium text-slate-300 inline-flex items-center gap-1.5" aria-hidden="true">
          View details
          <ArrowRight className="w-4 h-4" />
        </span>
        {isStudent && onApplyAid && (
          <button
            type="button"
            onClick={() => onApplyAid(member)}
            aria-label={`Apply for a loan or scholarship for ${member.Name}`}
            className="relative z-10 px-2 py-1 rounded-md text-sm font-medium cursor-pointer transition-colors text-brand-400 hover:text-brand-300 hover:bg-brand-950/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            Apply for support
          </button>
        )}
      </div>
    </article>
  );
}
