import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Mail,
  Menu,
  MessageCircle,
  Phone,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLoginPage } from './components/AdminLoginPage';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { SafeImage } from './components/SafeImage';
import { ShoppingAssistantModal } from './components/ShoppingAssistantModal';
import { TrackOrderModal } from './components/TrackOrderModal';
import type {
  Banner,
  CartItem,
  Category,
  Language,
  Order,
  OrderItem,
  Product,
  StoreSettings,
  User,
} from './types';
import { apiFetch, buildWhatsAppUrl, formatBDT, getWhatsAppOptions } from './utils/api';

const SECTION_FILTERS = [
  { id: 'all', labelBn: 'সকল পণ্য', labelEn: 'All Products' },
  { id: 'flash_deal', labelBn: 'ফ্ল্যাশ ডিল', labelEn: 'Flash Deals' },
  { id: 'trending', labelBn: 'ট্রেন্ডিং', labelEn: 'Trending' },
  { id: 'best_seller', labelBn: 'বেস্ট সেলিং', labelEn: 'Best Sellers' },
  { id: 'new_arrival', labelBn: 'নতুন কালেকশন', labelEn: 'New Arrivals' },
  { id: 'recommended', labelBn: 'আপনার জন্য', labelEn: 'Recommended' },
] as const;

const FEATURED_BRANDS = [
  'Rupganj Loom House',
  'Dhaka Atelier',
  'Aura Botanics',
  'Kronos Studio',
  'Mahal Leathercraft',
  'Padma Ceramics',
];

