export default function StatusBadge({ status }) {
  const classes = {
    active: 'badge-active',
    partial: 'badge-partial',
    settled: 'badge-settled',
    cancelled: 'badge-cancelled',
    advance: 'badge-advance',
    overdue: 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/20',
    reversed: 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-500/15',
    pending: 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
    completed: 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
    allocated: 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
    unallocated: 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-600/15',
  };
  const labels = {
    active: 'Active',
    partial: 'Partial',
    settled: 'Settled',
    cancelled: 'Cancelled',
    advance: 'Advance',
    overdue: 'Overdue',
    reversed: 'Reversed',
    pending: 'Pending',
    completed: 'Completed',
    allocated: 'Allocated',
    unallocated: 'Unallocated',
  };
  const normalized = status ? String(status).toLowerCase() : 'active';
  return <span className={classes[normalized] || 'badge-active'}>{labels[normalized] || status}</span>;
}
