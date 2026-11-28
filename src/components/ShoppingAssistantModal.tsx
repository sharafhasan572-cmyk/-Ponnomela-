import { Send, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import type { Language, Product } from '../types';
import { apiFetch, formatBDT } from '../utils/api';
import { SafeImage } from './SafeImage';

interface ShoppingAssistantModalProps {
  isOpen: boolean;
  lang: Language;
  products: Product[];
  onClose: () => void;
  onSelectProduct: (p: Product) => void;
}

export function ShoppingAssistantModal({
  isOpen,
  lang,
  products,
  onClose,
  onSelectProduct,
}: ShoppingAssistantModalProps) {
  const [query, setQuery] = useState('');
  const [reply, setReply] = useState('');
  const [recommended, setRecommended] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ reply: string; recommendedProductIds: number[] }>(
        '/api/ai/assistant',
        {
          method: 'POST',
          body: JSON.stringify({ query: query.trim(), language: lang }),
        }
      );
      setReply(res.reply);
      const idSet = new Set(res.recommendedProductIds || []);
      setRecommended(products.filter((p) => idSet.has(p.id)));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B1619]/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Ponnomela Smart Shopping Concierge"
    >
      <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] sm:max-h-[85vh]">
        <div className="px-4 sm:px-6 py-4 border-b border-[#1B1619]/10 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-5 h-5 text-[#D94F86] shrink-0" />
            <h2 className="text-base font-bold text-[#1B1619] truncate">
              {lang === 'bn' ? 'পণ্য মেলা স্মার্ট শপিং অ্যাসিস্ট্যান্ট' : 'Ponnomela Smart Product Finder'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#FAF8F9] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          <p className="text-xs text-[#1B1619]/65">
            {lang === 'bn'
              ? 'উপহার, বাজেট বা পছন্দের ধরন লিখে জিজ্ঞেস করুন — ক্যাটালগ থেকে সেরা পণ্য খুঁজে দেওয়া হবে।'
              : 'Describe what you are shopping for or your budget in BDT to get curated matches from our live catalog.'}
          </p>

          <form onSubmit={handleAsk} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'যেমন: ৫০০০ টাকার মধ্যে গিফট বা জামদানি শাড়ি...'
                  : 'e.g. Festive gift under ৳5,000 or wireless earbuds...'
              }
              className="flex-1 min-w-0 rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2.5 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>{loading ? '...' : lang === 'bn' ? 'খুঁজুন' : 'Ask'}</span>
            </button>
          </form>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {reply && (
            <div className="p-4 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 text-sm leading-relaxed text-[#1B1619]">
              {reply}
            </div>
          )}

          {recommended.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-[#1B1619]/65">
                {lang === 'bn' ? 'প্রস্তাবিত পণ্য' : 'Matching Products'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {recommended.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectProduct(p);
                    }}
                    className="p-2.5 rounded-xl border border-[#1B1619]/10 hover:border-[#D94F86] flex items-center gap-3 text-left cursor-pointer transition-colors"
                  >
                    <div className="w-14 h-14 rounded-lg overflow-hidden bg-[#FAF8F9] shrink-0">
                      <SafeImage src={p.images[0]} alt={p.title_en} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1B1619] line-clamp-1">
                        {lang === 'bn' ? p.title_bn : p.title_en}
                      </p>
                      <p className="text-xs font-bold text-[#D94F86] tabular-nums mt-0.5">
                        {formatBDT(p.discount_price ?? p.regular_price)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
