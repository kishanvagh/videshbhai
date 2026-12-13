export default function SummaryCard({ title, value, subValue, icon: Icon, trend, color = 'gold' }) {
  const colorMap = {
    gold: 'bg-gold-50 text-gold-700 ring-1 ring-gold-200/70',
    green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
    blue: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/70',
    red: 'bg-red-50 text-red-700 ring-1 ring-red-200/70',
    purple: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200/70',
  };
  return (
    <div className="card hover:shadow-md transition-all duration-200">
      <div className="flex items-start justify-between mb-4">
        <div className={`p-2.5 rounded-xl ${colorMap[color] || colorMap.gold}`}>
          {Icon && <Icon size={20} />}
        </div>
        {trend !== undefined && (
          <span
            className={`text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums ${
              trend >= 0
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                : 'bg-red-50 text-red-700 ring-1 ring-red-600/15'
            }`}
          >
            {trend >= 0 ? '+' : ''}
            {trend}%
          </span>
        )}
      </div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500 mb-1">{title}</p>
      <div className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight tabular-nums">{value}</div>
      {subValue && <div className="text-xs text-slate-500 mt-1.5">{subValue}</div>}
    </div>
  );
}
