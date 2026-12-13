import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, Plus, Search, Edit2, Eye, Trash2, ArrowLeftRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getParties, deleteParty } from '../../api/parties';
import TopBar from '../../components/Layout/TopBar';
import Modal from '../../components/UI/Modal';
import EmptyState from '../../components/UI/EmptyState';
import Pagination from '../../components/UI/Pagination';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import PartyForm from './PartyForm';
import { COUNTRIES } from '../../utils/formatters';

function PartyTable({ parties, onEdit, onDelete }) {
  return (
    <div className="table-shell">
      <table className="w-full text-sm">
        <thead className="bg-slate-50/80">
          <tr>
            <th className="th-cell">Party Name</th>
            <th className="th-cell">Type</th>
            <th className="th-cell">Country</th>
            <th className="th-cell">Contact</th>
            <th className="th-cell">Email</th>
            <th className="th-cell">Currency</th>
            <th className="th-cell">Status</th>
            <th className="th-cell text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {parties.map((party) => (
            <tr key={party._id} className="hover:bg-slate-50/80 transition-colors">
              <td className="py-3 px-3 whitespace-nowrap">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-gold-100 border border-gold-200/70 flex items-center justify-center text-gold-800 font-bold text-xs shrink-0">
                    {party.name.charAt(0).toUpperCase()}
                  </div>
                  <Link
                    to={`/parties/${party._id}`}
                    className="font-semibold text-slate-900 hover:text-gold-700 hover:underline"
                  >
                    {party.name}
                  </Link>
                </div>
              </td>
              <td className="py-3 px-3 whitespace-nowrap">
                {party.partyType === 'exchange' ? (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-600/15">
                    Exchange
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gold-50 text-gold-800 ring-1 ring-inset ring-gold-600/20">
                    Sales
                  </span>
                )}
              </td>
              <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{party.country}</td>
              <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{party.contactPerson || '—'}</td>
              <td className="py-3 px-3 text-slate-500 whitespace-nowrap">{party.email || '—'}</td>
              <td className="py-3 px-3 whitespace-nowrap">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700">
                  {party.preferredCurrency}
                </span>
              </td>
              <td className="py-3 px-3 whitespace-nowrap">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ring-1 ring-inset ${
                    party.isActive
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                      : 'bg-slate-100 text-slate-500 ring-slate-500/15'
                  }`}
                >
                  {party.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="py-3 px-3 whitespace-nowrap">
                <div className="flex items-center gap-1 justify-end">
                  <Link
                    to={`/parties/${party._id}`}
                    className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-500 hover:text-blue-700 transition-colors"
                    title="View Details"
                  >
                    <Eye size={15} />
                  </Link>
                  <button
                    onClick={() => onEdit(party)}
                    className="p-1.5 rounded-lg hover:bg-gold-50 text-slate-500 hover:text-gold-700 transition-colors"
                    title="Edit"
                  >
                    <Edit2 size={15} />
                  </button>
                  <button
                    onClick={() => onDelete(party)}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                    title="Delete"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Parties() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [country, setCountry] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editParty, setEditParty] = useState(null);
  const [defaultPartyType, setDefaultPartyType] = useState('sales');
  const [partyToDelete, setPartyToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['parties', page, search, country],
    queryFn: () => getParties({ page, limit: 100, search, country }),
    keepPreviousData: true,
  });

  const handleDelete = async () => {
    if (!partyToDelete) return;
    try {
      setDeleting(true);
      await deleteParty(partyToDelete._id);
      toast.success('Party deleted successfully');
      setPartyToDelete(null);
      queryClient.invalidateQueries(['parties']);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete party');
    } finally {
      setDeleting(false);
    }
  };

  const allParties = data?.data?.data?.parties || data?.data?.parties || [];
  const pagination = data?.data?.data?.pagination || data?.data?.pagination;

  const salesParties = allParties.filter(p => !p.partyType || p.partyType === 'sales');
  const exchangeParties = allParties.filter(p => p.partyType === 'exchange');

  const handleOpenAdd = (type) => {
    setEditParty(null);
    setDefaultPartyType(type);
    setShowForm(true);
  };

  const handleEdit = (party) => {
    setEditParty(party);
    setDefaultPartyType(party.partyType || 'sales');
    setShowForm(true);
  };

  return (
    <div className="pb-12">
      <TopBar title="Parties / Customers" subtitle="Manage your sales customers and currency exchange agents" />

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Filters */}
        <div className="card p-4 sm:p-5">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <div className="flex gap-3 flex-wrap flex-1">
              <div className="relative flex-1 sm:flex-initial">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search parties..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  className="input pl-9 w-full sm:w-64 text-xs"
                />
              </div>
              <select
                value={country}
                onChange={(e) => { setCountry(e.target.value); setPage(1); }}
                className="input w-full sm:w-44 text-xs"
              >
                <option value="">All Countries</option>
                {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : (
          <>
            {/* Sales Parties Section */}
            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-gold-50 text-gold-700">
                    <Users size={16} />
                  </div>
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900">Sales Parties</h2>
                  <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full tabular-nums">
                    {salesParties.length}
                  </span>
                </div>
                <button onClick={() => handleOpenAdd('sales')} className="btn-primary text-xs py-2">
                  <Plus size={14} /> Add Sales Party
                </button>
              </div>
              {salesParties.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No sales parties found"
                  description="Add customers you sell items to"
                  action={<button onClick={() => handleOpenAdd('sales')} className="btn-primary text-xs"><Plus size={15} /> Add Sales Party</button>}
                />
              ) : (
                <PartyTable parties={salesParties} onEdit={handleEdit} onDelete={setPartyToDelete} />
              )}
            </div>

            {/* Exchange Parties Section */}
            <div className="card">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-violet-50 text-violet-700">
                    <ArrowLeftRight size={16} />
                  </div>
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900">Currency Exchange Parties</h2>
                  <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full tabular-nums">
                    {exchangeParties.length}
                  </span>
                </div>
                <button onClick={() => handleOpenAdd('exchange')} className="btn-primary text-xs py-2">
                  <Plus size={14} /> Add Exchange Party
                </button>
              </div>
              {exchangeParties.length === 0 ? (
                <EmptyState
                  icon={ArrowLeftRight}
                  title="No exchange parties found"
                  description="Add currency exchange agents or brokers you work with"
                  action={<button onClick={() => handleOpenAdd('exchange')} className="btn-primary text-xs"><Plus size={15} /> Add Exchange Party</button>}
                />
              ) : (
                <PartyTable parties={exchangeParties} onEdit={handleEdit} onDelete={setPartyToDelete} />
              )}
            </div>

            <Pagination page={page} totalPages={pagination?.pages || 1} onPageChange={setPage} />
          </>
        )}
      </div>

      <Modal
        isOpen={showForm}
        onClose={() => { setShowForm(false); setEditParty(null); }}
        title={editParty ? 'Edit Party' : 'Add New Party'}
      >
        <PartyForm
          party={editParty}
          defaultPartyType={defaultPartyType}
          onSuccess={() => {
            setShowForm(false);
            setEditParty(null);
            queryClient.invalidateQueries(['parties']);
          }}
        />
      </Modal>

      <ConfirmDialog
        isOpen={!!partyToDelete}
        onClose={() => setPartyToDelete(null)}
        onConfirm={handleDelete}
        title="Delete Party?"
        message={`Are you sure you want to permanently delete "${partyToDelete?.name}"? This action cannot be undone.`}
        confirmText="Delete Party"
        confirmClassName="btn-danger"
        loading={deleting}
      />
    </div>
  );
}