export default function App() {
  const [lang, setLang] = useState<Language>('bn');
  const [categories, setCategories] = useState<Category[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [recentReviews, setRecentReviews] = useState<any[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    whatsapp_number: '8801923191973',
    whatsapp_number_2: '8801921379332',
    delivery_dhaka: 60,
    delivery_outside_dhaka: 120,
    free_delivery_threshold: 2500,
    public_vendor_registration_enabled: false,
    default_vendor_commission: 10,
  });

  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [bannerIdx, setBannerIdx] = useState(0);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedSection, setSelectedSection] = useState('all');
  const [sortBy, setSortBy] = useState('popular');

  // Route path & Auth & Wishlist
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [wishlistIds, setWishlistIds] = useState<number[]>([]);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Cart & Coupon (persisted in localStorage)
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('ponnomela_cart_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore invalid localStorage data
    }
    return [];
  });
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(() => {
    try {
      const saved = localStorage.getItem('ponnomela_coupon_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return null;
  });

  // Modals & Drawers
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackInitialId, setTrackInitialId] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waFloatingOpen, setWaFloatingOpen] = useState(false);

  // Newsletter & Toast
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterMsg, setNewsletterMsg] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const openProduct = (p: Product) => {
    setActiveProduct(p);
    if (!window.location.pathname.startsWith('/admin')) {
      window.history.replaceState(null, '', `/?product=${encodeURIComponent(p.slug)}`);
    }
  };

  const closeProduct = () => {
    setActiveProduct(null);
    if (window.location.search.includes('product=')) {
      window.history.replaceState(null, '', '/');
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem('ponnomela_cart_v1', JSON.stringify(cart));
    } catch {
      // ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      if (appliedCoupon) {
        localStorage.setItem('ponnomela_coupon_v1', JSON.stringify(appliedCoupon));
      } else {
        localStorage.removeItem('ponnomela_coupon_v1');
      }
    } catch {
      // ignore
    }
  }, [appliedCoupon]);

  const loadStorefront = useCallback(async () => {
    try {
      const data = await apiFetch<{
        categories: Category[];
        banners: Banner[];
        settings: StoreSettings;
        recentReviews: any[];
      }>('/api/storefront');
      setCategories(data.categories || []);
      setBanners(data.banners || []);
      setSettings(data.settings);
      setRecentReviews(data.recentReviews || []);
    } catch {
      // ignore initial error
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory !== 'all') params.set('category', selectedCategory);
      if (selectedSection !== 'all') params.set('section', selectedSection);
      if (sortBy) params.set('sort', sortBy);

      const res = await apiFetch<{ products: Product[] }>(`/api/products?${params.toString()}`);
      const list = res.products || [];
      setProducts(list);

      // Reconcile persisted cart items against live stock/prices when viewing unfiltered catalog
      if (!searchQuery.trim() && selectedCategory === 'all' && selectedSection === 'all') {
        const byId = new Map(list.map((p) => [p.id, p]));
        setCart((prev) =>
          prev
            .map((item) => {
              const live = byId.get(item.product.id);
              if (!live || live.stock <= 0) return null;
              return {
                ...item,
                product: live,
                quantity: Math.min(item.quantity, live.stock),
              };
            })
            .filter((x): x is CartItem => x !== null)
        );
      }
    } catch {
      setProducts([]);
    } finally {
      setLoadingCatalog(false);
    }
  }, [searchQuery, selectedCategory, selectedSection, sortBy]);

  useEffect(() => {
    loadStorefront();
    apiFetch<{ user: User | null }>('/api/auth/me')
      .then((res) => {
        if (res.user) setUser(res.user);
      })
      .catch(() => {})
      .finally(() => setAuthChecked(true));

    const sharedSlug = new URLSearchParams(window.location.search).get('product')?.trim();
    if (sharedSlug && !window.location.pathname.startsWith('/admin')) {
      apiFetch<{ product: Product }>(`/api/products/${encodeURIComponent(sharedSlug)}`)
        .then((res) => {
          if (res.product) setActiveProduct(res.product);
        })
        .catch(() => {});
    }
  }, [loadStorefront]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadProducts();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadProducts]);

  useEffect(() => {
    if (!user) {
      setWishlistIds([]);
      return;
    }
    apiFetch<{ products: Product[] }>('/api/account/wishlist')
      .then((res) => setWishlistIds((res.products || []).map((p) => p.id)))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (banners.length <= 1) return;
    const id = setInterval(() => {
      setBannerIdx((i) => (i + 1) % banners.length);
    }, 6500);
    return () => clearInterval(id);
  }, [banners.length]);

  const handleAddToCart = (
    product: Product,
    qty = 1,
    size = product.sizes[0] || '',
    color = product.colors[0] || ''
  ) => {
    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (item) =>
          item.product.id === product.id &&
          item.selectedSize === size &&
          item.selectedColor === color
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: Math.min(product.stock, next[existingIdx].quantity + qty),
        };
        return next;
      }
      return [...prev, { product, quantity: qty, selectedSize: size, selectedColor: color }];
    });
    showToast(
      lang === 'bn'
        ? `${product.title_bn} কার্টে যোগ হয়েছে`
        : `${product.title_en} added to bag`
    );
  };

  const handleBuyNow = (
    product: Product,
    qty = 1,
    size = product.sizes[0] || '',
    color = product.colors[0] || ''
  ) => {
    handleAddToCart(product, qty, size, color);
    closeProduct();
    setCheckoutOpen(true);
  };

  const handleReorderItems = async (orderItems: OrderItem[]) => {
    if (!orderItems || orderItems.length === 0) return;

    let catalog = products;
    try {
      const res = await apiFetch<{ products: Product[] }>('/api/products');
      if (Array.isArray(res.products) && res.products.length > 0) {
        catalog = res.products;
      }
    } catch {
      // Fall back to already loaded catalog state
    }

    const byId = new Map(catalog.map((p) => [p.id, p]));
    const additions: Array<{ product: Product; qty: number; size: string; color: string }> = [];
    let skipped = 0;

    for (const item of orderItems) {
      const live = byId.get(item.product_id);
      if (!live || live.stock <= 0) {
        skipped += 1;
        continue;
      }
      const size =
        item.selected_size && (live.sizes.length === 0 || live.sizes.includes(item.selected_size))
          ? item.selected_size
          : live.sizes[0] || '';
      const color =
        item.selected_color && (live.colors.length === 0 || live.colors.includes(item.selected_color))
          ? item.selected_color
          : live.colors[0] || '';
      const qty = Math.max(1, Math.min(live.stock, Number(item.quantity) || 1));
      additions.push({ product: live, qty, size, color });
    }

    if (additions.length === 0) {
      showToast(
        lang === 'bn'
          ? 'দুঃখিত, এই অর্ডারের পণ্যগুলো বর্তমানে স্টকে নেই'
          : 'Sorry, items from this order are currently out of stock'
      );
      return;
    }

    setCart((prev) => {
      const next = [...prev];
      for (const add of additions) {
        const existingIdx = next.findIndex(
          (c) =>
            c.product.id === add.product.id &&
            c.selectedSize === add.size &&
            c.selectedColor === add.color
        );
        if (existingIdx >= 0) {
          next[existingIdx] = {
            ...next[existingIdx],
            product: add.product,
            quantity: Math.min(add.product.stock, next[existingIdx].quantity + add.qty),
          };
        } else {
          next.push({
            product: add.product,
            quantity: add.qty,
            selectedSize: add.size,
            selectedColor: add.color,
          });
        }
      }
      return next;
    });

    setAccountOpen(false);
    setCartOpen(true);

    if (skipped > 0) {
      showToast(
        lang === 'bn'
          ? `${additions.length}টি পণ্য ব্যাগে যোগ হয়েছে (${skipped}টি স্টকে না থাকায় বাদ গেছে)`
          : `Added ${additions.length} item(s) to bag (${skipped} unavailable)`
      );
    } else {
      showToast(
        lang === 'bn'
          ? `${additions.length}টি পণ্য পুনরায় শপিং ব্যাগে যোগ হয়েছে`
          : `Added ${additions.length} item(s) back to your bag`
      );
    }
  };

  const handleToggleWishlist = async (product: Product) => {
    if (!user) {
      setAccountOpen(true);
      showToast(lang === 'bn' ? 'উইশলিস্টের জন্য লগইন করুন' : 'Sign in to save items to your wishlist');
      return;
    }
    const exists = wishlistIds.includes(product.id);
    try {
      if (exists) {
        await apiFetch(`/api/account/wishlist/${product.id}`, { method: 'DELETE' });
        setWishlistIds((prev) => prev.filter((id) => id !== product.id));
      } else {
        await apiFetch(`/api/account/wishlist/${product.id}`, { method: 'POST' });
        setWishlistIds((prev) => [...prev, product.id]);
      }
    } catch {
      // ignore
    }
  };

  const handleOrderSuccess = (order: Order) => {
    setCart([]);
    setAppliedCoupon(null);
    setTrackInitialId(order.id);
    loadProducts();
  };

  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsletterMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail }),
      });
      setNewsletterEmail('');
      setNewsletterMsg(res.message);
    } catch (err: any) {
      setNewsletterMsg(err.message);
    }
  };

  const waOptions = getWhatsAppOptions(settings);
  const homepageWaMessage =
    cart.length > 0
      ? [
          'আসসালামু আলাইকুম পণ্য মেলা (Ponnomela)!',
          'আমি নিচের পণ্যগুলো WhatsApp-এ অর্ডার করতে চাই:',
          ...cart.map((item) => {
            const unitPrice = item.product.discount_price ?? item.product.regular_price;
            const variant = [item.selectedSize, item.selectedColor].filter(Boolean).join(', ');
            return `• ${item.product.title_bn} (${item.product.title_en})${variant ? ` [${variant}]` : ''} × ${item.quantity} = ${formatBDT(unitPrice * item.quantity)}`;
          }),
          '',
          `মোট (ডেলিভারি ছাড়া): ${formatBDT(
            cart.reduce(
              (sum, i) => sum + (i.product.discount_price ?? i.product.regular_price) * i.quantity,
              0
            )
          )}`,
        ].join('\n')
      : 'আসসালামু আলাইকুম পণ্য মেলা (Ponnomela)! আমি পণ্য অর্ডার করতে / বিস্তারিত জানতে চাই।';

  const activeBanner = banners[bannerIdx % Math.max(1, banners.length)];
  const totalCartCount = cart.reduce((s, i) => s + i.quantity, 0);

  const openAdminPortal = () => {
    navigate(user?.role === 'admin' ? '/admin' : '/admin/login');
  };

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!authChecked) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAF8F9] text-[#1B1619]">
          <div className="text-center space-y-2">
            <div className="w-6 h-6 border-2 border-[#D94F86] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-[#1B1619]/60">Verifying session...</p>
          </div>
        </div>
      );
    }

    if (user?.role === 'admin') {
      return (
        <AdminDashboard
          user={user}
          onExitToStore={() => navigate('/')}
          onSignedOut={() => {
            setUser(null);
            navigate('/admin/login');
          }}
          onDataChanged={() => {
            loadStorefront();
            loadProducts();
          }}
        />
      );
    }

    return (
      <AdminLoginPage
        lang={lang}
        initialMode={pathname === '/admin/reset-password' ? 'reset' : 'login'}
        onLoginSuccess={(adminUser) => {
          setUser(adminUser);
          navigate('/admin');
        }}
        onBackToStore={() => navigate('/')}
        onNavigate={navigate}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#1B1619]">
      {/* Top Bar Contract: Single-row 3-zone header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#1B1619]/10">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setSelectedCategory('all');
              setSelectedSection('all');
              setSearchQuery('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-lg sm:text-xl font-bold tracking-tight text-[#1B1619] whitespace-nowrap shrink-0"
          >
            <span className="text-[#D94F86]">পণ্য মেলা</span>
            <span className="text-[#D4AF37] mx-1.5">·</span>
            <span className="font-display italic font-semibold">Ponnomela</span>
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#1B1619]/75">
            <a
              href="#catalog"
              className="hover:text-[#D94F86] transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'সংগ্রহ' : 'Shop'}
            </a>
            <a
              href="#categories"
              className="hover:text-[#D94F86] transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
            </a>
            <button
              type="button"
              onClick={() => setTrackOpen(true)}
              className="hover:text-[#D94F86] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'অর্ডার ট্র্যাক' : 'Track Order'}
            </button>
            <a
              href="#contact"
              className="hover:text-[#D94F86] transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'যোগাযোগ' : 'Contact Us'}
            </a>
            <button
              type="button"
              onClick={openAdminPortal}
              className="hover:text-[#D94F86] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'অ্যাডমিন' : 'Admin'}
            </button>
          </nav>

          {/* Zone 3: Primary Action Cluster */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'bn' ? 'en' : 'bn'))}
              className="px-2.5 py-1.5 rounded-lg border border-[#1B1619]/15 text-xs font-semibold hover:border-[#D94F86] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>

            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label="Customer Account"
              className="p-2 rounded-lg border border-[#1B1619]/15 hover:border-[#D94F86] text-[#1B1619] transition-colors cursor-pointer"
            >
              <UserIcon className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-[#D94F86] text-white text-xs font-semibold hover:bg-[#B83A6D] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">{totalCartCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="md:hidden p-2 rounded-lg border border-[#1B1619]/15 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Nav */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#1B1619]/10 bg-white px-4 py-3 flex flex-wrap gap-3 text-sm font-medium">
            <a
              href="#catalog"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 px-3 rounded-lg bg-[#FAF8F9]"
            >
              {lang === 'bn' ? 'সংগ্রহ' : 'Shop'}
            </a>
            <a
              href="#categories"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 px-3 rounded-lg bg-[#FAF8F9]"
            >
              {lang === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setTrackOpen(true);
              }}
              className="py-1.5 px-3 rounded-lg bg-[#FAF8F9] cursor-pointer"
            >
              {lang === 'bn' ? 'অর্ডার ট্র্যাক' : 'Track Order'}
            </button>
            <a
              href="#contact"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 px-3 rounded-lg bg-[#FAF8F9]"
            >
              {lang === 'bn' ? 'যোগাযোগ' : 'Contact Us'}
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                openAdminPortal();
              }}
              className="py-1.5 px-3 rounded-lg bg-[#FAF8F9] cursor-pointer"
            >
              {lang === 'bn' ? 'অ্যাডমিন' : 'Admin'}
            </button>
          </div>
        )}
      </header>

      <main id="top" className="flex-1">
        {/* Hero Promotional Showcase */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-8">
          <div className="relative rounded-2xl overflow-hidden bg-[#1B1619] min-h-[300px] sm:min-h-0 sm:aspect-[16/7] shadow-sm border border-[#1B1619]/10 flex flex-col justify-end sm:block">
            {activeBanner && (
              <>
                <SafeImage
                  src={activeBanner.image_url}
                  alt={lang === 'bn' ? activeBanner.title_bn : activeBanner.title_en}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#1B1619]/88 via-[#1B1619]/55 to-[#1B1619]/20" />
                <div className="relative sm:absolute sm:inset-0 p-5 sm:p-12 flex flex-col justify-end sm:justify-center max-w-2xl text-white">
                  <p className="text-xs font-medium tracking-wide text-[#D4AF37] mb-2">
                    {lang === 'bn'
                      ? 'পণ্য মেলা · আপনার পছন্দ, আমাদের আয়োজন!'
                      : 'Ponnomela Bangladesh · আপনার পছন্দ, আমাদের আয়োজন!'}
                  </p>
                  <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold leading-tight">
                    {lang === 'bn' ? activeBanner.title_bn : activeBanner.title_en}
                  </h1>
                  <p className="text-xs sm:text-base text-white/85 mt-3 max-w-xl leading-relaxed line-clamp-2 sm:line-clamp-none">
                    {lang === 'bn' ? activeBanner.subtitle_bn : activeBanner.subtitle_en}
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <a
                      href="#catalog"
                      onClick={() => {
                        if (activeBanner.target_category) {
                          setSelectedCategory(activeBanner.target_category);
                        }
                      }}
                      className="px-5 py-2.5 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] transition-colors whitespace-nowrap"
                    >
                      {lang === 'bn' ? activeBanner.cta_text_bn : activeBanner.cta_text_en}
                    </a>
                    <button
                      type="button"
                      onClick={() => setWaModalOpen(true)}
                      className="px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-sm"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>WhatsApp-এ অর্ডার করুন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssistantOpen(true)}
                      className="px-4 py-2.5 rounded-lg bg-white/15 backdrop-blur-xs text-white text-sm font-medium hover:bg-white/25 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                      <span>{lang === 'bn' ? 'স্মার্ট গিফট ফাইন্ডার' : 'Smart Finder'}</span>
                    </button>
                  </div>
                </div>

                {banners.length > 1 && (
                  <div className="absolute bottom-4 right-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBannerIdx((i) => (i - 1 + banners.length) % banners.length)}
                      aria-label="Previous banner"
                      className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/35 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerIdx((i) => (i + 1) % banners.length)}
                      aria-label="Next banner"
                      className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/35 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Search & 14-Category Navigation Bar */}
          <div id="categories" className="mt-6 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#1B1619]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'জামদানি শাড়ি, পাঞ্জাবি, স্মার্টওয়াচ বা যেকোনো পণ্য খুঁজুন...'
                      : 'Search Jamdani saree, Panjabi, smartwatch, skincare...'
                  }
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#1B1619]/15 bg-[#FAF8F9] text-sm focus:outline-none focus:bg-white focus:border-[#D94F86]"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort products"
                  className="rounded-xl border border-[#1B1619]/15 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#1B1619] focus:outline-none focus:border-[#D94F86]"
                >
                  <option value="popular">{lang === 'bn' ? 'জনপ্রিয়' : 'Popular'}</option>
                  <option value="newest">{lang === 'bn' ? 'সর্বশেষ' : 'Newest'}</option>
                  <option value="price_asc">{lang === 'bn' ? 'কম থেকে বেশি দাম' : 'Price: Low to High'}</option>
                  <option value="price_desc">{lang === 'bn' ? 'বেশি থেকে কম দাম' : 'Price: High to Low'}</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-[#1B1619] text-white'
                    : 'bg-[#FAF8F9] text-[#1B1619]/75 hover:text-[#1B1619] border border-[#1B1619]/10'
                }`}
              >
                {lang === 'bn' ? 'সব ক্যাটাগরি' : 'All Categories'}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => setSelectedCategory(cat.slug)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat.slug
                      ? 'bg-[#D94F86] text-white'
                      : 'bg-[#FAF8F9] text-[#1B1619]/75 hover:text-[#1B1619] border border-[#1B1619]/10'
                  }`}
                >
                  {lang === 'bn' ? cat.name_bn : cat.name_en}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Main Curated Catalog Grid */}
        <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1B1619]/10 pb-4">
            <div>
              <h2 className="text-2xl font-bold text-[#1B1619]">
                {lang === 'bn' ? 'কিউরেটেড পণ্য সংগ্রহ' : 'Curated Marketplace Collection'}
              </h2>
              <p className="text-xs text-[#1B1619]/60 mt-0.5">
                {lang === 'bn'
                  ? `সারা বাংলাদেশে ক্যাশ অন ডেলিভারি · ঢাকা ${formatBDT(settings.delivery_dhaka)} · ঢাকার বাইরে ${formatBDT(settings.delivery_outside_dhaka)}`
                  : `Nationwide Cash on Delivery · Dhaka ${formatBDT(settings.delivery_dhaka)} · Outside Dhaka ${formatBDT(settings.delivery_outside_dhaka)}`}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#FAF8F9] border border-[#1B1619]/10 rounded-xl overflow-x-auto no-scrollbar">
              {SECTION_FILTERS.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSection(sec.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedSection === sec.id
                      ? 'bg-white text-[#D94F86] shadow-xs'
                      : 'text-[#1B1619]/65 hover:text-[#1B1619]'
                  }`}
                >
                  {lang === 'bn' ? sec.labelBn : sec.labelEn}
                </button>
              ))}
            </div>
          </div>

          {loadingCatalog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[4/4.5] rounded-xl bg-[#FAF8F9] border border-[#1B1619]/8 animate-pulse"
                />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="p-12 text-center rounded-2xl bg-[#FAF8F9] border border-[#1B1619]/10 space-y-3">
              <p className="text-base font-bold text-[#1B1619]">
                {lang === 'bn' ? 'এই ফিল্টারে কোনো পণ্য পাওয়া যায়নি' : 'No matching products found'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setSelectedSection('all');
                  setSearchQuery('');
                }}
                className="px-4 py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] cursor-pointer"
              >
                {lang === 'bn' ? 'সব ফিল্টার রিসেট করুন' : 'Reset Filters'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  lang={lang}
                  isWishlisted={wishlistIds.includes(product.id)}
                  onOpen={(p) => openProduct(p)}
                  onAddToCart={(p) => handleAddToCart(p)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          )}
        </section>

        {/* Featured Brands & Customer Reviews */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-12 border-t border-[#1B1619]/10 mt-8">
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-[#1B1619]">
              {lang === 'bn' ? 'ফিচার্ড ব্র্যান্ড ও কারিগরি পার্টনার' : 'Featured Brands & Craft Houses'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {FEATURED_BRANDS.map((brand) => (
                <button
                  key={brand}
                  type="button"
                  onClick={() => {
                    setSearchQuery(brand);
                    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="p-4 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/8 text-xs font-semibold text-[#1B1619]/80 hover:border-[#D94F86] hover:text-[#D94F86] transition-colors text-center cursor-pointer"
                >
                  {brand}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-4">
              <h2 className="text-lg font-bold text-[#1B1619]">
                {lang === 'bn' ? 'ক্রেতাদের প্রকৃত মতামত' : 'Customer Reviews'}
              </h2>
              {recentReviews.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[#FAF8F9] border border-[#1B1619]/10 text-sm text-[#1B1619]/70">
                  {lang === 'bn'
                    ? 'পণ্য মেলা ভুয়া রিভিউ প্রদর্শন করে না। কোনো পণ্য পছন্দ করে প্রথম যাচাইকৃত রিভিউটি আপনিই দিন!'
                    : 'Ponnomela never displays synthetic reviews. Verified customer reviews appear here as shoppers share their feedback.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {recentReviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-4 rounded-xl border border-[#1B1619]/10 bg-white space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#1B1619]">{rev.author_name}</span>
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
                      <p className="text-xs text-[#1B1619]/80 leading-relaxed">{rev.comment}</p>
                      <p className="text-[11px] text-[#D94F86] font-medium truncate">
                        {lang === 'bn' ? rev.title_bn : rev.title_en}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Newsletter */}
            <div className="lg:col-span-5 p-6 rounded-2xl bg-[#FAF8F9] border border-[#1B1619]/10 space-y-3">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#D94F86]" />
                <h3 className="text-base font-bold text-[#1B1619]">
                  {lang === 'bn' ? 'নিউজলেটার ও উৎসব অফার' : 'Ponnomela Dispatch'}
                </h3>
              </div>
              <p className="text-xs text-[#1B1619]/65 leading-relaxed">
                {lang === 'bn'
                  ? 'নতুন জামদানি, লাইফস্টাইল কালেকশন ও বিশেষ কুপন অফার সবার আগে পেতে ইমেইল দিন।'
                  : 'Receive early access to seasonal collections, verified coupons, and Dhaka showcase drops.'}
              </p>
              <form onSubmit={handleNewsletterSubmit} className="flex gap-2">
                <input
                  required
                  type="email"
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="flex-1 rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#D94F86]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {lang === 'bn' ? 'সাবস্ক্রাইব' : 'Subscribe'}
                </button>
              </form>
              {newsletterMsg && <p className="text-xs text-emerald-700 font-medium">{newsletterMsg}</p>}
            </div>
          </div>
        </section>

        {/* Contact Us Section with Dual WhatsApp Order Options */}
        <section
          id="contact"
          className="max-w-7xl mx-auto px-4 sm:px-6 py-10 border-t border-[#1B1619]/10"
        >
          <div className="rounded-2xl bg-[#FAF8F9] border border-[#D4AF37]/30 p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 space-y-2">
              <p className="text-xs font-semibold tracking-wide text-[#D94F86]">
                {lang === 'bn' ? 'যোগাযোগ করুন · কাস্টমার কেয়ার' : 'Contact Us · Direct Support'}
              </p>
              <h2 className="text-2xl font-bold text-[#1B1619]">
                {lang === 'bn' ? 'সরাসরি WhatsApp-এ অর্ডার করুন' : 'Order & Support via WhatsApp'}
              </h2>
              <p className="text-xs sm:text-sm text-[#1B1619]/70 leading-relaxed">
                {lang === 'bn'
                  ? 'পণ্য মেলা (Ponnomela) — আপনার পছন্দ, আমাদের আয়োজন! যেকোনো পণ্য অর্ডার করতে বা তথ্যের জন্য নিচের দুটি হোয়াটসঅ্যাপ নম্বরের যেকোনো একটিতে ক্লিক করুন।'
                  : 'Ponnomela — আপনার পছন্দ, আমাদের আয়োজন! Choose either official WhatsApp number below to place an order or ask about any product.'}
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {waOptions.map((opt) => (
                <a
                  key={opt.id}
                  href={buildWhatsAppUrl(opt.digits, homepageWaMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 rounded-xl bg-white border border-[#1B1619]/12 hover:border-[#D94F86] shadow-xs transition-all flex flex-col justify-between gap-3 group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[#D94F86]">
                      <MessageCircle className="w-4 h-4 text-emerald-600" />
                      <span>{lang === 'bn' ? opt.labelBn : opt.labelEn}</span>
                    </span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#FDF2F6] text-[#D94F86]">
                      WhatsApp
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-base font-bold text-[#1B1619] inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{opt.display}</span>
                    </span>
                    <span className="text-xs font-semibold text-emerald-700 group-hover:underline">
                      WhatsApp-এ অর্ডার করুন →
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Luxury Dark Charcoal Footer */}
      <footer className="bg-[#1B1619] text-white mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-4 gap-8 text-xs">
          <div className="md:col-span-2 space-y-3">
            <div className="text-xl font-bold">
              <span className="text-[#D94F86]">পণ্য মেলা</span>
              <span className="text-[#D4AF37] mx-1.5">·</span>
              <span className="font-display italic">Ponnomela</span>
            </div>
            <p className="text-white/70 max-w-md leading-relaxed">
              আপনার পছন্দ, আমাদের আয়োজন! — Bangladesh’s curated pink-and-gold marketplace founded by{' '}
              <strong className="text-white">Sharaf Hasan</strong>. Nationwide Cash on Delivery across all 8 Divisions.
            </p>
            <div className="flex items-center gap-3 text-white/60 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>COD Active</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>bKash / Nagad / SSLCommerz Architecture Ready</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="font-bold text-white">
              {lang === 'bn' ? 'গ্রাহক সেবা' : 'Customer Care'}
            </p>
            <ul className="space-y-2 text-white/70">
              <li>
                <button type="button" onClick={() => setTrackOpen(true)} className="hover:text-[#D94F86] cursor-pointer">
                  {lang === 'bn' ? 'অর্ডার ট্র্যাকিং' : 'Track Order'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setAccountOpen(true)} className="hover:text-[#D94F86] cursor-pointer">
                  {lang === 'bn' ? 'আমার অ্যাকাউন্ট' : 'My Account & Wishlist'}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setAssistantOpen(true)} className="hover:text-[#D94F86] cursor-pointer">
                  {lang === 'bn' ? 'স্মার্ট প্রোডাক্ট ফাইন্ডার' : 'Smart Product Finder'}
                </button>
              </li>
              <li>
                <a href="#contact" className="hover:text-[#D94F86]">
                  {lang === 'bn' ? 'যোগাযোগ করুন' : 'Contact Us'}
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="font-bold text-white">
              {lang === 'bn' ? 'WhatsApp অর্ডার ও পরিচালনা' : 'WhatsApp & Marketplace'}
            </p>
            <ul className="space-y-2 text-white/70">
              {waOptions.map((opt) => (
                <li key={opt.id}>
                  <a
                    href={buildWhatsAppUrl(opt.digits, homepageWaMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-emerald-400 inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      {lang === 'bn' ? opt.labelBn : opt.labelEn}:{' '}
                      <span className="font-mono text-white">{opt.display}</span>
                    </span>
                  </a>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={openAdminPortal}
                  className="hover:text-[#D94F86] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{lang === 'bn' ? 'অ্যাডমিন পোর্টাল' : 'Admin Portal'}</span>
                </button>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 px-4 sm:px-6 py-4 text-center text-[11px] text-white/50">
          © {new Date().getFullYear()} Ponnomela — পণ্য মেলা · Founded by Sharaf Hasan · Bangladesh
        </div>
      </footer>

      {/* Floating WhatsApp Support & Dual Order Menu */}
      <div className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 flex flex-col items-end gap-2">
        {waFloatingOpen && (
          <div className="w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-white border border-[#1B1619]/15 shadow-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#1B1619]">WhatsApp-এ অর্ডার করুন</p>
                <p className="text-[11px] text-[#1B1619]/60">
                  {lang === 'bn' ? 'যেকোনো নম্বর বেছে নিন' : 'Choose either number'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWaFloatingOpen(false)}
                aria-label="Close WhatsApp menu"
                className="w-6 h-6 rounded-full hover:bg-[#FAF8F9] flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2">
              {waOptions.map((opt) => (
                <a
                  key={opt.id}
                  href={buildWhatsAppUrl(opt.digits, homepageWaMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaFloatingOpen(false)}
                  className="w-full px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-600/25 hover:bg-emerald-600 hover:text-white text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2 transition-colors group"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="w-4 h-4 text-emerald-600 group-hover:text-white shrink-0" />
                    <span>{lang === 'bn' ? opt.labelBn : opt.labelEn}</span>
                  </span>
                  <span className="font-mono text-[11px]">{opt.display}</span>
                </a>
              ))}
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setWaFloatingOpen((v) => !v)}
          aria-label="WhatsApp-এ অর্ডার করুন"
          className="h-12 px-4 rounded-full bg-emerald-600 text-white shadow-lg hover:bg-emerald-700 flex items-center gap-2 transition-transform hover:scale-105 cursor-pointer"
        >
          <MessageCircle className="w-5 h-5" />
          <span className="text-xs font-semibold hidden sm:inline">WhatsApp-এ অর্ডার করুন</span>
        </button>
      </div>

      {/* Homepage Quick WhatsApp Order Chooser Modal */}
      {waModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#1B1619]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="WhatsApp-এ অর্ডার করুন"
        >
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden border border-[#1B1619]/10">
            <div className="px-6 py-4 bg-[#1B1619] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold">WhatsApp-এ অর্ডার করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                aria-label="Close WhatsApp order modal"
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-[#1B1619]/75 leading-relaxed">
                {cart.length > 0
                  ? lang === 'bn'
                    ? `আপনার ব্যাগে ${totalCartCount}টি পণ্য রয়েছে। যেকোনো নম্বরে ক্লিক করলেই পণ্যের নাম ও পরিমাণসহ WhatsApp মেসেজ তৈরি হয়ে যাবে:`
                    : `Your bag has ${totalCartCount} item(s). Tap either number below to open WhatsApp with your items and quantities pre-filled:`
                  : lang === 'bn'
                    ? 'পণ্য মেলা (Ponnomela)-এ সরাসরি অর্ডার করতে নিচের দুটি WhatsApp নম্বরের যেকোনো একটি বেছে নিন:'
                    : 'Choose either official Ponnomela WhatsApp order line below:'}
              </p>
              <div className="space-y-2.5">
                {waOptions.map((opt) => (
                  <a
                    key={opt.id}
                    href={buildWhatsAppUrl(opt.digits, homepageWaMessage)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setWaModalOpen(false)}
                    className="w-full px-4 py-3.5 rounded-xl bg-emerald-50 border border-emerald-600/30 hover:bg-emerald-600 hover:text-white text-sm font-semibold text-emerald-950 flex items-center justify-between gap-3 transition-colors group"
                  >
                    <span className="inline-flex items-center gap-2">
                      <MessageCircle className="w-4 h-4 text-emerald-600 group-hover:text-white shrink-0" />
                      <span>{lang === 'bn' ? opt.labelBn : opt.labelEn}</span>
                    </span>
                    <span className="font-mono">{opt.display}</span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] px-4 py-2.5 rounded-xl bg-[#1B1619] text-white text-xs font-medium shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* Modals & Drawers */}
      <ProductDetailModal
        product={activeProduct}
        lang={lang}
        user={user}
        settings={settings}
        wishlistIds={wishlistIds}
        onClose={closeProduct}
        onSelectProduct={openProduct}
        onAddToCart={handleAddToCart}
        onBuyNow={handleBuyNow}
        onToggleWishlist={handleToggleWishlist}
        onOpenAuth={() => {
          closeProduct();
          setAccountOpen(true);
        }}
        onNotify={showToast}
      />

      <CartDrawer
        isOpen={cartOpen}
        items={cart}
        lang={lang}
        settings={settings}
        appliedCoupon={appliedCoupon}
        onApplyCoupon={setAppliedCoupon}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(idx, delta) => {
          setCart((prev) =>
            prev
              .map((item, i) =>
                i === idx
                  ? { ...item, quantity: Math.min(item.product.stock, item.quantity + delta) }
                  : item
              )
              .filter((item) => item.quantity > 0)
          );
        }}
        onRemoveItem={(idx) => setCart((prev) => prev.filter((_, i) => i !== idx))}
        onCheckout={() => {
          setCartOpen(false);
          setCheckoutOpen(true);
        }}
      />

      <CheckoutModal
        isOpen={checkoutOpen}
        items={cart}
        lang={lang}
        user={user}
        settings={settings}
        appliedCoupon={appliedCoupon}
        onClose={() => setCheckoutOpen(false)}
        onOrderSuccess={handleOrderSuccess}
      />

      <TrackOrderModal
        isOpen={trackOpen}
        lang={lang}
        initialOrderId={trackInitialId}
        onClose={() => setTrackOpen(false)}
        onOrderCancelled={() => loadProducts()}
      />

      <AccountModal
        isOpen={accountOpen}
        lang={lang}
        user={user}
        onClose={() => setAccountOpen(false)}
        onAuthChange={setUser}
        onOpenProduct={(p) => openProduct(p)}
        onTrackOrder={(orderId) => {
          setTrackInitialId(orderId);
          setTrackOpen(true);
        }}
        onReorderItems={handleReorderItems}
        onOrderCancelled={() => loadProducts()}
      />

      <ShoppingAssistantModal
        isOpen={assistantOpen}
        lang={lang}
        products={products}
        onClose={() => setAssistantOpen(false)}
        onSelectProduct={(p) => openProduct(p)}
      />
    </div>
  );
}
