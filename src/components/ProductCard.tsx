import { Heart, ShoppingBag, Star } from 'lucide-react';
import type { Language, Product } from '../types';
import { formatBDT } from '../utils/api';
import { SafeImage } from './SafeImage';

interface ProductCardProps {
  product: Product;
  lang: Language;
  isWishlisted: boolean;
  onOpen: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
}

export function ProductCard({
  product,
  lang,
  isWishlisted,
  onOpen,
  onAddToCart,
  onToggleWishlist,
}: ProductCardProps) {
  const activePrice = product.discount_price ?? product.regular_price;
  const hasDiscount =
    product.discount_price !== null && product.discount_price < product.regular_price;
  const discountPct = hasDiscount
    ? Math.round(((product.regular_price - activePrice) / product.regular_price) * 100)
    : 0;

  const title = lang === 'bn' ? product.title_bn : product.title_en;

  return (
    <article className="group flex flex-col bg-white border border-[#1B1619]/10 rounded-xl overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_30px_-12px_rgba(27,22,25,0.12)]">
      <div className="relative aspect-[4/3] bg-[#FAF8F9] overflow-hidden">
        <button
          type="button"
          onClick={() => onOpen(product)}
          className="w-full h-full block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D94F86]"
          aria-label={title}
        >
          <SafeImage
            src={product.images[0]}
            alt={title}
            fallbackLabel={title}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product);
          }}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          className={`absolute top-3 right-3 w-9 h-9 rounded-full flex items-center justify-center bg-white/95 border border-[#1B1619]/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D94F86] ${
            isWishlisted ? 'text-[#D94F86]' : 'text-[#1B1619]/60 hover:text-[#D94F86]'
          }`}
        >
          <Heart className="w-4 h-4" fill={isWishlisted ? 'currentColor' : 'none'} />
        </button>
      </div>

      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-[#1B1619]/55 mb-1 truncate">
            <span className="truncate">{product.brand}</span>
            {product.is_demo && (
              <>
                <span aria-hidden="true">·</span>
                <span>{lang === 'bn' ? 'ডেমো নমুনা' : 'Demo Sample'}</span>
              </>
            )}
            {hasDiscount && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#D94F86] font-medium tabular-nums">-{discountPct}%</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpen(product)}
            className="text-left w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D94F86] rounded"
          >
            <h3 className="text-[15px] font-semibold text-[#1B1619] leading-snug line-clamp-2 group-hover:text-[#D94F86] transition-colors">
              {title}
            </h3>
          </button>
        </div>

        <div className="pt-2 border-t border-[#1B1619]/8 flex items-end justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-semibold text-[#1B1619] tabular-nums">
                {formatBDT(activePrice)}
              </span>
              {hasDiscount && (
                <span className="text-xs text-[#1B1619]/45 line-through tabular-nums">
                  {formatBDT(product.regular_price)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 text-xs text-[#1B1619]/55 mt-0.5">
              {product.review_count > 0 ? (
                <>
                  <Star className="w-3.5 h-3.5 text-[#D4AF37] fill-[#D4AF37]" />
                  <span className="tabular-nums">
                    {product.rating_avg.toFixed(1)} ({product.review_count})
                  </span>
                </>
              ) : (
                <span>
                  {product.stock > 0
                    ? lang === 'bn'
                      ? `স্টক: ${product.stock}`
                      : `In Stock (${product.stock})`
                    : lang === 'bn'
                      ? 'স্টক শেষ'
                      : 'Out of Stock'}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={product.stock <= 0}
            onClick={() => onAddToCart(product)}
            className="px-3 py-2 rounded-lg text-xs font-medium bg-[#1B1619] text-white hover:bg-[#D94F86] disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'কার্টে নিন' : 'Add'}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
