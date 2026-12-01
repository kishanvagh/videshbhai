import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Coins,
  ArrowUpRight
} from 'lucide-react';
import toast from 'react-hot-toast';
import TopBar from '../../components/Layout/TopBar';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import { getDashboardSummary, getCurrencyPositions } from '../../api/dashboard';
import { formatCurrency, getCurrencySymbol } from '../../utils/formatters';

export default function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [currencyPositions, setCurrencyPositions] = useState([]);

  // Filters
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const [summaryRes, fxRes] = await Promise.all([
        getDashboardSummary(params),
        getCurrencyPositions(),
      ]);

      setSummary(summaryRes.data.data || summaryRes.data || {});

      const fxData = fxRes.data.data || fxRes.data || {};
      setCurrencyPositions(Array.isArray(fxData) ? fxData : fxData.holdings || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [startDate, endDate]);

  if (loading && !summary) {
    return <PageLoader />;
  }

  return (
    <div className="pb-12">
      <TopBar title="Dashboard" subtitle="Overview of Sales, Cash Flows & Multi-Currency Positions">
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="input py-1 text-xs w-36 bg-gray-50 border-gray-200"
            title="Start Date"
          />
          <span className="text-gray-400 text-xs">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="input py-1 text-xs w-36 bg-gray-50 border-gray-200"
            title="End Date"
          />
          {(startDate || endDate) && (
            <button
              onClick={() => { setStartDate(''); setEndDate(''); }}
              className="text-xs text-gold-600 hover:underline px-1"
            >
              Reset
            </button>
          )}
        </div>
      </TopBar>

      <div className="p-6 space-y-6 max-w-7xl mx-auto">
        {/* Currency Holdings Panel */}
        <div className="card">
          <div className="flex items-center justify-between mb-4 border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <Coins className="text-gold-500" size={20} />
              <h2 className="text-base font-bold text-slate-800">Currency Wallet (Foreign Holdings)</h2>
            </div>
            <Link to="/currency-exchange" className="text-xs font-semibold text-gold-600 hover:text-gold-700 flex items-center gap-1">
              Exchange Currency <ArrowUpRight size={14} />
            </Link>
          </div>
          
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {currencyPositions && currencyPositions.length > 0 ? (
              currencyPositions.map((pos) => {
                const bal = parseFloat(pos.currentHolding ?? pos.currentBalance ?? pos.balance ?? 0);
                const isPositive = bal > 0;
                return (
                  <div key={pos.currency} className="p-3 rounded-lg border border-gray-100 bg-gray-50/50">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-slate-600 px-2 py-0.5 bg-white rounded shadow-xs border border-gray-100">
                        {pos.currency}
                      </span>
                      <span className="text-xs text-gray-400 font-mono">{getCurrencySymbol(pos.currency)}</span>
                    </div>
                    <p className={`text-base font-bold ${isPositive ? 'text-slate-800' : 'text-gray-400'}`}>
                      {formatCurrency(bal, pos.currency)}
                    </p>
                    <p className="text-[10px] text-gray-400 mt-1">
                      Recv: {formatCurrency(pos.totalReceived || 0, pos.currency)}
                    </p>
                  </div>
                );
              })
            ) : (
              <div className="col-span-full py-4 text-center text-sm text-gray-400">
                No foreign currency balances recorded yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
