export type Language = 'bn' | 'en';

export type OrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export type ProductSectionTag =
  | 'flash_deal'
  | 'trending'
  | 'best_seller'
  | 'new_arrival'
  | 'recommended';

export type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'sslcommerz';

export interface Category {
  id: number;
  slug: string;
  name_en: string;
  name_bn: string;
  description_bn: string;
  sort_order: number;
  is_active: number;
}

export interface Product {
  id: number;
  slug: string;
  title_bn: string;
  title_en: string;
  description_bn: string;
  description_en: string;
  category_slug: string;
  brand: string;
  regular_price: number;
  discount_price: number | null;
  stock: number;
  sizes: string[];
  colors: string[];
  images: string[];
  section_tag: ProductSectionTag;
  is_demo: boolean;
  vendor_id: number | null;
  approval_status: 'approved' | 'pending' | 'rejected';
  commission_rate: number;
  rating_avg: number;
  review_count: number;
  created_at: string;
}

export interface ProductReview {
  id: number;
  product_id: number;
  user_id: number;
  author_name: string;
  rating: number;
  comment: string;
  verified_purchase: boolean;
  created_at: string;
}

export interface Banner {
  id: number;
  title_bn: string;
  title_en: string;
  subtitle_bn: string;
  subtitle_en: string;
  cta_text_bn: string;
  cta_text_en: string;
  image_url: string;
  target_category: string;
  is_active: number;
  sort_order: number;
}

export interface StoreSettings {
  whatsapp_number: string;
  whatsapp_number_2?: string;
  delivery_dhaka: number;
  delivery_outside_dhaka: number;
  free_delivery_threshold: number;
  public_vendor_registration_enabled: boolean;
  default_vendor_commission: number;
}

export interface Coupon {
  id: number;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order: number;
  max_discount: number | null;
  is_active: number;
  expires_at: string | null;
}

export interface User {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  role: 'customer' | 'admin' | 'vendor';
  vendor_status: 'none' | 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface SavedAddress {
  id: number;
  user_id: number;
  label: string;
  full_name: string;
  phone: string;
  alt_phone: string;
  division: string;
  district: string;
  upazila: string;
  address_line: string;
  is_default: number;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedSize: string;
  selectedColor: string;
}

export interface OrderItem {
  id: number;
  order_id: string;
  product_id: number;
  vendor_id: number | null;
  product_title: string;
  product_image: string;
  unit_price: number;
  quantity: number;
  selected_size: string;
  selected_color: string;
  commission_amount: number;
}

export interface Order {
  id: string;
  user_id: number | null;
  customer_name: string;
  mobile: string;
  alt_phone: string;
  division: string;
  district: string;
  upazila: string;
  address_line: string;
  instructions: string;
  payment_method: PaymentMethod;
  payment_gateway_status: string;
  subtotal: number;
  delivery_charge: number;
  discount_amount: number;
  coupon_code: string | null;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
}

export interface VendorRecord {
  id: number;
  user_id: number;
  shop_name: string;
  slug: string;
  phone: string;
  commission_rate: number;
  status: 'pending' | 'approved' | 'suspended';
  created_at: string;
  owner_name?: string;
  owner_email?: string;
}
