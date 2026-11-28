import { CheckCircle2, PackageCheck, Search, Truck, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { Language, Order, OrderStatus } from '../types';
import { apiFetch, formatBDT } from '../utils/api';

interface TrackOrderModalProps {
  isOpen: boolean;
  lang: Language;
  initialOrderId?: string;
  onClose: () => void;
  onOrderCancelled?: () => void;
}

const STEPS: OrderStatus[] = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered'];

export function TrackOrderModal({
  isOpen,
  lang,
  initialOrderId = '',
  onClose,
  onOrderCancelled,
}: TrackOrderModalProps) {
  const [orderId, setOrderId] = useState(initialOrderId);
  const [mobile, setMobile] = useState('');
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  if (!isOpen) return null;

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId.trim()) return;
    setLoading(true);
    setError('');
    setStatusNotice('');
    try {
      const qs = mobile.trim() ? `?mobile=${encodeURIComponent(mobile.trim())}` : '';
      const res = await apiFetch<{ order: Order }>(
        `/api/orders/track/${encodeURIComponent(orderId.trim().toUpperCase())}${qs}`
      );
      setOrder(res.order);
    } catch (err: any) {
      setOrder(null);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelPending = async () => {
    if (!order || order.status !== 'Pending') return;
    setCancelling(true);
    setError('');
    setStatusNotice('');
    try {
      const res = await apiFetch<{ order: Order; stockAdjusted: number }>(
        `/api/orders/${encodeURIComponent(order.id)}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({ mobile: mobile.trim() || order.mobile }),
        }
      );
      setOrder(res.order);
      setStatusNotice(
        lang === 'bn'
          ? 'অর্ডারটি বাতিল হয়েছে এবং পণ্যের স্টক পুনরায় যুক্ত হয়েছে।'
          : 'Order cancelled and item stock has been restored.'
      );
      onOrderCancelled?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCancelling(false);
    }
  };

  const activeIdx = order ? STEPS.indexOf(order.status) : -1;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B1619]/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Track Order"
    >
      <div className="bg-white w-full max-w-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[100dvh] sm:max-h-[92vh] flex flex-col">
        <div className="px-4 sm:px-6 py-4 border-b border-[#1B1619]/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Truck className="w-5 h-5 text-[#D94F86] shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-[#1B1619] truncate">
              {lang === 'bn' ? 'অর্ডার ট্র্যাক করুন' : 'Track Your Ponnomela Order'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order tracker"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FAF8F9] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-6 overflow-y-auto">
          <form onSubmit={handleTrack} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              required
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="PM-2026-12345"
              className="sm:col-span-5 rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D94F86]"
            />
            <input
              type="tel"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder={lang === 'bn' ? 'মোবাইল নম্বর (017...)' : 'Checkout Mobile (017...)'}
              className="sm:col-span-4 rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D94F86]"
            />
            <button
              type="submit"
              disabled={loading}
              className="sm:col-span-3 py-2.5 px-4 rounded-lg bg-[#1B1619] text-white text-sm font-semibold hover:bg-[#D94F86] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>{loading ? '...' : lang === 'bn' ? 'খুঁজুন' : 'Track'}</span>
            </button>
          </form>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {statusNotice && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
              {statusNotice}
            </div>
          )}

          {order && (
            <div className="space-y-5 border-t border-[#1B1619]/10 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-[#D94F86] font-semibold">{order.id}</p>
                  <h3 className="text-base font-bold text-[#1B1619] break-words">
                    {order.customer_name} · {order.district}, {order.division}
                  </h3>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold tabular-nums text-[#1B1619]">
                    {formatBDT(order.total_amount)} (COD)
                  </span>
                  {order.status === 'Pending' && (
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={handleCancelPending}
                      className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                    >
                      {cancelling
                        ? '...'
                        : lang === 'bn'
                          ? 'অর্ডার বাতিল করুন'
                          : 'Cancel Order'}
                    </button>
                  )}
                </div>
              </div>

              {order.status === 'Cancelled' ? (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center gap-3 text-red-700 text-sm">
                  <XCircle className="w-5 h-5 shrink-0" />
                  <span>
                    {lang === 'bn' ? 'এই অর্ডারটি বাতিল করা হয়েছে।' : 'This order has been Cancelled.'}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-5 gap-1 sm:gap-2">
                  {STEPS.map((step, idx) => {
                    const done = idx <= activeIdx;
                    return (
                      <div key={step} className="text-center space-y-1.5 min-w-0">
                        <div
                          className={`h-2 rounded-full ${
                            done ? 'bg-[#D94F86]' : 'bg-[#1B1619]/10'
                          }`}
                        />
                        <div className="flex items-center justify-center gap-0.5 text-[10px] sm:text-[11px] font-medium text-[#1B1619]">
                          {done && <CheckCircle2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-[#D94F86] shrink-0" />}
                          <span className="truncate">{step}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {order.items && order.items.length > 0 && (
                <div className="bg-[#FAF8F9] rounded-xl p-4 space-y-2 text-sm">
                  <p className="text-xs font-semibold text-[#1B1619]/65 flex items-center gap-1.5">
                    <PackageCheck className="w-4 h-4 text-[#D4AF37]" />
                    <span>{lang === 'bn' ? 'অর্ডারকৃত পণ্যসমূহ' : 'Order Items'}</span>
                  </p>
                  {order.items.map((item) => (
                    <div key={item.id} className="flex justify-between gap-2 text-xs">
                      <span className="min-w-0 break-words">
                        {item.product_title} × {item.quantity}
                      </span>
                      <span className="font-semibold tabular-nums shrink-0">
                        {formatBDT(item.unit_price * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
