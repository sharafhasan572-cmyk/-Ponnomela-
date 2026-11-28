import {
  CheckCircle2,
  Clock,
  Heart,
  LogOut,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Trash2,
  Truck,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { BD_DIVISIONS } from '../data/bdLocations';
import type { Language, Order, OrderItem, OrderStatus, Product, SavedAddress, User } from '../types';
import { apiFetch, formatBDT, setAuthToken } from '../utils/api';
import { SafeImage } from './SafeImage';

const DELIVERY_STEPS: OrderStatus[] = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered'];

const STATUS_META: Record<
  OrderStatus,
  { labelBn: string; shortBn: string; labelEn: string; badgeClass: string }
> = {
  Pending: {
    labelBn: 'পেন্ডিং (অপেক্ষমাণ)',
    shortBn: 'পেন্ডিং',
    labelEn: 'Pending Confirmation',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  Confirmed: {
    labelBn: 'অর্ডার নিশ্চিত হয়েছে',
    shortBn: 'নিশ্চিত',
    labelEn: 'Confirmed',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  Processing: {
    labelBn: 'প্যাকেজিং ও প্রস্তুতি চলছে',
    shortBn: 'প্যাকেজিং',
    labelEn: 'Processing',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  Shipped: {
    labelBn: 'কুরিয়ারে / ডেলিভারির পথে',
    shortBn: 'ডেলিভারির পথে',
    labelEn: 'Shipped / In Transit',
    badgeClass: 'bg-[#FDF2F6] text-[#D94F86] border-[#D94F86]/30',
  },
  Delivered: {
    labelBn: 'ডেলিভারি সম্পন্ন হয়েছে',
    shortBn: 'সম্পন্ন',
    labelEn: 'Delivered',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  Cancelled: {
    labelBn: 'অর্ডার বাতিল হয়েছে',
    shortBn: 'বাতিল',
    labelEn: 'Cancelled',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
};

interface AccountModalProps {
  isOpen: boolean;
  lang: Language;
  user: User | null;
  onClose: () => void;
  onAuthChange: (user: User | null) => void;
  onOpenProduct: (p: Product) => void;
  onTrackOrder: (orderId: string) => void;
  onReorderItems?: (items: OrderItem[]) => Promise<void> | void;
  onOrderCancelled?: () => void;
}

export function AccountModal({
  isOpen,
  lang,
  user,
  onClose,
  onAuthChange,
  onOpenProduct,
  onTrackOrder,
  onReorderItems,
  onOrderCancelled,
}: AccountModalProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [accountTab, setAccountTab] = useState<'profile' | 'orders' | 'addresses' | 'wishlist'>('orders');

  // Auth form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Account data
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | OrderStatus>('all');
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [reorderingKey, setReorderingKey] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [wishlist, setWishlist] = useState<Product[]>([]);
  const [orderActionMsg, setOrderActionMsg] = useState('');

  // Profile edit
  const [profName, setProfName] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profMsg, setProfMsg] = useState('');

  // New Address form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDiv, setAddrDiv] = useState('Dhaka');
  const [addrDist, setAddrDist] = useState('Dhaka');
  const [addrUpazila, setAddrUpazila] = useState('Dhanmondi');
  const [addrLine, setAddrLine] = useState('');

  const loadAccountData = () => {
    setOrdersLoading(true);
    setOrdersError('');
    apiFetch<{ orders: Order[] }>('/api/account/orders')
      .then((res) => setOrders(res.orders || []))
      .catch((err: any) => setOrdersError(err.message || 'Unable to load orders.'))
      .finally(() => setOrdersLoading(false));
    apiFetch<{ addresses: SavedAddress[] }>('/api/account/addresses')
      .then((res) => setAddresses(res.addresses || []))
      .catch(() => {});
    apiFetch<{ products: Product[] }>('/api/account/wishlist')
      .then((res) => setWishlist(res.products || []))
      .catch(() => {});
  };

  useEffect(() => {
    if (!isOpen || !user) return;
    setProfName(user.full_name);
    setProfPhone(user.phone || '');
    setOrderActionMsg('');
    setOrderFilter('all');
    loadAccountData();
  }, [isOpen, user]);

  if (!isOpen) return null;

  const divObj = BD_DIVISIONS.find((d) => d.name === addrDiv) || BD_DIVISIONS[0];
  const distObj = divObj.districts.find((d) => d.name === addrDist) || divObj.districts[0];

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      if (authTab === 'login') {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthChange(res.user);
      } else {
        const res = await apiFetch<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ full_name: fullName, email, phone, password }),
        });
        setAuthToken(res.token);
        onAuthChange(res.user);
      }
      setPassword('');
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    onAuthChange(null);
  };

  const handleCancelOrder = async (orderId: string) => {
    setOrderActionMsg('');
    setCancellingOrderId(orderId);
    try {
      await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setOrderActionMsg(
        lang === 'bn'
          ? `অর্ডার ${orderId} বাতিল হয়েছে এবং স্টক পুনরায় যুক্ত হয়েছে।`
          : `Order ${orderId} cancelled and stock restored.`
      );
      loadAccountData();
      onOrderCancelled?.();
    } catch (err: any) {
      setOrderActionMsg(err.message);
    } finally {
      setCancellingOrderId(null);
    }
  };

  const handleReorder = async (key: string, items: OrderItem[]) => {
    if (!onReorderItems || items.length === 0) return;
    setReorderingKey(key);
    try {
      await onReorderItems(items);
    } finally {
      setReorderingKey(null);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfMsg('');
    try {
      const res = await apiFetch<{ user: User }>('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({ full_name: profName, phone: profPhone }),
      });
      onAuthChange(res.user);
      setProfMsg(lang === 'bn' ? 'প্রোফাইল আপডেট হয়েছে।' : 'Profile updated.');
    } catch (err: any) {
      setProfMsg(err.message);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ address: SavedAddress }>('/api/account/addresses', {
        method: 'POST',
        body: JSON.stringify({
          label: addrLabel,
          full_name: addrName || user?.full_name,
          phone: addrPhone || user?.phone,
          division: addrDiv,
          district: addrDist,
          upazila: addrUpazila,
          address_line: addrLine,
          is_default: addresses.length === 0,
        }),
      });
      setAddresses((prev) => [res.address, ...prev]);
      setAddrLine('');
    } catch {
      // ignore
    }
  };

  const handleDeleteAddress = async (id: number) => {
    await apiFetch(`/api/account/addresses/${id}`, { method: 'DELETE' });
    setAddresses((prev) => prev.filter((a) => a.id !== id));
  };

  const handleRemoveWishlist = async (productId: number) => {
    await apiFetch(`/api/account/wishlist/${productId}`, { method: 'DELETE' });
    setWishlist((prev) => prev.filter((p) => p.id !== productId));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B1619]/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Customer Account"
    >
      <div className="bg-white w-full max-w-4xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[100dvh] sm:max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#1B1619]/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserIcon className="w-5 h-5 text-[#D94F86]" />
            <h2 className="text-lg font-bold text-[#1B1619]">
              {user
                ? lang === 'bn'
                  ? `স্বাগতম, ${user.full_name}`
                  : `Welcome, ${user.full_name}`
                : lang === 'bn'
                  ? 'পণ্য মেলা অ্যাকাউন্ট'
                  : 'Ponnomela Customer Account'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={handleLogout}
                className="px-3 py-1.5 rounded-lg border border-[#1B1619]/15 text-xs font-medium hover:border-red-500 hover:text-red-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'লগআউট' : 'Logout'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close account modal"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FAF8F9] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6">
          {!user ? (
            <div className="max-w-md mx-auto space-y-5 py-4">
              <div className="grid grid-cols-2 p-1 bg-[#FAF8F9] rounded-xl border border-[#1B1619]/10">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setAuthError('');
                  }}
                  className={`py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    authTab === 'login' ? 'bg-white text-[#1B1619] shadow-xs' : 'text-[#1B1619]/60'
                  }`}
                >
                  {lang === 'bn' ? 'লগইন' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setAuthError('');
                  }}
                  className={`py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    authTab === 'register' ? 'bg-white text-[#1B1619] shadow-xs' : 'text-[#1B1619]/60'
                  }`}
                >
                  {lang === 'bn' ? 'নতুন অ্যাকাউন্ট' : 'Register'}
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-4">
                {authTab === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                        {lang === 'bn' ? 'পূর্ণ নাম *' : 'Full Name *'}
                      </label>
                      <input
                        required
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                        {lang === 'bn' ? 'মোবাইল নম্বর (বাংলাদেশ)' : 'Mobile Number (Bangladesh)'}
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D94F86]"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                    {lang === 'bn' ? 'ইমেইল *' : 'Email Address *'}
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                    {lang === 'bn' ? 'পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর) *' : 'Password (min 8 chars) *'}
                  </label>
                  <input
                    required
                    minLength={8}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                  />
                </div>

                {authError && (
                  <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] transition-colors cursor-pointer"
                >
                  {authLoading
                    ? '...'
                    : authTab === 'login'
                      ? lang === 'bn'
                        ? 'লগইন করুন'
                        : 'Sign In'
                      : lang === 'bn'
                        ? 'অ্যাকাউন্ট তৈরি করুন'
                        : 'Create Account'}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2 border-b border-[#1B1619]/10 pb-3">
                {[
                  { id: 'orders', labelBn: 'অর্ডার হিস্ট্রি', labelEn: 'Order History', icon: Package },
                  { id: 'addresses', labelBn: 'সংরক্ষিত ঠিকানা', labelEn: 'Saved Addresses', icon: MapPin },
                  { id: 'wishlist', labelBn: 'উইশলিস্ট', labelEn: 'Wishlist', icon: Heart },
                  { id: 'profile', labelBn: 'প্রোফাইল', labelEn: 'Profile', icon: UserIcon },
                ].map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAccountTab(tab.id as any)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        accountTab === tab.id
                          ? 'bg-[#1B1619] text-white'
                          : 'bg-[#FAF8F9] text-[#1B1619]/70 hover:text-[#1B1619]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? tab.labelBn : tab.labelEn}</span>
                    </button>
                  );
                })}
              </div>

              {accountTab === 'orders' && (() => {
                const filteredOrders =
                  orderFilter === 'all' ? orders : orders.filter((o) => o.status === orderFilter);
                const activeCount = orders.filter(
                  (o) => o.status !== 'Delivered' && o.status !== 'Cancelled'
                ).length;
                const deliveredCount = orders.filter((o) => o.status === 'Delivered').length;

                return (
                  <div className="space-y-4">
                    {/* Summary & Refresh Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10">
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <div>
                          <span className="text-[#1B1619]/60">
                            {lang === 'bn' ? 'মোট অর্ডার: ' : 'Total Orders: '}
                          </span>
                          <span className="font-bold text-[#1B1619] tabular-nums">{orders.length}</span>
                        </div>
                        <div>
                          <span className="text-[#1B1619]/60">
                            {lang === 'bn' ? 'চলমান ডেলিভারি: ' : 'In Progress: '}
                          </span>
                          <span className="font-bold text-[#D94F86] tabular-nums">{activeCount}</span>
                        </div>
                        <div>
                          <span className="text-[#1B1619]/60">
                            {lang === 'bn' ? 'ডেলিভারি সম্পন্ন: ' : 'Delivered: '}
                          </span>
                          <span className="font-bold text-emerald-700 tabular-nums">{deliveredCount}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={loadAccountData}
                        disabled={ordersLoading}
                        className="px-3 py-1.5 rounded-lg bg-white border border-[#1B1619]/15 text-xs font-semibold hover:border-[#D94F86] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                        <span>{lang === 'bn' ? 'আপডেট দেখুন' : 'Refresh'}</span>
                      </button>
                    </div>

                    {/* Status Filters */}
                    {orders.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          ['all', 'Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'] as const
                        ).map((st) => {
                          const count =
                            st === 'all' ? orders.length : orders.filter((o) => o.status === st).length;
                          const filterLabel =
                            st === 'all'
                              ? lang === 'bn'
                                ? 'সব'
                                : 'All'
                              : lang === 'bn'
                                ? STATUS_META[st].shortBn
                                : st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setOrderFilter(st)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                orderFilter === st
                                  ? 'bg-[#D94F86] text-white border-[#D94F86]'
                                  : 'bg-white text-[#1B1619]/75 border-[#1B1619]/12 hover:border-[#D94F86]'
                              }`}
                            >
                              {filterLabel} ({count})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {ordersError && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                        {ordersError}
                      </div>
                    )}

                    {orderActionMsg && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium">
                        {orderActionMsg}
                      </div>
                    )}

                    {ordersLoading && orders.length === 0 ? (
                      <div className="p-8 text-center rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 text-sm text-[#1B1619]/65">
                        {lang === 'bn' ? 'অর্ডারের তালিকা লোড হচ্ছে...' : 'Loading your past orders...'}
                      </div>
                    ) : filteredOrders.length === 0 ? (
                      <div className="p-8 text-center rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 text-sm text-[#1B1619]/65">
                        {orders.length === 0
                          ? lang === 'bn'
                            ? 'আপনি এখনো কোনো অর্ডার করেননি।'
                            : 'You have not placed any orders yet.'
                          : lang === 'bn'
                            ? 'এই স্ট্যাটাসে কোনো অর্ডার নেই।'
                            : 'No orders match this status filter.'}
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Columnar Order Summary Table */}
                        <div className="overflow-x-auto rounded-xl border border-[#1B1619]/12 bg-white">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead className="bg-[#FAF8F9] border-b border-[#1B1619]/10 text-[#1B1619]/75">
                              <tr>
                                <th className="py-2.5 px-3.5 font-bold whitespace-nowrap">
                                  {lang === 'bn' ? 'অর্ডার আইডি' : 'Order ID'}
                                </th>
                                <th className="py-2.5 px-3.5 font-bold whitespace-nowrap">
                                  {lang === 'bn' ? 'তারিখ' : 'Date'}
                                </th>
                                <th className="py-2.5 px-3.5 font-bold whitespace-nowrap">
                                  {lang === 'bn' ? 'মোট মূল্য' : 'Total Amount'}
                                </th>
                                <th className="py-2.5 px-3.5 font-bold whitespace-nowrap">
                                  {lang === 'bn' ? 'ডেলিভারি স্ট্যাটাস' : 'Delivery Status'}
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1B1619]/8">
                              {filteredOrders.map((o) => {
                                const meta = STATUS_META[o.status] || STATUS_META.Pending;
                                const shortDate = new Date(
                                  o.created_at.includes('T') ? o.created_at : `${o.created_at.replace(' ', 'T')}Z`
                                ).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                });
                                return (
                                  <tr key={`row-${o.id}`} className="hover:bg-[#FDF2F6]/40 transition-colors">
                                    <td className="py-2.5 px-3.5 font-mono font-bold text-[#D94F86] whitespace-nowrap">
                                      {o.id}
                                    </td>
                                    <td className="py-2.5 px-3.5 text-[#1B1619]/75 whitespace-nowrap">
                                      {shortDate}
                                    </td>
                                    <td className="py-2.5 px-3.5 font-bold text-[#1B1619] tabular-nums whitespace-nowrap">
                                      {formatBDT(o.total_amount)}
                                    </td>
                                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                                      <span
                                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 ${meta.badgeClass}`}
                                      >
                                        {lang === 'bn' ? meta.labelBn : meta.labelEn}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {filteredOrders.map((o) => {
                          const meta = STATUS_META[o.status] || STATUS_META.Pending;
                          const stepIdx = DELIVERY_STEPS.indexOf(o.status);
                          const orderDate = new Date(
                            o.created_at.includes('T') ? o.created_at : `${o.created_at.replace(' ', 'T')}Z`
                          ).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          });

                          return (
                            <div
                              key={o.id}
                              className="rounded-xl border border-[#1B1619]/12 bg-white overflow-hidden"
                            >
                              {/* Order Header */}
                              <div className="p-4 bg-[#FAF8F9] border-b border-[#1B1619]/10 flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-mono font-bold text-[#D94F86]">{o.id}</span>
                                    <span
                                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 ${meta.badgeClass}`}
                                    >
                                      {o.status === 'Delivered' ? (
                                        <CheckCircle2 className="w-3 h-3" />
                                      ) : o.status === 'Cancelled' ? (
                                        <XCircle className="w-3 h-3" />
                                      ) : o.status === 'Shipped' ? (
                                        <Truck className="w-3 h-3" />
                                      ) : (
                                        <Clock className="w-3 h-3" />
                                      )}
                                      <span>{lang === 'bn' ? meta.labelBn : meta.labelEn}</span>
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#1B1619]/60">{orderDate}</p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-base font-bold text-[#1B1619] tabular-nums mr-1">
                                    {formatBDT(o.total_amount)}
                                  </span>
                                  {o.status === 'Pending' && (
                                    <button
                                      type="button"
                                      disabled={cancellingOrderId === o.id}
                                      onClick={() => handleCancelOrder(o.id)}
                                      className="px-3 py-1.5 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                                    >
                                      {cancellingOrderId === o.id
                                        ? '...'
                                        : lang === 'bn'
                                          ? 'বাতিল করুন'
                                          : 'Cancel'}
                                    </button>
                                  )}
                                  {onReorderItems && o.items && o.items.length > 0 && (
                                    <button
                                      type="button"
                                      disabled={reorderingKey === `order-${o.id}`}
                                      onClick={() => handleReorder(`order-${o.id}`, o.items || [])}
                                      className="px-3 py-1.5 rounded-lg border border-[#D94F86]/35 bg-white text-[#D94F86] text-xs font-semibold hover:bg-[#FDF2F6] disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                      <RotateCcw className={`w-3.5 h-3.5 ${reorderingKey === `order-${o.id}` ? 'animate-spin' : ''}`} />
                                      <span>
                                        {reorderingKey === `order-${o.id}`
                                          ? '...'
                                          : lang === 'bn'
                                            ? 'পুনরায় অর্ডার'
                                            : 'Re-order'}
                                      </span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onTrackOrder(o.id);
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] transition-colors cursor-pointer"
                                  >
                                    {lang === 'bn' ? 'ট্র্যাক করুন' : 'Track Order'}
                                  </button>
                                </div>
                              </div>

                              <div className="p-4 space-y-4">
                                {/* Delivery Status Progress */}
                                {o.status === 'Cancelled' ? (
                                  <div className="p-2.5 rounded-lg bg-red-50/70 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                                    <XCircle className="w-4 h-4 shrink-0" />
                                    <span>
                                      {lang === 'bn'
                                        ? 'অর্ডারটি বাতিল করা হয়েছে।'
                                        : 'This order was cancelled and inventory has been restored.'}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-5 gap-1.5">
                                    {DELIVERY_STEPS.map((step, idx) => {
                                      const reached = idx <= stepIdx;
                                      const stepLabel = lang === 'bn' ? STATUS_META[step].shortBn : step;
                                      return (
                                        <div key={step} className="space-y-1 text-center min-w-0">
                                          <div
                                            className={`h-1.5 rounded-sm ${
                                              reached ? 'bg-[#D94F86]' : 'bg-[#1B1619]/10'
                                            }`}
                                          />
                                          <p
                                            className={`text-[10px] font-medium truncate ${
                                              reached ? 'text-[#1B1619]' : 'text-[#1B1619]/45'
                                            }`}
                                          >
                                            {stepLabel}
                                          </p>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Ordered Items */}
                                {o.items && o.items.length > 0 && (
                                  <div className="space-y-2">
                                    {o.items.map((item) => (
                                      <div
                                        key={item.id}
                                        className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-[#1B1619]/6 last:border-b-0"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#FAF8F9] border border-[#1B1619]/10 shrink-0">
                                            <SafeImage
                                              src={item.product_image}
                                              alt={item.product_title}
                                              className="w-full h-full object-cover"
                                            />
                                          </div>
                                          <div className="min-w-0">
                                            <p className="font-semibold text-[#1B1619] truncate">
                                              {item.product_title}
                                            </p>
                                            <p className="text-[#1B1619]/55">
                                              {item.quantity} × {formatBDT(item.unit_price)}
                                              {[item.selected_size, item.selected_color].filter(Boolean).length >
                                                0 &&
                                                ` · ${[item.selected_size, item.selected_color]
                                                  .filter(Boolean)
                                                  .join(' / ')}`}
                                            </p>
                                          </div>
                                        </div>
                                          <div className="flex items-center gap-3 shrink-0">
                                            <span className="font-semibold text-[#1B1619] tabular-nums">
                                              {formatBDT(item.unit_price * item.quantity)}
                                            </span>
                                            {onReorderItems && (
                                              <button
                                                type="button"
                                                disabled={reorderingKey === `item-${item.id}`}
                                                onClick={() => handleReorder(`item-${item.id}`, [item])}
                                                className="px-2.5 py-1 rounded-md border border-[#1B1619]/15 bg-[#FAF8F9] text-[#1B1619] text-[11px] font-semibold hover:border-[#D94F86] hover:text-[#D94F86] disabled:opacity-50 inline-flex items-center gap-1 transition-colors cursor-pointer"
                                              >
                                                <ShoppingBag className="w-3 h-3" />
                                                <span>
                                                  {reorderingKey === `item-${item.id}`
                                                    ? '...'
                                                    : lang === 'bn'
                                                      ? 'আবার কিনুন'
                                                      : 'Re-order'}
                                                </span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                {/* Delivery Address & Price Breakdown */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#1B1619]/8 text-xs">
                                  <div className="space-y-0.5 text-[#1B1619]/75">
                                    <p className="font-semibold text-[#1B1619]">
                                      {lang === 'bn' ? 'ডেলিভারি ঠিকানা' : 'Delivery Destination'}
                                    </p>
                                    <p>
                                      {o.customer_name} · <span className="font-mono">{o.mobile}</span>
                                    </p>
                                    <p className="text-[#1B1619]/65">
                                      {o.address_line}, {o.upazila}, {o.district}, {o.division}
                                    </p>
                                    {o.instructions && (
                                      <p className="text-[#1B1619]/55 italic">{o.instructions}</p>
                                    )}
                                    {o.coupon_code && (
                                      <p className="text-[11px] text-emerald-700 font-medium">
                                        {lang === 'bn'
                                          ? `কুপন কোড: ${o.coupon_code}`
                                          : `Coupon: ${o.coupon_code}`}
                                      </p>
                                    )}
                                    <p className="text-[11px] text-[#1B1619]/55">
                                      {lang === 'bn'
                                        ? 'পেমেন্ট: ক্যাশ অন ডেলিভারি (COD)'
                                        : 'Payment: Cash on Delivery (COD)'}
                                    </p>
                                  </div>

                                  <div className="space-y-1 sm:text-right text-[#1B1619]/75 tabular-nums">
                                    <p>
                                      {lang === 'bn' ? 'সাবটোটাল: ' : 'Subtotal: '}
                                      <span className="font-medium text-[#1B1619]">
                                        {formatBDT(o.subtotal)}
                                      </span>
                                    </p>
                                    {o.discount_amount > 0 && (
                                      <p className="text-emerald-700">
                                        {lang === 'bn' ? 'ছাড়: ' : 'Discount: '}-{formatBDT(o.discount_amount)}
                                      </p>
                                    )}
                                    <p>
                                      {lang === 'bn' ? 'ডেলিভারি চার্জ: ' : 'Delivery: '}
                                      <span className="font-medium text-[#1B1619]">
                                        {o.delivery_charge === 0
                                          ? lang === 'bn'
                                            ? 'ফ্রি'
                                            : 'Free'
                                          : formatBDT(o.delivery_charge)}
                                      </span>
                                    </p>
                                    <p className="font-bold text-[#1B1619]">
                                      {lang === 'bn' ? 'সর্বমোট (COD): ' : 'Total (COD): '}
                                      <span className="text-[#D94F86]">{formatBDT(o.total_amount)}</span>
                                    </p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {accountTab === 'addresses' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-6 space-y-3">
                    {addresses.length === 0 ? (
                      <p className="text-sm text-[#1B1619]/60">
                        {lang === 'bn' ? 'কোনো ঠিকানা সংরক্ষিত নেই।' : 'No saved addresses yet.'}
                      </p>
                    ) : (
                      addresses.map((a) => (
                        <div key={a.id} className="p-4 rounded-xl border border-[#1B1619]/10 flex justify-between gap-3">
                          <div className="text-sm">
                            <p className="font-bold text-[#1B1619]">{a.label} · {a.full_name}</p>
                            <p className="text-xs font-mono text-[#1B1619]/65">{a.phone}</p>
                            <p className="text-xs text-[#1B1619]/75 mt-1">
                              {a.address_line}, {a.upazila}, {a.district}, {a.division}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteAddress(a.id)}
                            aria-label="Delete address"
                            className="text-[#1B1619]/45 hover:text-red-600 cursor-pointer self-start"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleAddAddress} className="lg:col-span-6 p-4 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 space-y-3">
                    <h4 className="text-sm font-bold text-[#1B1619]">
                      {lang === 'bn' ? 'নতুন ঠিকানা যোগ করুন' : 'Add Delivery Address'}
                    </h4>
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        placeholder="Label (Home/Office)"
                        value={addrLabel}
                        onChange={(e) => setAddrLabel(e.target.value)}
                        className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        placeholder={lang === 'bn' ? 'প্রাপকের নাম' : 'Recipient Name'}
                        value={addrName}
                        onChange={(e) => setAddrName(e.target.value)}
                        className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        required
                        placeholder="017XXXXXXXX"
                        value={addrPhone}
                        onChange={(e) => setAddrPhone(e.target.value)}
                        className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs font-mono"
                      />
                      <select
                        value={addrDiv}
                        onChange={(e) => {
                          const nv = e.target.value;
                          setAddrDiv(nv);
                          const d = BD_DIVISIONS.find((x) => x.name === nv) || BD_DIVISIONS[0];
                          setAddrDist(d.districts[0].name);
                          setAddrUpazila(d.districts[0].upazilas[0]);
                        }}
                        className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                      >
                        {BD_DIVISIONS.map((d) => (
                          <option key={d.name} value={d.name}>{d.name}</option>
                        ))}
                      </select>
                      <select
                        value={addrDist}
                        onChange={(e) => {
                          const nd = e.target.value;
                          setAddrDist(nd);
                          const dist = divObj.districts.find((x) => x.name === nd) || divObj.districts[0];
                          setAddrUpazila(dist.upazilas[0]);
                        }}
                        className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                      >
                        {divObj.districts.map((d) => (
                          <option key={d.name} value={d.name}>{d.name}</option>
                        ))}
                      </select>
                      <select
                        value={addrUpazila}
                        onChange={(e) => setAddrUpazila(e.target.value)}
                        className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                      >
                        {distObj.upazilas.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </select>
                    </div>
                    <input
                      required
                      placeholder={lang === 'bn' ? 'বাড়ি, রোড ও এলাকা...' : 'House, Road & Area...'}
                      value={addrLine}
                      onChange={(e) => setAddrLine(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'ঠিকানা সংরক্ষণ করুন' : 'Save Address'}</span>
                    </button>
                  </form>
                </div>
              )}

              {accountTab === 'wishlist' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {wishlist.length === 0 ? (
                    <p className="text-sm text-[#1B1619]/60 col-span-2">
                      {lang === 'bn' ? 'আপনার উইশলিস্ট খালি।' : 'Your wishlist is empty.'}
                    </p>
                  ) : (
                    wishlist.map((item) => (
                      <div key={item.id} className="p-3 rounded-xl border border-[#1B1619]/10 flex gap-3 items-center">
                        <div className="w-16 h-16 rounded-lg overflow-hidden bg-[#FAF8F9] shrink-0">
                          <SafeImage src={item.images[0]} alt={item.title_en} className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProduct(item);
                            }}
                            className="text-sm font-semibold text-[#1B1619] hover:text-[#D94F86] truncate block w-full text-left cursor-pointer"
                          >
                            {lang === 'bn' ? item.title_bn : item.title_en}
                          </button>
                          <p className="text-xs font-semibold text-[#D94F86] tabular-nums">
                            {formatBDT(item.discount_price ?? item.regular_price)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveWishlist(item.id)}
                          aria-label="Remove from wishlist"
                          className="text-[#1B1619]/45 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {accountTab === 'profile' && (
                <form onSubmit={handleUpdateProfile} className="max-w-md space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'পূর্ণ নাম' : 'Full Name'}
                    </label>
                    <input
                      required
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile Number'}
                    </label>
                    <input
                      value={profPhone}
                      onChange={(e) => setProfPhone(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">Email</label>
                    <input
                      disabled
                      value={user.email}
                      className="w-full rounded-lg border border-[#1B1619]/10 bg-[#FAF8F9] px-3.5 py-2.5 text-sm text-[#1B1619]/60"
                    />
                  </div>
                  {profMsg && <p className="text-xs text-emerald-700 font-medium">{profMsg}</p>}
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] cursor-pointer"
                  >
                    {lang === 'bn' ? 'তথ্য সংরক্ষণ করুন' : 'Save Profile'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
