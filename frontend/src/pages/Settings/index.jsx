import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { User, Database, Save, Plus, Trash2, Lock } from 'lucide-react';
import TopBar from '../../components/Layout/TopBar';
import { useAuth } from '../../context/AuthContext';
import { getOpeningBalances, createOpeningBalance, deleteOpeningBalance } from '../../api/settings';
import { getParties } from '../../api/parties';
import { formatCurrency, formatDate, CURRENCIES } from '../../utils/formatters';
import api from '../../api/client';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import Modal from '../../components/UI/Modal';

const profileSchema = z.object({
  name: z.string().min(2, 'Name required'),
  businessName: z.string().optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password required'),
  newPassword: z.string().min(6, 'Min 6 characters'),
});

const obSchema = z.object({
  currency: z.string().min(1),
  amount: z.coerce.number().positive('Must be positive'),
  balanceType: z.enum(['receivable', 'cash_held', 'payable']),
  description: z.string().optional(),
  effectiveDate: z.string().min(1, 'Date required'),
  party: z.string().optional(),
});

export default function Settings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('profile');
  const [showOBForm, setShowOBForm] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: partiesData } = useQuery({ queryKey: ['parties-list'], queryFn: () => getParties({ limit: 200 }) });
  const parties = partiesData?.data?.data?.parties || partiesData?.data?.parties || [];
  const { data: obData, isLoading: obLoading } = useQuery({
    queryKey: ['opening-balances'],
    queryFn: getOpeningBalances,
    enabled: activeTab === 'opening-balances',
  });

  const openingBalances = obData?.data?.balances || [];

  const profileForm = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: user?.name || '', businessName: user?.businessName || '' },
  });

  const passwordForm = useForm({ resolver: zodResolver(passwordSchema) });
  const obForm = useForm({
    resolver: zodResolver(obSchema),
    defaultValues: { currency: 'USD', balanceType: 'receivable', effectiveDate: new Date().toISOString().split('T')[0] },
  });

  const handleProfileSave = async (data) => {
    setSaving(true);
    try {
      await api.put('/auth/profile', data);
      toast.success('Profile updated');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (data) => {
    setSaving(true);
    try {
      await api.put('/auth/change-password', data);
      toast.success('Password changed successfully');
      passwordForm.reset();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to change password');
    } finally {
      setSaving(false);
    }
  };

  const createOBMutation = useMutation({
    mutationFn: createOpeningBalance,
    onSuccess: () => {
      toast.success('Opening balance added');
      queryClient.invalidateQueries(['opening-balances']);
      setShowOBForm(false);
      obForm.reset();
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Failed'),
  });

  const deleteOBMutation = useMutation({
    mutationFn: deleteOpeningBalance,
    onSuccess: () => {
      toast.success('Opening balance removed');
      queryClient.invalidateQueries(['opening-balances']);
    },
    onError: (err) => toast.error(err.response?.data?.message || 'Failed'),
  });

  const TABS = [
    { key: 'profile', label: 'Profile', icon: User },
    { key: 'opening-balances', label: 'Opening Balances', icon: Database },
  ];

  return (
    <div className="pb-12">
      <TopBar title="Settings" subtitle="Manage your account, security, and opening balances" />

      <div className="p-4 sm:p-6 max-w-7xl mx-auto">
        <div className="flex flex-col lg:flex-row gap-5 lg:gap-6">
          {/* Tab navigation (horizontal on mobile/tablet, vertical on desktop) */}
          <div className="flex lg:flex-col gap-1.5 lg:w-56 flex-shrink-0 overflow-x-auto pb-1 lg:pb-0">
            {TABS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-2.5 transition-all whitespace-nowrap ${
                  activeTab === key
                    ? 'bg-slate-900 text-white shadow-sm font-semibold'
                    : 'bg-white lg:bg-transparent border border-slate-200/80 lg:border-0 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon size={16} className={activeTab === key ? 'text-gold-400' : 'text-slate-400'} />
                {label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0 space-y-5">
            {activeTab === 'profile' && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <div className="card">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 mb-4 pb-3 border-b border-slate-100 flex items-center gap-2">
                    <User size={17} className="text-gold-600" /> Profile Information
                  </h3>
                  <form onSubmit={profileForm.handleSubmit(handleProfileSave)} className="space-y-4">
                    <div>
                      <label className="label">Full Name</label>
                      <input {...profileForm.register('name')} className="input" />
                      {profileForm.formState.errors.name && (
                        <p className="text-red-500 text-xs mt-1">{profileForm.formState.errors.name.message}</p>
                      )}
                    </div>
                    <div>
                      <label className="label">Business Name</label>
                      <input {...profileForm.register('businessName')} className="input" placeholder="My Jewelry Business" />
                    </div>
                    <div>
                      <label className="label">Email Address</label>
                      <input value={user?.email || ''} disabled className="input cursor-not-allowed" />
                      <p className="text-xs text-slate-400 mt-1">Email cannot be changed</p>
                    </div>
                    <button type="submit" disabled={saving} className="btn-primary">
                      <Save size={14} />{saving ? 'Saving...' : 'Save Profile'}
                    </button>
                  </form>
                </div>

                <div className="card">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 mb-4 pb-3 border-b border-slate-100 flex items-center gap-2">
                    <Lock size={17} className="text-gold-600" /> Change Password
                  </h3>
                  <form onSubmit={passwordForm.handleSubmit(handlePasswordChange)} className="space-y-4">
                    <div>
                      <label className="label">Current Password</label>
                      <input {...passwordForm.register('currentPassword')} type="password" className="input" />
                      {passwordForm.formState.errors.currentPassword && (
                        <p className="text-red-500 text-xs mt-1">{passwordForm.formState.errors.currentPassword.message}</p>
                      )}
                    </div>
                    <div>
                      <label className="label">New Password</label>
                      <input {...passwordForm.register('newPassword')} type="password" className="input" />
                      {passwordForm.formState.errors.newPassword && (
                        <p className="text-red-500 text-xs mt-1">{passwordForm.formState.errors.newPassword.message}</p>
                      )}
                    </div>
                    <button type="submit" disabled={saving} className="btn-primary">
                      <Save size={14} />{saving ? 'Saving...' : 'Change Password'}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {activeTab === 'opening-balances' && (
              <div className="card">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
                      <Database size={17} className="text-gold-600" /> Opening Balances
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Add opening balances for existing customers or currency holdings without creating sales/payment records.
                    </p>
                  </div>
                  <button onClick={() => setShowOBForm(true)} className="btn-primary text-xs py-2">
                    <Plus size={14} /> Add Opening Balance
                  </button>
                </div>

                {obLoading ? <PageLoader /> : openingBalances.length === 0 ? (
                  <div className="text-center py-10 text-slate-400">
                    <Database size={36} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-medium text-slate-600">No opening balances added yet</p>
                  </div>
                ) : (
                  <div className="table-shell">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/80">
                        <tr>
                          <th className="th-cell">Party</th>
                          <th className="th-cell">Type</th>
                          <th className="th-cell text-right">Amount</th>
                          <th className="th-cell">Currency</th>
                          <th className="th-cell">Date</th>
                          <th className="th-cell">Description</th>
                          <th className="th-cell text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {openingBalances.map(ob => (
                          <tr key={ob._id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                              {ob.party?.name || <span className="text-slate-400">— (Central)</span>}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                  ob.balanceType === 'receivable'
                                    ? 'bg-blue-50 text-blue-700'
                                    : ob.balanceType === 'cash_held'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-red-50 text-red-700'
                                }`}
                              >
                                {ob.balanceType.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatCurrency(ob.amount, ob.currency)}
                            </td>
                            <td className="py-3 px-3 text-slate-600 text-xs font-semibold whitespace-nowrap">{ob.currency}</td>
                            <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(ob.effectiveDate)}</td>
                            <td className="py-3 px-3 text-slate-500 text-xs">{ob.description || '—'}</td>
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <button
                                onClick={() => { if (window.confirm('Delete this opening balance?')) deleteOBMutation.mutate(ob._id); }}
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                                title="Delete"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Opening Balance Form Modal */}
      <Modal isOpen={showOBForm} onClose={() => setShowOBForm(false)} title="Add Opening Balance">
        <form onSubmit={obForm.handleSubmit(data => createOBMutation.mutate(data))} className="space-y-4">
          <div>
            <label className="label">Party (optional)</label>
            <select {...obForm.register('party')} className="input">
              <option value="">Central / No Party</option>
              {parties.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Currency *</label>
              <select {...obForm.register('currency')} className="input">
                {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Amount *</label>
              <input {...obForm.register('amount')} type="number" step="0.01" className="input tabular-nums" placeholder="0.00" />
              {obForm.formState.errors.amount && (
                <p className="text-red-500 text-xs mt-1">{obForm.formState.errors.amount.message}</p>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Balance Type *</label>
              <select {...obForm.register('balanceType')} className="input">
                <option value="receivable">Receivable (owed to you)</option>
                <option value="cash_held">Cash Held (foreign currency)</option>
                <option value="payable">Payable (you owe)</option>
              </select>
            </div>
            <div>
              <label className="label">Effective Date *</label>
              <input {...obForm.register('effectiveDate')} type="date" className="input" />
              {obForm.formState.errors.effectiveDate && (
                <p className="text-red-500 text-xs mt-1">{obForm.formState.errors.effectiveDate.message}</p>
              )}
            </div>
          </div>
          <div>
            <label className="label">Description</label>
            <input {...obForm.register('description')} className="input" placeholder="e.g. Outstanding balance from 2023" />
          </div>
          <div className="flex gap-2.5 justify-end pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setShowOBForm(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={createOBMutation.isPending} className="btn-primary">
              {createOBMutation.isPending ? 'Adding...' : 'Add Opening Balance'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
