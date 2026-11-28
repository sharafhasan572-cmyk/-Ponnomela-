import {
  Check,
  Heart,
  Link2,
  MessageCircle,
  Minus,
  Plus,
  Share2,
  ShoppingBag,
  Star,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Language, Product, ProductReview, StoreSettings, User } from '../types';
import { apiFetch, buildWhatsAppUrl, formatBDT, getWhatsAppOptions } from '../utils/api';
import { ProductCard } from './ProductCard';
import { SafeImage } from './SafeImage';

interface ProductDetailModalProps {
  product: Product | null;
  lang: Language;
  user: User | null;
  settings: StoreSettings;
  wishlistIds: number[];
  onClose: () => void;
  onSelectProduct: (p: Product) => void;
  onAddToCart: (p: Product, qty: number, size: string, color: string) => void;
  onBuyNow: (p: Product, qty: number, size: string, color: string) => void;
  onToggleWishlist: (p: Product) => void;
  onOpenAuth: () => void;
  onNotify?: (msg: string) => void;
}

export function ProductDetailModal({
  product,
  lang,
  user,
  settings,
  wishlistIds,
  onClose,
  onSelectProduct,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
  onOpenAuth,
  onNotify,
}: ProductDetailModalProps) {
  const [activeImage, setActiveImage] = useState(0);
  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [qty, setQty] = useState(1);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewMsg, setReviewMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    if (!product) return;
    setActiveImage(0);
    setSelectedSize(product.sizes[0] || '');
    setSelectedColor(product.colors[0] || '');
    setQty(1);
    setReviewMsg(null);
    setLinkCopied(false);
    setLoadingDetails(true);

    apiFetch<{ product: Product; reviews: ProductReview[]; related: Product[] }>(
      `/api/products/${product.id}`
    )
      .then((data) => {
        setReviews(data.reviews || []);
        setRelated(data.related || []);
      })
      .catch(() => {
        setReviews([]);
        setRelated([]);
      })
      .finally(() => setLoadingDetails(false));
  }, [product?.id]);

  if (!product) return null;

  const title = lang === 'bn' ? product.title_bn : product.title_en;
  const secondaryTitle = lang === 'bn' ? product.title_en : product.title_bn;
  const description = lang === 'bn' ? product.description_bn : product.description_en;
  const activePrice = product.discount_price ?? product.regular_price;
  const hasDiscount =
    product.discount_price !== null && product.discount_price < product.regular_price;
  const isWishlisted = wishlistIds.includes(product.id);
  const waOptions = getWhatsAppOptions(settings);
  const productWaMessage = [
    'আসসালামু আলাইকুম পণ্য মেলা (Ponnomela)!',
    'আমি নিচের পণ্যটি অর্ডার করতে চাই:',
    `• পণ্য: ${product.title_bn} (${product.title_en})`,
    `• পরিমাণ (Qty): ${qty}টি`,
    `• একক মূল্য: ${formatBDT(activePrice)}`,
    `• মোট মূল্য: ${formatBDT(activePrice * qty)}`,
    `• সাইজ: ${selectedSize || 'Standard'} | রঙ: ${selectedColor || 'Default'}`,
  ].join('\n');

  const productShareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?product=${encodeURIComponent(product.slug)}`
      : `/?product=${encodeURIComponent(product.slug)}`;

  const shareWaMessage =
    lang === 'bn'
      ? `পণ্য মেলা (Ponnomela)-তে এই পণ্যটি দেখো:\n${product.title_bn} (${product.title_en})\nদাম: ${formatBDT(activePrice)}\n${productShareUrl}`
      : `Check out this product on Ponnomela (পণ্য মেলা):\n${product.title_en} (${product.title_bn})\nPrice: ${formatBDT(activePrice)}\n${productShareUrl}`;

  const shareWhatsAppUrl = `https://wa.me/?text=${encodeURIComponent(shareWaMessage)}`;

  const handleCopyLink = async () => {
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(productShareUrl);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = productShareUrl;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setLinkCopied(true);
      onNotify?.(lang === 'bn' ? 'লিংক কপি হয়েছে' : 'Link copied');
      setTimeout(() => setLinkCopied(false), 2200);
    } else {
      onNotify?.(lang === 'bn' ? 'লিংক কপি করা যায়নি' : 'Could not copy link');
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setSubmittingReview(true);
    setReviewMsg(null);
    try {
      await apiFetch(`/api/products/${product.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setReviewComment('');
      setReviewMsg({
        type: 'ok',
        text: lang === 'bn' ? 'আপনার রিভিউ যুক্ত হয়েছে!' : 'Thank you! Your review has been published.',
      });
      const updated = await apiFetch<{ reviews: ProductReview[] }>(`/api/products/${product.id}`);
      setReviews(updated.reviews || []);
    } catch (err: any) {
      setReviewMsg({ type: 'err', text: err.message });
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B1619]/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white w-full max-w-5xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[100dvh] sm:max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1B1619]/10 bg-white sticky top-0 z-10">
          <div className="text-xs text-[#1B1619]/60 truncate">
            <span>{product.brand}</span>
            <span aria-hidden="true"> · </span>
            <span>{product.category_slug}</span>
            {product.is_demo && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="text-[#D94F86] font-medium">
                  {lang === 'bn' ? 'প্রাথমিক ডেমো পণ্য' : 'Initial Demo Sample'}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[#FAF8F9] text-[#1B1619] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Gallery Left */}
            <div className="lg:col-span-6 space-y-3">
              <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#FAF8F9] border border-[#1B1619]/10">
                <SafeImage
                  src={product.images[activeImage]}
                  alt={title}
                  fallbackLabel={title}
                  className="w-full h-full object-cover"
                />
              </div>
              {product.images.length > 1 && (
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {product.images.map((img, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveImage(idx)}
                      className={`w-20 h-16 rounded-lg overflow-hidden border transition-all shrink-0 cursor-pointer ${
                        activeImage === idx
                          ? 'border-[#D94F86] ring-2 ring-[#D94F86]/20'
                          : 'border-[#1B1619]/15 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <SafeImage src={img} alt={`${title} ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Contiguous Purchase Module Right */}
            <div className="lg:col-span-6 space-y-5">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#1B1619] leading-tight">
                  {title}
                </h2>
                <p className="text-sm text-[#1B1619]/60 mt-1">{secondaryTitle}</p>
              </div>

              <div className="flex items-center gap-4 text-sm">
                <div className="flex items-center gap-1">
                  <Star className="w-4 h-4 text-[#D4AF37] fill-[#D4AF37]" />
                  <span className="font-semibold tabular-nums">
                    {product.review_count > 0 ? product.rating_avg.toFixed(1) : '—'}
                  </span>
                  <span className="text-[#1B1619]/55">
                    ({product.review_count} {lang === 'bn' ? 'রিভিউ' : 'reviews'})
                  </span>
                </div>
                <span aria-hidden="true" className="text-[#1B1619]/25">|</span>
                <span className={product.stock > 0 ? 'text-emerald-700 font-medium' : 'text-red-600 font-medium'}>
                  {product.stock > 0
                    ? lang === 'bn'
                      ? `স্টকে আছে (${product.stock}টি)`
                      : `In Stock (${product.stock} available)`
                    : lang === 'bn'
                      ? 'স্টক শেষ'
                      : 'Out of Stock'}
                </span>
              </div>

              <div className="flex items-baseline gap-3 py-3 border-y border-[#1B1619]/10">
                <span className="text-3xl font-bold text-[#D94F86] tabular-nums">
                  {formatBDT(activePrice)}
                </span>
                {hasDiscount && (
                  <span className="text-base text-[#1B1619]/45 line-through tabular-nums">
                    {formatBDT(product.regular_price)}
                  </span>
                )}
              </div>

              <p className="text-[15px] leading-relaxed text-[#1B1619]/80">{description}</p>

              {/* Size & Color Variations */}
              {product.sizes.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#1B1619]/70 mb-2">
                    {lang === 'bn' ? 'সাইজ নির্বাচন করুন' : 'Select Size'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {product.sizes.map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setSelectedSize(size)}
                        className={`px-3.5 py-1.5 rounded-lg text-sm border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          selectedSize === size
                            ? 'border-[#D94F86] bg-[#FDF2F6] text-[#D94F86] font-semibold'
                            : 'border-[#1B1619]/15 text-[#1B1619]/80 hover:border-[#1B1619]/40'
                        }`}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {product.colors.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#1B1619]/70 mb-2">
                    {lang === 'bn' ? 'রঙ নির্বাচন করুন' : 'Select Color'}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {product.colors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setSelectedColor(color)}
                        className={`px-3.5 py-1.5 rounded-lg text-sm border transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                          selectedColor === color
                            ? 'border-[#D94F86] bg-[#FDF2F6] text-[#D94F86] font-semibold'
                            : 'border-[#1B1619]/15 text-[#1B1619]/80 hover:border-[#1B1619]/40'
                        }`}
                      >
                        {selectedColor === color && <Check className="w-3.5 h-3.5" />}
                        <span>{color}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quantity & Purchase Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <div className="inline-flex items-center border border-[#1B1619]/15 rounded-lg bg-[#FAF8F9]">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="p-2.5 text-[#1B1619] hover:text-[#D94F86] cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-4 text-sm font-semibold tabular-nums">{qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(Math.max(1, product.stock), q + 1))}
                    aria-label="Increase quantity"
                    className="p-2.5 text-[#1B1619] hover:text-[#D94F86] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={product.stock <= 0}
                  onClick={() => onAddToCart(product, qty, selectedSize, selectedColor)}
                  className="flex-1 min-w-[140px] py-3 px-5 rounded-lg bg-[#1B1619] text-white text-sm font-semibold hover:bg-[#1B1619]/90 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'কার্টে যোগ করুন' : 'Add to Cart'}</span>
                </button>

                <button
                  type="button"
                  disabled={product.stock <= 0}
                  onClick={() => onBuyNow(product, qty, selectedSize, selectedColor)}
                  className="flex-1 min-w-[140px] py-3 px-5 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Zap className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'এখনই কিনুন' : 'Buy Now'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onToggleWishlist(product)}
                  className={`px-4 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isWishlisted
                      ? 'border-[#D94F86] text-[#D94F86] bg-[#FDF2F6]'
                      : 'border-[#1B1619]/15 text-[#1B1619]/75 hover:border-[#D94F86]'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" fill={isWishlisted ? 'currentColor' : 'none'} />
                  <span>
                    {isWishlisted
                      ? lang === 'bn'
                        ? 'উইশলিস্টে আছে'
                        : 'Saved in Wishlist'
                      : lang === 'bn'
                        ? 'উইশলিস্টে রাখুন'
                        : 'Add to Wishlist'}
                  </span>
                </button>

                <a
                  href={shareWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-lg border border-emerald-600/30 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-600 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'WhatsApp-এ শেয়ার করুন' : 'Share on WhatsApp'}</span>
                </a>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`px-4 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    linkCopied
                      ? 'border-[#D94F86] bg-[#FDF2F6] text-[#D94F86]'
                      : 'border-[#1B1619]/15 text-[#1B1619]/75 hover:border-[#D94F86] hover:text-[#D94F86]'
                  }`}
                >
                  {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>
                    {linkCopied
                      ? lang === 'bn'
                        ? 'লিংক কপি হয়েছে'
                        : 'Link copied'
                      : lang === 'bn'
                        ? 'লিংক কপি করুন'
                        : 'Copy Link'}
                  </span>
                </button>
              </div>

              {/* Dual WhatsApp Order Options */}
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-600/20 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#1B1619] inline-flex items-center gap-1.5">
                    <MessageCircle className="w-4 h-4 text-emerald-700" />
                    <span>
                      {lang === 'bn' ? 'WhatsApp-এ অর্ডার করুন' : 'Order via WhatsApp'}
                    </span>
                  </p>
                  <span className="text-[11px] text-[#1B1619]/60">
                    {lang === 'bn' ? 'যেকোনো নম্বর বেছে নিন' : 'Choose either number'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {waOptions.map((opt) => (
                    <a
                      key={opt.id}
                      href={buildWhatsAppUrl(opt.digits, productWaMessage)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2.5 rounded-lg bg-white border border-emerald-600/30 hover:border-emerald-700 hover:bg-emerald-50 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5 truncate">
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{lang === 'bn' ? opt.labelBn : opt.labelEn}</span>
                      </span>
                      <span className="font-mono text-[11px] text-[#1B1619] shrink-0">
                        {opt.display}
                      </span>
                    </a>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/8 text-xs text-[#1B1619]/75 flex items-start gap-3">
                <Truck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-[#1B1619]">
                    {lang === 'bn'
                      ? 'সারাদেশে ক্যাশ অন ডেলিভারি সুবিধা'
                      : 'Nationwide Cash on Delivery across Bangladesh'}
                  </p>
                  <p className="mt-0.5 text-[#1B1619]/60">
                    {lang === 'bn'
                      ? `ঢাকায় ${formatBDT(settings.delivery_dhaka)} · ঢাকার বাইরে ${formatBDT(settings.delivery_outside_dhaka)} · ${formatBDT(settings.free_delivery_threshold)}+ অর্ডারে ফ্রি ডেলিভারি`
                      : `Dhaka ${formatBDT(settings.delivery_dhaka)} · Outside Dhaka ${formatBDT(settings.delivery_outside_dhaka)} · Free delivery over ${formatBDT(settings.free_delivery_threshold)}`}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Customer Reviews */}
          <section className="pt-8 border-t border-[#1B1619]/10 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-4">
              <h3 className="text-lg font-bold text-[#1B1619]">
                {lang === 'bn' ? 'ক্রেতাদের মতামত ও রিভিউ' : 'Verified Customer Reviews'}
              </h3>
              {loadingDetails ? (
                <p className="text-sm text-[#1B1619]/50">
                  {lang === 'bn' ? 'রিভিউ লোড হচ্ছে...' : 'Loading reviews...'}
                </p>
              ) : reviews.length === 0 ? (
                <div className="p-5 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/8 text-sm text-[#1B1619]/65">
                  {lang === 'bn'
                    ? 'এই পণ্যে এখনো কোনো ক্রেতা রিভিউ দেয়নি। আপনার অভিজ্ঞতা সবার আগে শেয়ার করুন!'
                    : 'No customer reviews yet for this product. Be the first verified shopper to share your review.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-4 rounded-xl border border-[#1B1619]/10 bg-white space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#1B1619]">{rev.author_name}</span>
                          {rev.verified_purchase && (
                            <span className="text-emerald-700 font-medium">
                              · {lang === 'bn' ? 'যাচাইকৃত ক্রেতা' : 'Verified Buyer'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`w-3.5 h-3.5 ${
                                i < rev.rating ? 'text-[#D4AF37] fill-[#D4AF37]' : 'text-[#1B1619]/15'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-[#1B1619]/80">{rev.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5">
              <form
                onSubmit={handleReviewSubmit}
                className="p-5 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 space-y-3"
              >
                <h4 className="text-sm font-bold text-[#1B1619]">
                  {lang === 'bn' ? 'আপনার রিভিউ লিখুন' : 'Write a Product Review'}
                </h4>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setReviewRating(num)}
                      className="p-1 cursor-pointer"
                      aria-label={`Rate ${num} stars`}
                    >
                      <Star
                        className={`w-5 h-5 ${
                          num <= reviewRating ? 'text-[#D4AF37] fill-[#D4AF37]' : 'text-[#1B1619]/20'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'পণ্যের মান, ডেলিভারি ও অভিজ্ঞতা সম্পর্কে লিখুন...'
                      : 'Share your thoughts on quality, fit, and delivery...'
                  }
                  className="w-full rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#D94F86]"
                />
                {reviewMsg && (
                  <p className={`text-xs ${reviewMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>
                    {reviewMsg.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] transition-colors cursor-pointer"
                >
                  {user
                    ? submittingReview
                      ? lang === 'bn'
                        ? 'জমা হচ্ছে...'
                        : 'Submitting...'
                      : lang === 'bn'
                        ? 'রিভিউ জমা দিন'
                        : 'Submit Review'
                    : lang === 'bn'
                      ? 'রিভিউ দিতে লগইন করুন'
                      : 'Sign In to Review'}
                </button>
              </form>
            </div>
          </section>

          {/* Related Products */}
          {related.length > 0 && (
            <section className="pt-8 border-t border-[#1B1619]/10 space-y-4">
              <h3 className="text-lg font-bold text-[#1B1619]">
                {lang === 'bn' ? 'সম্পর্কিত আরও পণ্য' : 'Related Products'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {related.map((rp) => (
                  <ProductCard
                    key={rp.id}
                    product={rp}
                    lang={lang}
                    isWishlisted={wishlistIds.includes(rp.id)}
                    onOpen={onSelectProduct}
                    onAddToCart={(p) => onAddToCart(p, 1, p.sizes[0] || '', p.colors[0] || '')}
                    onToggleWishlist={onToggleWishlist}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
