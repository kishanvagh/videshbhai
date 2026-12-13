export default function LoadingSpinner({ size = 'md', className = '' }) {
  const sizes = { sm: 'w-4 h-4', md: 'w-7 h-7', lg: 'w-10 h-10' };
  return (
    <div
      className={`${sizes[size] || sizes.md} animate-spin rounded-full border-2 border-slate-200 border-t-gold-500 ${className}`}
    />
  );
}

export function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[280px] py-16">
      <div className="text-center">
        <LoadingSpinner size="lg" className="mx-auto mb-3" />
        <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Loading data...</p>
      </div>
    </div>
  );
}
