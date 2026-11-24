// src/components/common/SortHeader.jsx — A column name in a list that sorts. Used only where the order helps someone
// choose what to do next. The first click picks the more useful order; the next turns it round. The arrow and the
// words say which way it is sorted now, so it does not rely on the arrow alone.
// ids: the two orders, the more useful first; words: how each is said ("largest first", "smallest first").

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export function SortHeader({ label, ids, words, current, onSort, right = false }) {
  const at = ids.indexOf(current);
  const next = at === 0 ? ids[1] : ids[0];
  const Arrow = at === 1 ? ArrowUp : ArrowDown;
  return (
    <span className={right ? 'flex justify-end' : 'flex'}>
      <button
        type="button"
        onClick={() => onSort(next)}
        aria-label={`${label}: sort ${words[ids.indexOf(next)]}${at === -1 ? '' : `. Now ${words[at]}`}`}
        className={`-mx-1 px-1 inline-flex items-center gap-1 rounded cursor-pointer hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${at === -1 ? '' : 'text-slate-200'}`}
      >
        {label}
        {at === -1
          ? <ArrowUpDown className="w-3.5 h-3.5 opacity-50" aria-hidden="true" />
          : <Arrow className="w-3.5 h-3.5" aria-hidden="true" />}
      </button>
    </span>
  );
}
