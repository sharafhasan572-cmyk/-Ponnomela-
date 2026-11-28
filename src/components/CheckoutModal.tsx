import { CheckCircle2, Lock, MessageCircle, ShieldCheck, Truck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BD_DIVISIONS } from '../data/bdLocations';
import type { CartItem, Language, Order, SavedAddress, StoreSettings, User } from '../types';
import { apiFetch, buildWhatsAppUrl, formatBDT, getWhatsAppOptions } from '../utils/api';

interface CheckoutModalProps {
  isOpen: boolean;
  items: CartItem[];
  lang: Language;
  user: User | null;
  settings: StoreSettings;
  appliedCoupon: { code: string; discount: number } | null;
  onClose: () => void;
  onOrderSuccess: (order: Order) => void;
}

export function CheckoutModal({
  isOpen,
  items,
  lang,
  user,
  settings,
  appliedCoupon,
  onClose,
  onOrderSuccess,
}: CheckoutModalProps) {
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [division, setDivision] = useState('Dhaka');
  const [district, setDistrict] = useState('Dhaka');
  const [upazila, setUpazila] = useState('Dhanmondi');
  const [addressLine, setAddressLine] = useState('');
  const [instructions, setInstructions] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (user) {
      setFullName((prev) => prev || user.full_name);
      setMobile((prev) => prev || user.phone || '');
      apiFetch<{ addresses: SavedAddress[] }>('/api/account/addresses')
        .then((res) => {
          setSavedAddresses(res.addresses || []);
          const def = res.addresses?.[0];
          if (def) {
            setFullName(def.full_name);
            setMobile(def.phone);
            setAltPhone(def.alt_phone || '');
            setDivision(def.division);
            setDistrict(def.district);
            setUpazila(def.upazila);
            setAddressLine(def.address_line);
          }
        })
        .catch(() => {});
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const activeDivisionObj = BD_DIVISIONS.find((d) => d.name === division) || BD_DIVISIONS[0];
  const activeDistrictObj =
    activeDivisionObj.districts.find((d) => d.name === district) || activeDivisionObj.districts[0];

  const handleDivisionChange = (newDiv: string) => {
    setDivision(newDiv);
    const divObj = BD_DIVISIONS.find((d) => d.name === newDiv) || BD_DIVISIONS[0];
    const firstDist = divObj.districts[0];
    setDistrict(firstDist.name);
    setUpazila(firstDist.upazilas[0]);
  };

  const handleDistrictChange = (newDist: string) => {
    setDistrict(newDist);
    const distObj = activeDivisionObj.districts.find((d) => d.name === newDist) || activeDivisionObj.districts[0];
    setUpazila(distObj.upazilas[0]);
  };

  const subtotal = items.reduce(
    (s, i) => s + (i.product.discount_price ?? i.product.regular_price) * i.quantity,
    0
  );
  const discount = appliedCoupon ? Math.min(appliedCoupon.discount, subtotal) : 0;
  const isFreeDelivery =
    settings.free_delivery_threshold > 0 && subtotal >= settings.free_delivery_threshold;
  const deliveryCharge = isFreeDelivery
    ? 0
    : division === 'Dhaka'
      ? settings.delivery_dhaka
      : settings.delivery_outside_dhaka;
  const grandTotal = Math.max(0, subtotal - discount + deliveryCharge);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const payload = {
        items: items.map((i) => ({
          productId: i.product.id,
          quantity: i.quantity,
          selectedSize: i.selectedSize,
          selectedColor: i.selectedColor,
        })),
        customer_name: fullName,
        mobile,
        alt_phone: altPhone,
        division,
        district,
        upazila,
        address_line: addressLine,
        instructions,
        payment_method: 'cod',
        coupon_code: appliedCoupon?.code || '',
      };

      const res = await apiFetch<{ order: Order }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setConfirmedOrder(res.order);
      onOrderSuccess(res.order);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const waOptions = getWhatsAppOptions(settings);

  const preOrderLines = items
    .map((i) => {
      const unitPrice = i.product.discount_price ?? i.product.regular_price;
      const variant = [i.selectedSize, i.selectedColor].filter(Boolean).join(', ');
      return `• ${i.product.title_bn} (${i.product.title_en})${variant ? ` [${variant}]` : ''} × ${i.quantity} = ${formatBDT(unitPrice * i.quantity)}`;
    })
    .join('\n');

  const preOrderWaMessage = [
    'আসসালামু আলাইকুম পণ্য মেলা (Ponnomela)!',
    'আমি নিচের পণ্যগুলো WhatsApp-এ অর্ডার করতে চাই:',
    preOrderLines,
    '',
    `সাবটোটাল: ${formatBDT(subtotal)}`,
    discount > 0 ? `কুপন ছাড় (${appliedCoupon?.code}): -${formatBDT(discount)}` : '',
    `ডেলিভারি চার্জ (${division}): ${deliveryCharge === 0 ? 'ফ্রি' : formatBDT(deliveryCharge)}`,
    `সর্বমোট (COD): ${formatBDT(grandTotal)}`,
    fullName.trim() ? `নাম: ${fullName.trim()}` : '',
    mobile.trim() ? `মোবাইল: ${mobile.trim()}` : '',
    addressLine.trim()
      ? `ঠিকানা: ${addressLine.trim()}, ${upazila}, ${district}, ${division}`
      : `এলাকা: ${upazila}, ${district}, ${division}`,
  ]
    .filter(Boolean)
    .join('\n');

  const confirmedWaMessage = confirmedOrder
    ? [
        'আসসালামু আলাইকুম পণ্য মেলা (Ponnomela)!',
        'আমার অর্ডার নিশ্চিত করতে চাই:',
        `অর্ডার আইডি: ${confirmedOrder.id}`,
        `নাম: ${confirmedOrder.customer_name}`,
        `মোবাইল: ${confirmedOrder.mobile}`,
        `ঠিকানা: ${confirmedOrder.address_line}, ${confirmedOrder.upazila}, ${confirmedOrder.district}, ${confirmedOrder.division}`,
        '',
        'পণ্য:',
        ...(confirmedOrder.items || []).map(
          (i) => `• ${i.product_title} × ${i.quantity} (${formatBDT(i.unit_price * i.quantity)})`
        ),
        '',
        `সর্বমোট (COD): ${formatBDT(confirmedOrder.total_amount)}`,
      ].join('\n')
    : '';

  const handleCloseModal = () => {
    setConfirmedOrder(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B1619]/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Bangladesh Checkout"
    >
      <div className="bg-white w-full max-w-4xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[100dvh] sm:max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#1B1619]/10 flex items-center justify-between sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#D94F86]" />
            <h2 className="text-lg font-bold text-[#1B1619]">
              {confirmedOrder
                ? lang === 'bn'
                  ? 'অর্ডার সফলভাবে গৃহীত হয়েছে'
                  : 'Order Confirmed'
                : lang === 'bn'
                  ? 'বাংলাদেশ চেকআউট — ক্যাশ অন ডেলিভারি'
                  : 'Bangladesh Checkout — Cash on Delivery'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close checkout"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FAF8F9] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {confirmedOrder ? (
            <div className="max-w-xl mx-auto py-4 space-y-6 text-center">
              <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div>
                <p className="text-xs font-mono text-[#D94F86] font-semibold">
                  ORDER ID: {confirmedOrder.id}
                </p>
                <h3 className="text-2xl font-bold text-[#1B1619] mt-1">
                  {lang === 'bn'
                    ? `ধন্যবাদ, ${confirmedOrder.customer_name}!`
                    : `Thank you, ${confirmedOrder.customer_name}!`}
                </h3>
                <p className="text-sm text-[#1B1619]/65 mt-1">
                  {lang === 'bn'
                    ? 'আপনার অর্ডারটি পেন্ডিং অবস্থায় রয়েছে। আমাদের টিম শীঘ্রই কল করে নিশ্চিত করবে।'
                    : 'Your order is now Pending confirmation. Save your Order ID to track delivery anytime.'}
                </p>
              </div>

              <div className="text-left bg-[#FAF8F9] border border-[#1B1619]/10 rounded-xl p-5 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#1B1619]/60">{lang === 'bn' ? 'মোবাইল' : 'Mobile'}</span>
                  <span className="font-mono font-medium">{confirmedOrder.mobile}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#1B1619]/60 shrink-0">{lang === 'bn' ? 'ডেলিভারি ঠিকানা' : 'Delivery Address'}</span>
                  <span className="text-right font-medium">
                    {confirmedOrder.address_line}, {confirmedOrder.upazila}, {confirmedOrder.district},{' '}
                    {confirmedOrder.division}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#1B1619]/10 font-bold text-base">
                  <span>{lang === 'bn' ? 'মোট প্রদেয় (ক্যাশ অন ডেলিভারি)' : 'Total Payable (COD)'}</span>
                  <span className="text-[#D94F86] tabular-nums">{formatBDT(confirmedOrder.total_amount)}</span>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-bold text-[#1B1619]">
                  {lang === 'bn'
                    ? 'WhatsApp-এ অর্ডার কনফার্মেশন পাঠান (যেকোনো নম্বর বেছে নিন):'
                    : 'Send Order Confirmation via WhatsApp (choose either number):'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                  {waOptions.map((opt) => (
                    <a
                      key={opt.id}
                      href={buildWhatsAppUrl(opt.digits, confirmedWaMessage)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>{lang === 'bn' ? opt.labelBn : opt.labelEn}</span>
                      </span>
                      <span className="font-mono">{opt.display}</span>
                    </a>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="w-full sm:w-auto px-6 py-3 rounded-lg bg-[#1B1619] text-white text-sm font-semibold hover:bg-[#D94F86] transition-colors cursor-pointer"
                >
                  {lang === 'bn' ? 'শপিং চালিয়ে যান' : 'Continue Shopping'}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 space-y-4">
                {savedAddresses.length > 0 && (
                  <div className="p-3 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10">
                    <p className="text-xs font-semibold text-[#1B1619]/70 mb-2">
                      {lang === 'bn' ? 'সংরক্ষিত ঠিকানা ব্যবহার করুন' : 'Use Saved Address'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {savedAddresses.map((addr) => (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => {
                            setFullName(addr.full_name);
                            setMobile(addr.phone);
                            setAltPhone(addr.alt_phone || '');
                            setDivision(addr.division);
                            setDistrict(addr.district);
                            setUpazila(addr.upazila);
                            setAddressLine(addr.address_line);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#1B1619]/15 text-xs font-medium hover:border-[#D94F86] cursor-pointer"
                        >
                          {addr.label} · {addr.upazila}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'গ্রাহকের পূর্ণ নাম *' : 'Customer Full Name *'}
                    </label>
                    <input
                      required
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={lang === 'bn' ? 'যেমন: রাফিউল ইসলাম' : 'e.g. Rafiul Islam'}
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'মোবাইল নম্বর (বাংলাদেশ) *' : 'Mobile Number (BD) *'}
                    </label>
                    <input
                      required
                      type="tel"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D94F86]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'বিকল্প ফোন নম্বর (ঐচ্ছিক)' : 'Alternative Phone (Optional)'}
                    </label>
                    <input
                      type="tel"
                      value={altPhone}
                      onChange={(e) => setAltPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D94F86]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'বিভাগ (Division) *' : 'Division *'}
                    </label>
                    <select
                      value={division}
                      onChange={(e) => handleDivisionChange(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#D94F86]"
                    >
                      {BD_DIVISIONS.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.nameBn} ({d.name})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'জেলা (District) *' : 'District *'}
                    </label>
                    <select
                      value={district}
                      onChange={(e) => handleDistrictChange(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#D94F86]"
                    >
                      {activeDivisionObj.districts.map((dist) => (
                        <option key={dist.name} value={dist.name}>
                          {dist.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'উপজেলা / থানা *' : 'Upazila / Thana *'}
                    </label>
                    <select
                      value={upazila}
                      onChange={(e) => setUpazila(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:border-[#D94F86]"
                    >
                      {activeDistrictObj.upazilas.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'বিস্তারিত ডেলিভারি ঠিকানা *' : 'Full Delivery Address *'}
                    </label>
                    <textarea
                      required
                      rows={2}
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'বাড়ি নং, রোড নং, এলাকা / ল্যান্ডমার্ক...'
                          : 'House no, Road no, Area / Landmark...'
                      }
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm focus:outline-none focus:border-[#D94F86]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1B1619]/75 mb-1">
                      {lang === 'bn' ? 'ডেলিভারি নির্দেশনা (ঐচ্ছিক)' : 'Delivery Instructions (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'যেমন: বিকেল ৫টার পর কল করবেন'
                          : 'e.g. Call before arriving at gate'
                      }
                      className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                    />
                  </div>
                </div>

                {/* Payment Methods */}
                <div className="pt-3 border-t border-[#1B1619]/10 space-y-2.5">
                  <p className="text-xs font-semibold text-[#1B1619]/75">
                    {lang === 'bn' ? 'পেমেন্ট পদ্ধতি' : 'Payment Method'}
                  </p>
                  <div className="p-3.5 rounded-xl border-2 border-[#D94F86] bg-[#FDF2F6]/60 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Truck className="w-5 h-5 text-[#D94F86]" />
                      <div>
                        <p className="text-sm font-bold text-[#1B1619]">
                          {lang === 'bn' ? 'ক্যাশ অন ডেলিভারি (Cash on Delivery)' : 'Cash on Delivery (COD)'}
                        </p>
                        <p className="text-xs text-[#1B1619]/65">
                          {lang === 'bn'
                            ? 'পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা পরিশোধ করুন'
                            : 'Pay in cash when your parcel arrives at your doorstep'}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[#D94F86]">
                      {lang === 'bn' ? 'সক্রিয়' : 'Active'}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl border border-[#1B1619]/10 bg-[#FAF8F9] flex items-center justify-between opacity-75">
                    <div className="flex items-center gap-3">
                      <Lock className="w-4 h-4 text-[#1B1619]/50" />
                      <div>
                        <p className="text-xs font-semibold text-[#1B1619]">
                          bKash · Nagad · SSLCommerz
                        </p>
                        <p className="text-[11px] text-[#1B1619]/55">
                          {lang === 'bn'
                            ? 'অনলাইন পেমেন্ট গেটওয়ে মার্চেন্ট অনুমোদনের অপেক্ষায় রয়েছে'
                            : 'Online gateway integration ready for live merchant credentials'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Order Summary Right */}
              <div className="lg:col-span-5">
                <div className="bg-[#FAF8F9] border border-[#1B1619]/10 rounded-xl p-5 space-y-4 sticky top-4">
                  <h3 className="text-base font-bold text-[#1B1619]">
                    {lang === 'bn' ? 'অর্ডার সারাংশ' : 'Order Summary'}
                  </h3>

                  <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                    {items.map((item, idx) => {
                      const price = item.product.discount_price ?? item.product.regular_price;
                      return (
                        <div key={idx} className="flex justify-between gap-3 text-sm">
                          <div className="min-w-0">
                            <p className="font-medium text-[#1B1619] truncate">
                              {lang === 'bn' ? item.product.title_bn : item.product.title_en}
                            </p>
                            <p className="text-xs text-[#1B1619]/55">
                              {item.quantity}x {[item.selectedSize, item.selectedColor].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                          <span className="font-semibold tabular-nums shrink-0">
                            {formatBDT(price * item.quantity)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-3 border-t border-[#1B1619]/10 space-y-2 text-sm">
                    <div className="flex justify-between text-[#1B1619]/75">
                      <span>{lang === 'bn' ? 'সাবটোটাল' : 'Subtotal'}</span>
                      <span className="tabular-nums">{formatBDT(subtotal)}</span>
                    </div>
                    {discount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>
                          {lang === 'bn' ? `কুপন (${appliedCoupon?.code})` : `Discount (${appliedCoupon?.code})`}
                        </span>
                        <span className="tabular-nums">-{formatBDT(discount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#1B1619]/75">
                      <span>
                        {lang === 'bn'
                          ? `ডেলিভারি চার্জ (${division === 'Dhaka' ? 'ঢাকা' : 'ঢাকার বাইরে'})`
                          : `Delivery (${division === 'Dhaka' ? 'Dhaka' : 'Outside Dhaka'})`}
                      </span>
                      <span className="tabular-nums">
                        {deliveryCharge === 0
                          ? lang === 'bn'
                            ? 'ফ্রি'
                            : 'Free'
                          : formatBDT(deliveryCharge)}
                      </span>
                    </div>
                    <div className="flex justify-between text-lg font-bold text-[#1B1619] pt-2 border-t border-[#1B1619]/10">
                      <span>{lang === 'bn' ? 'সর্বমোট' : 'Total Payable'}</span>
                      <span className="text-[#D94F86] tabular-nums">{formatBDT(grandTotal)}</span>
                    </div>
                  </div>

                  {error && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || items.length === 0}
                    className="w-full py-3.5 px-4 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {submitting
                      ? lang === 'bn'
                        ? 'অর্ডার প্রসেস হচ্ছে...'
                        : 'Confirming Order...'
                      : lang === 'bn'
                        ? `অর্ডার কনফার্ম করুন (${formatBDT(grandTotal)})`
                        : `Confirm COD Order (${formatBDT(grandTotal)})`}
                  </button>

                  {items.length > 0 && (
                    <div className="pt-3 border-t border-[#1B1619]/10 space-y-2">
                      <p className="text-xs font-bold text-[#1B1619] flex items-center gap-1.5">
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                        <span>
                          {lang === 'bn' ? 'অথবা সরাসরি WhatsApp-এ অর্ডার করুন' : 'Or Order Directly via WhatsApp'}
                        </span>
                      </p>
                      <div className="space-y-1.5">
                        {waOptions.map((opt) => (
                          <a
                            key={opt.id}
                            href={buildWhatsAppUrl(opt.digits, preOrderWaMessage)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full px-3 py-2 rounded-lg bg-white border border-emerald-600/30 hover:border-emerald-700 hover:bg-emerald-50 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{lang === 'bn' ? opt.labelBn : opt.labelEn}</span>
                            </span>
                            <span className="font-mono text-[11px] text-[#1B1619]">{opt.display}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
