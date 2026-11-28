import { MessageCircle, Minus, Plus, ShoppingBag, Tag, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { CartItem, Language, StoreSettings } from '../types';
import { apiFetch, buildWhatsAppUrl, formatBDT, getWhatsAppOptions } from '../utils/api';
import { SafeImage } from './SafeImage';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  lang: Language;
  settings: StoreSettings;
  appliedCoupon: { code: string; discount: number } | null;
  onApplyCoupon: (coupon: { code: string; discount: number } | null) => void;
  onClose: () => void;
  onUpdateQty: (index: number, delta: number) => void;
  onRemoveItem: (index: number) => void;
  onCheckout: () => void;
}

export function CartDrawer({
  isOpen,
  items,
  lang,
  settings,
  appliedCoupon,
  onApplyCoupon,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onCheckout,
}: CartDrawerProps) {
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  if (!isOpen) return null;

  const subtotal = items.reduce(
    (sum, item) => sum + (item.product.discount_price ?? item.product.regular_price) * item.quantity,
    0
  );

  const discount = appliedCoupon ? Math.min(appliedCoupon.discount, subtotal) : 0;
  const estimatedTotal = Math.max(0, subtotal - discount);
  const waOptions = getWhatsAppOptions(settings);
  const cartWaMessage = [
    'আসসালামু আলাইকুম পণ্য মেলা (Ponnomela)!',
    'আমি আমার শপিং ব্যাগের পণ্যগুলো WhatsApp-এ অর্ডার করতে চাই:',
    ...items.map((item) => {
      const unitPrice = item.product.discount_price ?? item.product.regular_price;
      const variant = [item.selectedSize, item.selectedColor].filter(Boolean).join(', ');
      return `• ${item.product.title_bn} (${item.product.title_en})${variant ? ` [${variant}]` : ''} × ${item.quantity} = ${formatBDT(unitPrice * item.quantity)}`;
    }),
    '',
    `মোট (ডেলিভারি ছাড়া): ${formatBDT(estimatedTotal)}`,
  ].join('\n');

  const handleValidateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    setCheckingCoupon(true);
    setCouponError('');
    try {
      const res = await apiFetch<{ valid: boolean; code: string; discount: number }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code: couponInput.trim(), subtotal }),
        }
      );
      onApplyCoupon({ code: res.code, discount: res.discount });
      setCouponInput('');
    } catch (err: any) {
      setCouponError(err.message);
      onApplyCoupon(null);
    } finally {
      setCheckingCoupon(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1B1619]/50 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Shopping Cart">
      <div className="w-full max-w-md bg-white h-full flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-[#1B1619]/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#D94F86]" />
            <h2 className="text-base font-bold text-[#1B1619]">
              {lang === 'bn' ? 'শপিং ব্যাগ' : 'Shopping Bag'} ({items.reduce((s, i) => s + i.quantity, 0)})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FAF8F9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#FDF2F6] flex items-center justify-center text-[#D94F86]">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="text-base font-semibold text-[#1B1619]">
                {lang === 'bn' ? 'আপনার শপিং ব্যাগ খালি' : 'Your shopping bag is empty'}
              </p>
              <p className="text-sm text-[#1B1619]/60 max-w-[28ch]">
                {lang === 'bn'
                  ? 'পছন্দের পণ্য যোগ করে সহজেই ক্যাশ অন ডেলিভারিতে অর্ডার করুন।'
                  : 'Add curated items from Ponnomela and enjoy nationwide Cash on Delivery.'}
              </p>
            </div>
          ) : (
            items.map((item, idx) => {
              const unitPrice = item.product.discount_price ?? item.product.regular_price;
              const title = lang === 'bn' ? item.product.title_bn : item.product.title_en;
              return (
                <div
                  key={`${item.product.id}-${item.selectedSize}-${item.selectedColor}`}
                  className="flex gap-3.5 pb-4 border-b border-[#1B1619]/10"
                >
                  <div className="w-20 h-20 rounded-lg overflow-hidden bg-[#FAF8F9] border border-[#1B1619]/10 shrink-0">
                    <SafeImage src={item.product.images[0]} alt={title} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold text-[#1B1619] line-clamp-1">{title}</h3>
                    <p className="text-xs text-[#1B1619]/55 mt-0.5">
                      {[item.selectedSize, item.selectedColor].filter(Boolean).join(' · ') || item.product.brand}
                    </p>
                    <p className="text-sm font-semibold text-[#D94F86] mt-1 tabular-nums">
                      {formatBDT(unitPrice)}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <div className="inline-flex items-center border border-[#1B1619]/15 rounded-md">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(idx, -1)}
                          aria-label="Decrease quantity"
                          className="p-1.5 hover:text-[#D94F86] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2.5 text-xs font-semibold tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(idx, 1)}
                          aria-label="Increase quantity"
                          className="p-1.5 hover:text-[#D94F86] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(idx)}
                        aria-label="Remove item"
                        className="text-xs text-[#1B1619]/50 hover:text-red-600 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'সরান' : 'Remove'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="p-6 border-t border-[#1B1619]/10 bg-[#FAF8F9] space-y-4">
            <form onSubmit={handleValidateCoupon} className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-4 h-4 text-[#1B1619]/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder={lang === 'bn' ? 'কুপন কোড (যেমন PONNO10)' : 'Coupon code (e.g. PONNO10)'}
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#1B1619]/15 bg-white focus:outline-none focus:border-[#D94F86]"
                />
              </div>
              <button
                type="submit"
                disabled={checkingCoupon}
                className="px-3.5 py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] transition-colors cursor-pointer whitespace-nowrap"
              >
                {lang === 'bn' ? 'প্রয়োগ' : 'Apply'}
              </button>
            </form>
            {couponError && <p className="text-xs text-red-600">{couponError}</p>}
            {appliedCoupon && (
              <div className="flex items-center justify-between text-xs text-emerald-700 font-medium">
                <span>
                  {lang === 'bn' ? `কুপন (${appliedCoupon.code}) প্রযোজ্য` : `Coupon ${appliedCoupon.code} applied`}
                </span>
                <button
                  type="button"
                  onClick={() => onApplyCoupon(null)}
                  className="underline cursor-pointer"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Remove'}
                </button>
              </div>
            )}

            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#1B1619]/70">
                <span>{lang === 'bn' ? 'সাবটোটাল' : 'Subtotal'}</span>
                <span className="tabular-nums font-medium">{formatBDT(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>{lang === 'bn' ? 'ডিসকাউন্ট' : 'Discount'}</span>
                  <span className="tabular-nums font-medium">-{formatBDT(discount)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-[#1B1619] pt-2 border-t border-[#1B1619]/10">
                <span>{lang === 'bn' ? 'সর্বমোট (ডেলিভারি ছাড়া)' : 'Total (excl. delivery)'}</span>
                <span className="tabular-nums text-[#D94F86]">{formatBDT(estimatedTotal)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={onCheckout}
              className="w-full py-3 px-4 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] transition-colors cursor-pointer"
            >
              {lang === 'bn' ? 'চেকআউটে যান' : 'Proceed to Bangladesh Checkout'}
            </button>

            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-semibold text-[#1B1619]/75">
                {lang === 'bn' ? 'WhatsApp-এ অর্ডার করুন:' : 'Order via WhatsApp:'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {waOptions.map((opt) => (
                  <a
                    key={opt.id}
                    href={buildWhatsAppUrl(opt.digits, cartWaMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-2 rounded-lg bg-white border border-emerald-600/30 hover:border-emerald-700 hover:bg-emerald-50 text-[11px] font-semibold text-emerald-800 flex items-center justify-between gap-1.5 transition-colors"
                  >
                    <span className="inline-flex items-center gap-1 truncate">
                      <MessageCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span>{lang === 'bn' ? `নং ${opt.id}` : `#${opt.id}`}</span>
                    </span>
                    <span className="font-mono text-[#1B1619]">{opt.display}</span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
