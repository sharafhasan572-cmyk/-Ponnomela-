import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Download,
  Edit3,
  ExternalLink,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Package,
  Search,
  Settings as SettingsIcon,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  Banner,
  Category,
  Coupon,
  Order,
  OrderStatus,
  Product,
  ProductSectionTag,
  StoreSettings,
  User,
} from '../types';
import { apiFetch, formatBDT, setAuthToken } from '../utils/api';
import { SafeImage } from './SafeImage';

interface AdminDashboardProps {
  user: User;
  onExitToStore: () => void;
  onSignedOut: () => void;
  onDataChanged: () => void;
}

type AdminTab = 'overview' | 'products' | 'orders' | 'catalog' | 'customers' | 'settings';

const TAB_LABELS: Record<AdminTab, string> = {
  overview: 'Analytics & Reports',
  products: 'Products & Inventory',
  orders: 'Orders',
  catalog: 'Categories & Banners',
  customers: 'Customers',
  settings: 'Settings & Security',
};

const ORDER_STATUSES: OrderStatus[] = [
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

export function AdminDashboard({
  user,
  onExitToStore,
  onSignedOut,
  onDataChanged,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    whatsapp_number: '8801923191973',
    whatsapp_number_2: '8801921379332',
    delivery_dhaka: 60,
    delivery_outside_dhaka: 120,
    free_delivery_threshold: 2500,
    public_vendor_registration_enabled: false,
    default_vendor_commission: 10,
  });

  // Product Editor state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [pTitleBn, setPTitleBn] = useState('');
  const [pTitleEn, setPTitleEn] = useState('');
  const [pDescBn, setPDescBn] = useState('');
  const [pDescEn, setPDescEn] = useState('');
  const [pCategory, setPCategory] = useState('womens-fashion');
  const [pBrand, setPBrand] = useState('Ponnomela Studio');
  const [pPrice, setPPrice] = useState('');
  const [pDiscount, setPDiscount] = useState('');
  const [pStock, setPStock] = useState('20');
  const [pSizes, setPSizes] = useState('M, L, XL');
  const [pColors, setPColors] = useState('Rose Pink, Gold');
  const [pImages, setPImages] = useState<string[]>([]);
  const [pImageUrlInput, setPImageUrlInput] = useState('');
  const [pSection, setPSection] = useState<ProductSectionTag>('new_arrival');
  const [productMsg, setProductMsg] = useState('');

  // Inventory search & inline stock edits
  const [inventorySearch, setInventorySearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [stockDrafts, setStockDrafts] = useState<Record<number, string>>({});
  const [inventoryMsg, setInventoryMsg] = useState('');

  // Optional AI text copywriter inside Admin Product Editor
  const [aiBrief, setAiBrief] = useState('');
  const [aiCopyBusy, setAiCopyBusy] = useState(false);

  // Category / Banner / Coupon inputs
  const [newCatEn, setNewCatEn] = useState('');
  const [newCatBn, setNewCatBn] = useState('');
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editCatEn, setEditCatEn] = useState('');
  const [editCatBn, setEditCatBn] = useState('');
  const [editCatSort, setEditCatSort] = useState('10');
  const [catMsg, setCatMsg] = useState('');
  const [newBannerBn, setNewBannerBn] = useState('');
  const [newBannerEn, setNewBannerEn] = useState('');
  const [newBannerImg, setNewBannerImg] = useState('');
  const [newBannerCat, setNewBannerCat] = useState('all');
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponVal, setNewCouponVal] = useState('10');
  const [newCouponMin, setNewCouponMin] = useState('1000');

  // Orders filter & search
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderMsg, setOrderMsg] = useState('');

  // Customers search & order inspection
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);
  const [customerOrdersBusy, setCustomerOrdersBusy] = useState(false);

  // Settings & Password change
  const [settingsMsg, setSettingsMsg] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState('');
  const [passwordErr, setPasswordErr] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  const loadAllAdminData = async () => {
    try {
      const [ov, pr, or, ca, ba, co, cu, se, st] = await Promise.all([
        apiFetch('/api/admin/overview'),
        apiFetch<{ products: Product[] }>('/api/admin/products'),
        apiFetch<{ orders: Order[] }>('/api/admin/orders'),
        apiFetch<{ categories: Category[] }>('/api/admin/categories'),
        apiFetch<{ banners: Banner[] }>('/api/admin/banners'),
        apiFetch<{ coupons: Coupon[] }>('/api/admin/coupons'),
        apiFetch<{ customers: any[] }>('/api/admin/customers'),
        apiFetch<{ settings: StoreSettings }>('/api/admin/settings'),
        apiFetch<{ envPasscodeConfigured: boolean }>('/api/admin/status'),
      ]);
      setOverview(ov);
      const prodList = pr.products || [];
      setProducts(prodList);
      setStockDrafts(
        Object.fromEntries(prodList.map((p) => [p.id, String(p.stock)]))
      );
      setOrders(or.orders || []);
      setCategories(ca.categories || []);
      setBanners(ba.banners || []);
      setCoupons(co.coupons || []);
      setCustomers(cu.customers || []);
      setSettings(se.settings);
      setEnvPasscodeConfigured(Boolean(st.envPasscodeConfigured));
    } catch {
      // handled on auth state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      loadAllAdminData();
    }
  }, [user?.role]);

  const filteredProducts = useMemo(() => {
    const q = inventorySearch.trim().toLowerCase();
    return products.filter((p) => {
      if (lowStockOnly && p.stock > 10) return false;
      if (!q) return true;
      return (
        p.title_en.toLowerCase().includes(q) ||
        p.title_bn.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category_slug.toLowerCase().includes(q)
      );
    });
  }, [products, inventorySearch, lowStockOnly]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.mobile.toLowerCase().includes(q) ||
        o.district.toLowerCase().includes(q)
      );
    });
  }, [orders, orderStatusFilter, orderSearch]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  if (user?.role !== 'admin') {
    return null;
  }

  const resetProductForm = () => {
    setEditingId(null);
    setPTitleBn('');
    setPTitleEn('');
    setPDescBn('');
    setPDescEn('');
    setPCategory(categories[0]?.slug || 'womens-fashion');
    setPBrand('Ponnomela Studio');
    setPPrice('');
    setPDiscount('');
    setPStock('20');
    setPSizes('');
    setPColors('');
    setPImages([]);
    setPSection('new_arrival');
    setProductMsg('');
  };

  const startEditProduct = (p: Product) => {
    setEditingId(p.id);
    setPTitleBn(p.title_bn);
    setPTitleEn(p.title_en);
    setPDescBn(p.description_bn);
    setPDescEn(p.description_en);
    setPCategory(p.category_slug);
    setPBrand(p.brand);
    setPPrice(String(p.regular_price));
    setPDiscount(p.discount_price ? String(p.discount_price) : '');
    setPStock(String(p.stock));
    setPSizes(p.sizes.join(', '));
    setPColors(p.colors.join(', '));
    setPImages(p.images);
    setPSection(p.section_tag);
    setProductMsg('');
  };

  const handleFileUpload = (file: File, onUploaded: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiFetch<{ url: string }>('/api/admin/upload', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result }),
        });
        onUploaded(res.url);
      } catch (err: any) {
        setProductMsg(err.message);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setProductMsg('');
    const payload = {
      title_bn: pTitleBn,
      title_en: pTitleEn,
      description_bn: pDescBn,
      description_en: pDescEn,
      category_slug: pCategory,
      brand: pBrand,
      regular_price: Number(pPrice),
      discount_price: pDiscount ? Number(pDiscount) : null,
      stock: Number(pStock),
      sizes: pSizes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      colors: pColors
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      images: pImages,
      section_tag: pSection,
      is_demo: false,
    };

    try {
      if (editingId) {
        await apiFetch(`/api/admin/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setProductMsg('Product updated successfully.');
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        resetProductForm();
        setProductMsg('New product published to storefront.');
      }
      await loadAllAdminData();
      onDataChanged();
    } catch (err: any) {
      setProductMsg(err.message);
    }
  };

  const handleQuickStockSave = async (productId: number) => {
    setInventoryMsg('');
    const nextStock = Number(stockDrafts[productId]);
    if (!Number.isFinite(nextStock) || nextStock < 0) {
      setInventoryMsg('Stock must be a valid non-negative number.');
      return;
    }
    try {
      const res = await apiFetch<{ product: Product }>(`/api/admin/products/${productId}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ stock: Math.floor(nextStock) }),
      });
      setInventoryMsg(`Updated "${res.product.title_en}" stock to ${res.product.stock} units.`);
      await loadAllAdminData();
      onDataChanged();
    } catch (err: any) {
      setInventoryMsg(err.message || 'Unable to update stock.');
    }
  };

  const handleDeleteProduct = async (id: number) => {
    await apiFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
    await loadAllAdminData();
    onDataChanged();
  };

  const handleAiCopywrite = async () => {
    if (!aiBrief.trim()) return;
    setAiCopyBusy(true);
    setProductMsg('');
    try {
      const cat = categories.find((c) => c.slug === pCategory)?.name_en || pCategory;
      const res = await apiFetch<{
        title_bn: string;
        title_en: string;
        description_bn: string;
        description_en: string;
        brand: string;
      }>('/api/admin/ai/copywrite', {
        method: 'POST',
        body: JSON.stringify({ brief: aiBrief, categoryName: cat }),
      });
      setPTitleBn(res.title_bn);
      setPTitleEn(res.title_en);
      setPDescBn(res.description_bn);
      setPDescEn(res.description_en);
      if (res.brand) setPBrand(res.brand);
    } catch (err: any) {
      setProductMsg(err.message);
    } finally {
      setAiCopyBusy(false);
    }
  };

  const handleOrderStatusChange = async (orderId: string, status: OrderStatus) => {
    setOrderMsg('');
    try {
      const res = await apiFetch<{ order: Order; stockAdjusted: number }>(
        `/api/admin/orders/${orderId}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }
      );
      if (res.stockAdjusted > 0) {
        setOrderMsg(
          `Order ${orderId} marked as ${status}. Restored ${res.stockAdjusted} unit(s) back to product stock.`
        );
      } else if (res.stockAdjusted < 0) {
        setOrderMsg(
          `Order ${orderId} reactivated to ${status}. Reserved ${Math.abs(res.stockAdjusted)} unit(s) from product stock.`
        );
      } else {
        setOrderMsg(`Order ${orderId} status updated to ${status}.`);
      }
      await loadAllAdminData();
      onDataChanged();
    } catch (err: any) {
      setOrderMsg(err.message || 'Unable to update order status.');
    }
  };

  const handleInspectCustomerOrders = async (customerId: number) => {
    if (selectedCustomerId === customerId) {
      setSelectedCustomerId(null);
      setCustomerOrders([]);
      return;
    }
    setSelectedCustomerId(customerId);
    setCustomerOrdersBusy(true);
    try {
      const res = await apiFetch<{ orders: Order[] }>(`/api/admin/customers/${customerId}/orders`);
      setCustomerOrders(res.orders || []);
    } catch {
      setCustomerOrders([]);
    } finally {
      setCustomerOrdersBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsMsg('');
    try {
      const res = await apiFetch<{ settings: StoreSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      setSettingsMsg('Store settings saved.');
      onDataChanged();
    } catch (err: any) {
      setSettingsMsg(err.message);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg('');
    setPasswordErr('');
    if (newPassword !== confirmNewPassword) {
      setPasswordErr('New password and confirmation do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordMsg(res.message);
    } catch (err: any) {
      setPasswordErr(err.message || 'Unable to change password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = 'Order ID,Date,Customer,Mobile,Division,District,Status,Total BDT\n';
    const rows = orders
      .map(
        (o) =>
          `"${o.id}","${o.created_at}","${o.customer_name.replace(/"/g, '""')}","${o.mobile}","${o.division}","${o.district}","${o.status}",${o.total_amount}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ponnomela-sales-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F9] text-[#1B1619] flex flex-col">
      {/* Top Admin Header Bar */}
      <header className="h-16 px-4 sm:px-6 bg-[#1B1619] text-white flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <Lock className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
            <span className="font-bold whitespace-nowrap">Ponnomela Admin</span>
            <span className="text-white/40 hidden sm:inline">/</span>
            <span className="text-white/80 truncate hidden sm:inline">{TAB_LABELS[tab]}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span className="hidden md:inline text-xs text-white/75 truncate max-w-[200px]">
            {user.full_name}
          </span>
          <button
            type="button"
            onClick={onExitToStore}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Storefront</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await apiFetch('/api/auth/logout', { method: 'POST' });
              } catch {
                // ignore
              }
              setAuthToken(null);
              onSignedOut();
            }}
            className="px-3 py-1.5 rounded-lg bg-[#D94F86] hover:bg-[#B83A6D] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Protected Workspace */}
      <div className="flex-1 flex flex-col md:flex-row">
        {/* Sidebar Navigation */}
        <aside className="md:w-60 bg-white border-b md:border-b-0 md:border-r border-[#1B1619]/10 p-3 flex md:flex-col gap-1.5 overflow-x-auto shrink-0">
          {[
            { id: 'overview', label: 'Analytics & Reports', icon: BarChart3 },
            { id: 'products', label: 'Products & Inventory', icon: Package },
            { id: 'orders', label: 'Orders', icon: ShoppingCart },
            { id: 'catalog', label: 'Categories & Banners', icon: Layers },
            { id: 'customers', label: 'Customers', icon: Users },
            { id: 'settings', label: 'Settings & Security', icon: SettingsIcon },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as AdminTab)}
                className={`px-3.5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  tab === item.id
                    ? 'bg-[#D94F86] text-white'
                    : 'text-[#1B1619]/75 hover:bg-[#FAF8F9] hover:text-[#1B1619]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </aside>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-24 rounded-xl bg-white border border-[#1B1619]/10 animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {tab === 'overview' && overview && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="text-xl font-bold text-[#1B1619]">Marketplace Overview</h1>
                      <p className="text-xs text-[#1B1619]/60">
                        Live sales, inventory health, and Bangladesh order metrics
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="px-4 py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Export Sales CSV</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                    {[
                      { label: 'Total Revenue', val: formatBDT(overview.metrics.totalRevenue) },
                      { label: 'Total Orders', val: String(overview.metrics.totalOrders) },
                      { label: 'Pending Orders', val: String(overview.metrics.pendingOrders) },
                      { label: 'Active Products', val: String(overview.metrics.totalProducts) },
                      { label: 'Customers', val: String(overview.metrics.totalCustomers) },
                    ].map((kpi) => (
                      <div key={kpi.label} className="p-4 rounded-xl bg-white border border-[#1B1619]/10">
                        <p className="text-xs text-[#1B1619]/60">{kpi.label}</p>
                        <p className="text-xl font-bold text-[#1B1619] mt-1 tabular-nums">{kpi.val}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-3">
                      <h2 className="text-sm font-bold text-[#1B1619]">Orders by Status</h2>
                      {overview.statusBreakdown.length === 0 ? (
                        <p className="text-xs text-[#1B1619]/55">No orders placed yet.</p>
                      ) : (
                        <div className="space-y-2 text-xs">
                          {overview.statusBreakdown.map((s: any) => (
                            <div key={s.status} className="flex justify-between py-1.5 border-b border-[#1B1619]/8">
                              <span className="font-medium">{s.status}</span>
                              <span className="tabular-nums">
                                {s.count} orders · {formatBDT(s.revenue)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-3">
                      <h2 className="text-sm font-bold text-[#1B1619]">Low Stock Alert (≤ 10 units)</h2>
                      {overview.lowStock.length === 0 ? (
                        <p className="text-xs text-[#1B1619]/55">All products have healthy stock.</p>
                      ) : (
                        <div className="space-y-2 text-xs">
                          {overview.lowStock.map((ls: any) => (
                            <div key={ls.id} className="flex justify-between py-1.5 border-b border-[#1B1619]/8">
                              <span className="truncate pr-2">{ls.title_en}</span>
                              <span className="font-mono font-semibold text-[#D94F86] tabular-nums shrink-0">
                                {ls.stock} left
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'products' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {/* Product Form + AI Copywriter */}
                  <div className="xl:col-span-5 space-y-5">
                    <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold text-[#1B1619]">
                          {editingId ? 'Edit Product' : 'Add New Product'}
                        </h2>
                        {editingId && (
                          <button
                            type="button"
                            onClick={resetProductForm}
                            className="text-xs text-[#D94F86] underline cursor-pointer"
                          >
                            Cancel Edit
                          </button>
                        )}
                      </div>

                      <div className="p-3 rounded-lg bg-[#FAF8F9] border border-[#1B1619]/10 space-y-2">
                        <label className="text-xs font-semibold text-[#1B1619] flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#D94F86]" />
                          <span>Gemini Bilingual Product Writer</span>
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={aiBrief}
                            onChange={(e) => setAiBrief(e.target.value)}
                            placeholder="Brief note (e.g. Tangail cotton saree in rose pink)..."
                            className="flex-1 rounded-lg border border-[#1B1619]/15 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={aiCopyBusy}
                            onClick={handleAiCopywrite}
                            className="px-3 py-1.5 rounded-lg bg-[#1B1619] text-white text-xs font-medium hover:bg-[#D94F86] cursor-pointer whitespace-nowrap"
                          >
                            {aiCopyBusy ? '...' : 'Draft Copy'}
                          </button>
                        </div>
                      </div>

                      <form onSubmit={handleSaveProduct} className="space-y-3">
                        <input
                          required
                          placeholder="Bengali Title (বাংলা নাম) *"
                          value={pTitleBn}
                          onChange={(e) => setPTitleBn(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                        />
                        <input
                          required
                          placeholder="English Title *"
                          value={pTitleEn}
                          onChange={(e) => setPTitleEn(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                        />
                        <textarea
                          rows={2}
                          placeholder="Bengali Description"
                          value={pDescBn}
                          onChange={(e) => setPDescBn(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                        />
                        <textarea
                          rows={2}
                          placeholder="English Description"
                          value={pDescEn}
                          onChange={(e) => setPDescEn(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                        />
                        <div className="grid grid-cols-2 gap-2.5">
                          <select
                            value={pCategory}
                            onChange={(e) => setPCategory(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                          >
                            {categories.map((c) => (
                              <option key={c.slug} value={c.slug}>
                                {c.name_en}
                              </option>
                            ))}
                          </select>
                          <select
                            value={pSection}
                            onChange={(e) => setPSection(e.target.value as ProductSectionTag)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                          >
                            <option value="flash_deal">Flash Deals</option>
                            <option value="trending">Trending</option>
                            <option value="best_seller">Best Selling</option>
                            <option value="new_arrival">New Arrivals</option>
                            <option value="recommended">Recommended</option>
                          </select>
                          <input
                            placeholder="Brand"
                            value={pBrand}
                            onChange={(e) => setPBrand(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                          />
                          <input
                            required
                            type="number"
                            min={0}
                            placeholder="Stock Qty *"
                            value={pStock}
                            onChange={(e) => setPStock(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs font-mono"
                          />
                          <input
                            required
                            type="number"
                            min={1}
                            placeholder="Regular Price (৳) *"
                            value={pPrice}
                            onChange={(e) => setPPrice(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs font-mono"
                          />
                          <input
                            type="number"
                            min={0}
                            placeholder="Discount Price (৳)"
                            value={pDiscount}
                            onChange={(e) => setPDiscount(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs font-mono"
                          />
                          <input
                            placeholder="Sizes (comma separated)"
                            value={pSizes}
                            onChange={(e) => setPSizes(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                          />
                          <input
                            placeholder="Colors (comma separated)"
                            value={pColors}
                            onChange={(e) => setPColors(e.target.value)}
                            className="rounded-lg border border-[#1B1619]/15 bg-white px-3 py-2 text-xs"
                          />
                        </div>

                        <div className="space-y-2 pt-1">
                          <label className="block text-xs font-semibold text-[#1B1619]">
                            Product Photos ({pImages.length})
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <label className="px-3 py-2 rounded-lg bg-[#FAF8F9] border border-[#1B1619]/15 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-[#D94F86]">
                              <Upload className="w-3.5 h-3.5" />
                              <span>Upload File</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleFileUpload(f, (url) => setPImages((prev) => [...prev, url]));
                                }}
                              />
                            </label>
                            <div className="flex-1 flex gap-1.5 min-w-[180px]">
                              <input
                                type="text"
                                placeholder="Or paste image URL..."
                                value={pImageUrlInput}
                                onChange={(e) => setPImageUrlInput(e.target.value)}
                                className="flex-1 rounded-lg border border-[#1B1619]/15 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (pImageUrlInput.trim()) {
                                    setPImages((prev) => [...prev, pImageUrlInput.trim()]);
                                    setPImageUrlInput('');
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#1B1619] text-white text-xs cursor-pointer"
                              >
                                Add
                              </button>
                            </div>
                          </div>

                          {pImages.length > 0 && (
                            <div className="flex gap-2 flex-wrap pt-1">
                              {pImages.map((img, i) => (
                                <div key={i} className="relative w-14 h-14 rounded-lg overflow-hidden border border-[#1B1619]/15">
                                  <SafeImage src={img} alt="Preview" className="w-full h-full object-cover" />
                                  <button
                                    type="button"
                                    onClick={() => setPImages((prev) => prev.filter((_, idx) => idx !== i))}
                                    aria-label="Remove image"
                                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white text-[10px] flex items-center justify-center cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {productMsg && (
                          <p className="text-xs font-medium text-[#D94F86]">{productMsg}</p>
                        )}

                        <button
                          type="submit"
                          className="w-full py-2.5 rounded-lg bg-[#D94F86] text-white text-xs font-semibold hover:bg-[#B83A6D] cursor-pointer"
                        >
                          {editingId ? 'Save Product Changes' : 'Publish Product'}
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Product & Inventory List */}
                  <div className="xl:col-span-7 space-y-4">
                    <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-base font-bold text-[#1B1619]">
                          Catalog &amp; Inventory ({filteredProducts.length})
                        </h2>
                        <div className="flex items-center gap-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-[#1B1619]/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="search"
                              placeholder="Search products..."
                              value={inventorySearch}
                              onChange={(e) => setInventorySearch(e.target.value)}
                              className="pl-8 pr-3 py-1.5 rounded-lg border border-[#1B1619]/15 text-xs bg-[#FAF8F9] focus:bg-white focus:outline-none focus:border-[#D94F86]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setLowStockOnly((v) => !v)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                              lowStockOnly
                                ? 'bg-[#D94F86] text-white border-[#D94F86]'
                                : 'bg-[#FAF8F9] text-[#1B1619]/75 border-[#1B1619]/15'
                            }`}
                          >
                            Low Stock
                          </button>
                        </div>
                      </div>

                      {inventoryMsg && (
                        <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                          {inventoryMsg}
                        </p>
                      )}

                      {filteredProducts.length === 0 ? (
                        <p className="text-xs text-[#1B1619]/60 py-6 text-center">
                          No products match your filter.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredProducts.map((p) => (
                            <div
                              key={p.id}
                              className="p-3 rounded-xl border border-[#1B1619]/10 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className="w-14 h-12 rounded-lg overflow-hidden bg-[#FAF8F9] shrink-0">
                                  <SafeImage src={p.images[0]} alt={p.title_en} className="w-full h-full object-cover" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-[#1B1619] truncate">
                                    {p.title_en} {p.is_demo ? '· Demo' : ''}
                                  </p>
                                  <p className="text-xs text-[#1B1619]/60 tabular-nums">
                                    {formatBDT(p.discount_price ?? p.regular_price)} · {p.section_tag}
                                    {p.stock <= 10 && (
                                      <span className="text-[#D94F86] font-semibold"> · Low Stock</span>
                                    )}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={0}
                                    aria-label={`Stock for ${p.title_en}`}
                                    value={stockDrafts[p.id] ?? String(p.stock)}
                                    onChange={(e) =>
                                      setStockDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                                    }
                                    className="w-16 rounded-lg border border-[#1B1619]/15 px-2 py-1 text-xs font-mono text-center tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleQuickStockSave(p.id)}
                                    className="px-2.5 py-1 rounded-lg bg-[#FAF8F9] border border-[#1B1619]/15 hover:border-[#D94F86] text-[11px] font-semibold cursor-pointer"
                                  >
                                    Update
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => startEditProduct(p)}
                                  aria-label={`Edit ${p.title_en}`}
                                  className="p-2 rounded-lg hover:bg-[#FAF8F9] text-[#1B1619]/70 hover:text-[#D94F86] cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProduct(p.id)}
                                  aria-label={`Delete ${p.title_en}`}
                                  className="p-2 rounded-lg hover:bg-red-50 text-[#1B1619]/60 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'orders' && (
                <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-bold text-[#1B1619]">
                      Customer Orders ({filteredOrders.length})
                    </h2>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-[#1B1619]/45 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        placeholder="Search Order ID, name, mobile..."
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#1B1619]/15 text-xs bg-[#FAF8F9] focus:bg-white focus:outline-none focus:border-[#D94F86]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOrderStatusFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        orderStatusFilter === 'all' ? 'bg-[#1B1619] text-white' : 'bg-[#FAF8F9]'
                      }`}
                    >
                      All
                    </button>
                    {ORDER_STATUSES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          orderStatusFilter === st ? 'bg-[#D94F86] text-white' : 'bg-[#FAF8F9]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  {orderMsg && (
                    <div className="p-3 rounded-lg bg-[#FAF8F9] border border-[#1B1619]/10 text-xs font-medium text-[#1B1619]">
                      {orderMsg}
                    </div>
                  )}

                  {filteredOrders.length === 0 ? (
                    <div className="p-8 text-center rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 text-sm text-[#1B1619]/60">
                      No matching orders found. Customer orders placed via Checkout will appear here.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredOrders.map((o) => (
                        <div key={o.id} className="p-4 rounded-xl border border-[#1B1619]/10 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-mono font-semibold text-[#D94F86]">{o.id}</p>
                              <p className="text-sm font-bold text-[#1B1619]">
                                {o.customer_name} · <span className="font-mono">{o.mobile}</span>
                              </p>
                              <p className="text-xs text-[#1B1619]/65">
                                {o.address_line}, {o.upazila}, {o.district}, {o.division}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-base font-bold tabular-nums">{formatBDT(o.total_amount)}</span>
                              <select
                                value={o.status}
                                onChange={(e) => handleOrderStatusChange(o.id, e.target.value as OrderStatus)}
                                className="rounded-lg border border-[#1B1619]/20 px-3 py-1.5 text-xs font-semibold bg-white"
                              >
                                {ORDER_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          {o.items && (
                            <div className="text-xs text-[#1B1619]/70 bg-[#FAF8F9] rounded-lg p-2.5 space-y-1">
                              {o.items.map((it) => (
                                <div key={it.id} className="flex justify-between">
                                  <span>
                                    {it.product_title} × {it.quantity} ({it.selected_size || 'Std'})
                                  </span>
                                  <span className="tabular-nums font-medium">
                                    {formatBDT(it.unit_price * it.quantity)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'catalog' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Categories */}
                  <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                    <h2 className="text-sm font-bold text-[#1B1619]">Categories ({categories.length})</h2>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setCatMsg('');
                        try {
                          await apiFetch('/api/admin/categories', {
                            method: 'POST',
                            body: JSON.stringify({ name_en: newCatEn, name_bn: newCatBn }),
                          });
                          setNewCatEn('');
                          setNewCatBn('');
                          setCatMsg('Category added.');
                          await loadAllAdminData();
                          onDataChanged();
                        } catch (err: any) {
                          setCatMsg(err.message);
                        }
                      }}
                      className="space-y-2"
                    >
                      <input
                        required
                        placeholder="Category English Name"
                        value={newCatEn}
                        onChange={(e) => setNewCatEn(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs"
                      />
                      <input
                        required
                        placeholder="ক্যাটাগরি বাংলা নাম"
                        value={newCatBn}
                        onChange={(e) => setNewCatBn(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        className="w-full py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] cursor-pointer"
                      >
                        Add Category
                      </button>
                    </form>
                    {catMsg && <p className="text-xs font-medium text-[#D94F86]">{catMsg}</p>}
                    <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                      {categories.map((c) => (
                        <div key={c.id} className="py-2 border-b border-[#1B1619]/8 space-y-2">
                          {editingCatId === c.id ? (
                            <div className="space-y-1.5 bg-[#FAF8F9] p-2 rounded-lg">
                              <input
                                value={editCatEn}
                                onChange={(e) => setEditCatEn(e.target.value)}
                                placeholder="English Name"
                                className="w-full rounded border border-[#1B1619]/15 bg-white px-2 py-1 text-xs"
                              />
                              <input
                                value={editCatBn}
                                onChange={(e) => setEditCatBn(e.target.value)}
                                placeholder="বাংলা নাম"
                                className="w-full rounded border border-[#1B1619]/15 bg-white px-2 py-1 text-xs"
                              />
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  value={editCatSort}
                                  onChange={(e) => setEditCatSort(e.target.value)}
                                  aria-label="Sort order"
                                  className="w-20 rounded border border-[#1B1619]/15 bg-white px-2 py-1 text-xs font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setCatMsg('');
                                    try {
                                      await apiFetch(`/api/admin/categories/${c.id}`, {
                                        method: 'PUT',
                                        body: JSON.stringify({
                                          name_en: editCatEn,
                                          name_bn: editCatBn,
                                          sort_order: Number(editCatSort) || 10,
                                        }),
                                      });
                                      setEditingCatId(null);
                                      setCatMsg('Category updated.');
                                      await loadAllAdminData();
                                      onDataChanged();
                                    } catch (err: any) {
                                      setCatMsg(err.message);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#D94F86] text-white font-semibold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCatId(null)}
                                  className="px-2 py-1 rounded bg-white border border-[#1B1619]/15 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                {c.name_bn} / {c.name_en}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setCatMsg('');
                                    await apiFetch(`/api/admin/categories/${c.id}`, {
                                      method: 'PUT',
                                      body: JSON.stringify({ is_active: !c.is_active }),
                                    });
                                    await loadAllAdminData();
                                    onDataChanged();
                                  }}
                                  className={`text-[11px] font-semibold cursor-pointer ${
                                    c.is_active ? 'text-emerald-700' : 'text-[#1B1619]/40'
                                  }`}
                                >
                                  {c.is_active ? 'Active' : 'Hidden'}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Edit ${c.name_en}`}
                                  onClick={() => {
                                    setEditingCatId(c.id);
                                    setEditCatEn(c.name_en);
                                    setEditCatBn(c.name_bn);
                                    setEditCatSort(String(c.sort_order));
                                    setCatMsg('');
                                  }}
                                  className="p-1 rounded hover:bg-[#FAF8F9] text-[#1B1619]/70 hover:text-[#D94F86] cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${c.name_en}`}
                                  onClick={async () => {
                                    setCatMsg('');
                                    try {
                                      await apiFetch(`/api/admin/categories/${c.id}`, {
                                        method: 'DELETE',
                                      });
                                      setCatMsg(`Deleted "${c.name_en}".`);
                                      await loadAllAdminData();
                                      onDataChanged();
                                    } catch (err: any) {
                                      setCatMsg(err.message);
                                    }
                                  }}
                                  className="p-1 rounded hover:bg-red-50 text-[#1B1619]/55 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Homepage Banners */}
                  <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                    <h2 className="text-sm font-bold text-[#1B1619]">Homepage Banners ({banners.length})</h2>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await apiFetch('/api/admin/banners', {
                          method: 'POST',
                          body: JSON.stringify({
                            title_bn: newBannerBn,
                            title_en: newBannerEn,
                            image_url: newBannerImg,
                            target_category: newBannerCat,
                          }),
                        });
                        setNewBannerBn('');
                        setNewBannerEn('');
                        setNewBannerImg('');
                        await loadAllAdminData();
                        onDataChanged();
                      }}
                      className="space-y-2"
                    >
                      <input
                        required
                        placeholder="Banner Title (Bengali)"
                        value={newBannerBn}
                        onChange={(e) => setNewBannerBn(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs"
                      />
                      <input
                        required
                        placeholder="Banner Title (English)"
                        value={newBannerEn}
                        onChange={(e) => setNewBannerEn(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <input
                          required
                          placeholder="Banner Image URL"
                          value={newBannerImg}
                          onChange={(e) => setNewBannerImg(e.target.value)}
                          className="flex-1 rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs"
                        />
                        <label className="px-2.5 py-2 rounded-lg border border-[#1B1619]/15 text-xs cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleFileUpload(f, (url) => setNewBannerImg(url));
                            }}
                          />
                        </label>
                      </div>
                      <select
                        value={newBannerCat}
                        onChange={(e) => setNewBannerCat(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs bg-white"
                      >
                        <option value="all">All Categories</option>
                        {categories.map((c) => (
                          <option key={c.slug} value={c.slug}>{c.name_en}</option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="w-full py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] cursor-pointer"
                      >
                        Add Banner
                      </button>
                    </form>
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {banners.map((b) => (
                        <div key={b.id} className="p-2 rounded-lg bg-[#FAF8F9] flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium">{b.title_en}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/banners/${b.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ is_active: !b.is_active }),
                                });
                                await loadAllAdminData();
                                onDataChanged();
                              }}
                              className="underline cursor-pointer"
                            >
                              {b.is_active ? 'Active' : 'Off'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/banners/${b.id}`, { method: 'DELETE' });
                                await loadAllAdminData();
                                onDataChanged();
                              }}
                              className="text-red-600 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Coupons */}
                  <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                    <h2 className="text-sm font-bold text-[#1B1619]">Coupons ({coupons.length})</h2>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await apiFetch('/api/admin/coupons', {
                          method: 'POST',
                          body: JSON.stringify({
                            code: newCouponCode,
                            discount_type: 'percent',
                            discount_value: Number(newCouponVal),
                            min_order: Number(newCouponMin),
                          }),
                        });
                        setNewCouponCode('');
                        await loadAllAdminData();
                      }}
                      className="space-y-2"
                    >
                      <input
                        required
                        placeholder="Code (e.g. EID15)"
                        value={newCouponCode}
                        onChange={(e) => setNewCouponCode(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs uppercase font-mono"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          required
                          type="number"
                          placeholder="% Off"
                          value={newCouponVal}
                          onChange={(e) => setNewCouponVal(e.target.value)}
                          className="rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs font-mono"
                        />
                        <input
                          required
                          type="number"
                          placeholder="Min Order (৳)"
                          value={newCouponMin}
                          onChange={(e) => setNewCouponMin(e.target.value)}
                          className="rounded-lg border border-[#1B1619]/15 px-3 py-2 text-xs font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] cursor-pointer"
                      >
                        Create Coupon
                      </button>
                    </form>
                    <div className="space-y-1.5 text-xs">
                      {coupons.map((c) => (
                        <div key={c.id} className="flex items-center justify-between py-1.5 border-b border-[#1B1619]/8">
                          <span className="font-mono font-semibold">
                            {c.code} ({c.discount_value}
                            {c.discount_type === 'percent' ? '%' : '৳'})
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/coupons/${c.id}`, { method: 'PATCH' });
                              await loadAllAdminData();
                            }}
                            className={`font-semibold cursor-pointer ${
                              c.is_active ? 'text-emerald-700' : 'text-[#1B1619]/40'
                            }`}
                          >
                            {c.is_active ? 'Active' : 'Paused'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'customers' && (
                <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-base font-bold text-[#1B1619]">
                      Registered Customers ({filteredCustomers.length})
                    </h2>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-[#1B1619]/45 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        placeholder="Search name, email, phone..."
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#1B1619]/15 text-xs bg-[#FAF8F9] focus:bg-white focus:outline-none focus:border-[#D94F86]"
                      />
                    </div>
                  </div>

                  {filteredCustomers.length === 0 ? (
                    <p className="text-xs text-[#1B1619]/60 py-6 text-center">
                      No customer accounts match your search.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-[#1B1619]/10 rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#FAF8F9] border-b border-[#1B1619]/10">
                          <tr>
                            <th className="p-3 font-semibold">Name</th>
                            <th className="p-3 font-semibold">Email</th>
                            <th className="p-3 font-semibold">Phone</th>
                            <th className="p-3 font-semibold">Orders</th>
                            <th className="p-3 font-semibold">Total Spent</th>
                            <th className="p-3 font-semibold text-right">History</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredCustomers.map((c) => (
                            <tr key={c.id} className="border-b border-[#1B1619]/8">
                              <td className="p-3 font-medium">{c.full_name}</td>
                              <td className="p-3">{c.email}</td>
                              <td className="p-3 font-mono">{c.phone || '—'}</td>
                              <td className="p-3 tabular-nums">{c.order_count}</td>
                              <td className="p-3 tabular-nums font-semibold">{formatBDT(c.total_spent)}</td>
                              <td className="p-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleInspectCustomerOrders(c.id)}
                                  className="text-xs font-semibold text-[#D94F86] hover:underline cursor-pointer"
                                >
                                  {selectedCustomerId === c.id ? 'Hide Orders' : 'View Orders'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {selectedCustomerId !== null && (
                    <div className="p-4 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 space-y-2.5">
                      <h3 className="text-xs font-bold text-[#1B1619]">
                        Customer Order History
                      </h3>
                      {customerOrdersBusy ? (
                        <p className="text-xs text-[#1B1619]/60">Loading customer orders...</p>
                      ) : customerOrders.length === 0 ? (
                        <p className="text-xs text-[#1B1619]/60">This customer has not placed any orders yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {customerOrders.map((co) => (
                            <div key={co.id} className="p-3 rounded-lg bg-white border border-[#1B1619]/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-mono font-semibold text-[#D94F86]">{co.id}</span>
                                <span className="text-[#1B1619]/60 ml-2">
                                  {co.district}, {co.division}
                                </span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="font-semibold">{co.status}</span>
                                <span className="font-mono font-bold tabular-nums">{formatBDT(co.total_amount)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {tab === 'settings' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Store Delivery & WhatsApp Configuration */}
                  <form onSubmit={handleSaveSettings} className="lg:col-span-6 p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                    <h2 className="text-base font-bold text-[#1B1619]">
                      Store Delivery &amp; WhatsApp Configuration
                    </h2>
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1">
                          WhatsApp Order 1 (with country code, e.g. 8801923191973)
                        </label>
                        <input
                          type="text"
                          value={settings.whatsapp_number}
                          onChange={(e) => setSettings({ ...settings, whatsapp_number: e.target.value })}
                          placeholder="+8801923191973"
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">
                          WhatsApp Order 2 (with country code, e.g. 8801921379332)
                        </label>
                        <input
                          type="text"
                          value={settings.whatsapp_number_2 || ''}
                          onChange={(e) => setSettings({ ...settings, whatsapp_number_2: e.target.value })}
                          placeholder="+8801921379332"
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm font-mono"
                        />
                      </div>
                      {(settings.whatsapp_number || settings.whatsapp_number_2) && (
                        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                          {settings.whatsapp_number && (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                Order 1: <code className="font-mono">https://wa.me/{settings.whatsapp_number}</code>
                              </span>
                              <a
                                href={`https://wa.me/${settings.whatsapp_number}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold underline"
                              >
                                <span>Test Link 1</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                          {settings.whatsapp_number_2 && (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                Order 2: <code className="font-mono">https://wa.me/{settings.whatsapp_number_2}</code>
                              </span>
                              <a
                                href={`https://wa.me/${settings.whatsapp_number_2}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold underline"
                              >
                                <span>Test Link 2</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold mb-1">Dhaka Delivery (৳)</label>
                        <input
                          type="number"
                          min={0}
                          value={settings.delivery_dhaka}
                          onChange={(e) => setSettings({ ...settings, delivery_dhaka: Number(e.target.value) })}
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">Outside Dhaka (৳)</label>
                        <input
                          type="number"
                          min={0}
                          value={settings.delivery_outside_dhaka}
                          onChange={(e) =>
                            setSettings({ ...settings, delivery_outside_dhaka: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">Free Delivery Min (৳)</label>
                        <input
                          type="number"
                          min={0}
                          value={settings.free_delivery_threshold}
                          onChange={(e) =>
                            setSettings({ ...settings, free_delivery_threshold: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm font-mono"
                        />
                      </div>
                    </div>
                    {settingsMsg && <p className="text-xs text-emerald-700 font-medium">{settingsMsg}</p>}
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-lg bg-[#D94F86] text-white text-xs font-semibold hover:bg-[#B83A6D] cursor-pointer"
                    >
                      Save Store Settings
                    </button>
                  </form>

                  {/* Admin Password & Security */}
                  <div className="lg:col-span-6 space-y-6">
                    <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-4">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#D94F86]" />
                        <h2 className="text-base font-bold text-[#1B1619]">Admin Password &amp; Security</h2>
                      </div>

                      {envPasscodeConfigured ? (
                        <div className="p-3.5 rounded-lg bg-[#FAF8F9] border border-[#1B1619]/10 text-xs text-[#1B1619]/80 leading-relaxed space-y-1.5">
                          <p className="font-semibold text-[#1B1619]">Environment-Managed Credentials Active</p>
                          <p>
                            Admin authentication is enforced by the server&apos;s <code className="font-mono">ADMIN_PASSWORD</code> environment secret. Update <code className="font-mono">ADMIN_PASSWORD</code> in your deployment Secrets panel whenever you wish to rotate it.
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleChangeAdminPassword} className="space-y-3">
                          <p className="text-xs text-[#1B1619]/65">
                            Update your administrator password. Passwords are salted and hashed with scrypt on the server, and changing your password automatically revokes other active sessions.
                          </p>
                          <div>
                            <label className="block text-xs font-semibold mb-1">Current Password</label>
                            <input
                              required
                              type="password"
                              autoComplete="current-password"
                              value={currentPassword}
                              onChange={(e) => setCurrentPassword(e.target.value)}
                              className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold mb-1">
                              New Password (8+ chars, letters + numbers/symbols)
                            </label>
                            <input
                              required
                              minLength={8}
                              maxLength={128}
                              type="password"
                              autoComplete="new-password"
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold mb-1">Confirm New Password</label>
                            <input
                              required
                              minLength={8}
                              maxLength={128}
                              type="password"
                              autoComplete="new-password"
                              value={confirmNewPassword}
                              onChange={(e) => setConfirmNewPassword(e.target.value)}
                              className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm"
                            />
                          </div>
                          {passwordErr && (
                            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                              {passwordErr}
                            </p>
                          )}
                          {passwordMsg && (
                            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                              {passwordMsg}
                            </p>
                          )}
                          <button
                            type="submit"
                            disabled={passwordBusy}
                            className="px-5 py-2.5 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] disabled:opacity-60 cursor-pointer"
                          >
                            {passwordBusy ? 'Updating...' : 'Update Admin Password'}
                          </button>
                        </form>
                      )}
                    </div>

                    <div className="p-5 rounded-xl bg-white border border-[#1B1619]/10 space-y-3 text-xs leading-relaxed text-[#1B1619]/80">
                      <div className="flex items-center gap-2 text-[#1B1619]">
                        <BookOpen className="w-4 h-4 text-[#D94F86]" />
                        <h3 className="text-sm font-bold">Persistence &amp; Deployment Notes</h3>
                      </div>
                      <p>
                        All catalog items, inventory counts, orders, customer accounts, and hashed credentials persist in SQLite (<code className="font-mono">DATA_DIR/ponnomela.db</code>). Mount a persistent volume at <code className="font-mono">/app/data</code> and configure <code className="font-mono">DATA_DIR=/app/data</code>, <code className="font-mono">ADMIN_PASSWORD</code>, and <code className="font-mono">GEMINI_API_KEY</code> in your server environment secrets.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
