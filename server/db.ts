import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const configuredDataDir = process.env.DATA_DIR?.trim();
export const baseDataDir = configuredDataDir
  ? path.resolve(configuredDataDir)
  : path.resolve(process.cwd(), 'data');

export const uploadsDir = configuredDataDir
  ? path.join(baseDataDir, 'uploads')
  : path.resolve(process.cwd(), 'uploads');

for (const dir of [baseDataDir, uploadsDir]) {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err: any) {
    console.error(
      `[Ponnomela DB] Storage directory "${dir}" is not accessible/writable (${err?.message || err}). Check DATA_DIR and volume permissions.`
    );
    throw err;
  }
}

export const dbPath = path.join(baseDataDir, 'ponnomela.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
console.log(`[Ponnomela DB] SQLite ready at ${dbPath} | Uploads at ${uploadsDir}`);

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer', 'admin', 'vendor')),
      vendor_status TEXT NOT NULL DEFAULT 'none' CHECK(vendor_status IN ('none', 'pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT 'Home',
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      alt_phone TEXT NOT NULL DEFAULT '',
      division TEXT NOT NULL,
      district TEXT NOT NULL,
      upazila TEXT NOT NULL,
      address_line TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_bn TEXT NOT NULL,
      description_bn TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      shop_name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      commission_rate REAL NOT NULL DEFAULT 10.0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'suspended')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title_bn TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_bn TEXT NOT NULL,
      description_en TEXT NOT NULL,
      category_slug TEXT NOT NULL,
      brand TEXT NOT NULL DEFAULT 'Ponnomela Studio',
      regular_price REAL NOT NULL,
      discount_price REAL,
      stock INTEGER NOT NULL DEFAULT 0,
      sizes_json TEXT NOT NULL DEFAULT '[]',
      colors_json TEXT NOT NULL DEFAULT '[]',
      images_json TEXT NOT NULL DEFAULT '[]',
      section_tag TEXT NOT NULL DEFAULT 'trending',
      is_demo INTEGER NOT NULL DEFAULT 0,
      vendor_id INTEGER,
      approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('approved', 'pending', 'rejected')),
      commission_rate REAL NOT NULL DEFAULT 10.0,
      rating_avg REAL NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      verified_purchase INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wishlist (
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, product_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'fixed')),
      discount_value REAL NOT NULL,
      min_order REAL NOT NULL DEFAULT 0,
      max_discount REAL,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id INTEGER,
      customer_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      alt_phone TEXT NOT NULL DEFAULT '',
      division TEXT NOT NULL,
      district TEXT NOT NULL,
      upazila TEXT NOT NULL,
      address_line TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'cod' CHECK(payment_method IN ('cod', 'bkash', 'nagad', 'sslcommerz')),
      payment_gateway_status TEXT NOT NULL DEFAULT 'cod_unpaid',
      subtotal REAL NOT NULL,
      delivery_charge REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      coupon_code TEXT,
      total_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      vendor_id INTEGER,
      product_title TEXT NOT NULL,
      product_image TEXT NOT NULL DEFAULT '',
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      selected_size TEXT NOT NULL DEFAULT '',
      selected_color TEXT NOT NULL DEFAULT '',
      commission_amount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_bn TEXT NOT NULL,
      title_en TEXT NOT NULL,
      subtitle_bn TEXT NOT NULL,
      subtitle_en TEXT NOT NULL,
      cta_text_bn TEXT NOT NULL,
      cta_text_en TEXT NOT NULL,
      image_url TEXT NOT NULL,
      target_category TEXT NOT NULL DEFAULT 'all',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData();
}

function seedInitialData() {
  const defaultSettings: Array<[string, string]> = [
    ['whatsapp_number', '8801923191973'],
    ['whatsapp_number_2', '8801921379332'],
    ['delivery_dhaka', '60'],
    ['delivery_outside_dhaka', '120'],
    ['free_delivery_threshold', '2500'],
    ['public_vendor_registration_enabled', 'false'],
    ['default_vendor_commission', '10'],
  ];

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, val] of defaultSettings) {
    insertSetting.run(key, val);
  }
  db.prepare("UPDATE settings SET value = '8801923191973' WHERE key = 'whatsapp_number' AND TRIM(value) = ''").run();
  db.prepare("UPDATE settings SET value = '8801921379332' WHERE key = 'whatsapp_number_2' AND TRIM(value) = ''").run();

  const categoryCount = (db.prepare('SELECT COUNT(*) as count FROM categories').get() as { count: number }).count;
  if (categoryCount === 0) {
    const categories = [
      ['womens-fashion', "Women's Fashion", 'নারীদের ফ্যাশন', 'শাড়ি, সালোয়ার কামিজ ও এলিগ্যান্ট কালেকশন', 1],
      ['mens-fashion', "Men's Fashion", 'পুরুষদের ফ্যাশন', 'পাঞ্জাবি, শার্ট ও আধুনিক মেনসওয়্যার', 2],
      ['kids-baby', 'Kids & Baby Products', 'শিশু ও বেবি পণ্য', 'নরম সুতি পোশাক ও বেবি কেয়ার', 3],
      ['electronics-gadgets', 'Electronics & Gadgets', 'ইলেকট্রনিক্স ও গ্যাজেট', 'স্মার্ট হোম ও লাইফস্টাইল গেজেট', 4],
      ['smartphones-accessories', 'Smartphones & Accessories', 'স্মার্টফোন ও এক্সেসরিজ', 'অডিও, চার্জার ও প্রিমিয়াম কাভার', 5],
      ['beauty-personal-care', 'Beauty & Personal Care', 'বিউটি ও পার্সোনাল কেয়ার', 'স্কিনকেয়ার, সিরাম ও ফ্র্যাগ্রেন্স', 6],
      ['home-kitchen', 'Home & Kitchen', 'হোম ও কিচেন', 'সিরামিক, ডাইনিং ও ঘর সাজানো', 7],
      ['grocery-essentials', 'Grocery & Essentials', 'গ্রোসারি ও নিত্যপণ্য', 'খাঁটি মধু, চা ও অর্গানিক খাদ্য', 8],
      ['shoes-bags', 'Shoes & Bags', 'জুতা ও ব্যাগ', 'লেদার হ্যান্ডব্যাগ ও পাদুকা', 9],
      ['watches-accessories', 'Watches & Accessories', 'ঘড়ি ও এক্সেসরিজ', 'স্মার্টওয়াচ ও লাক্সারি টাইমপিস', 10],
      ['winter-collection', 'Winter Collection', 'শীতের কালেকশন', 'কাশ্মীরি শাল, জ্যাকেট ও নিটওয়্যার', 11],
      ['books-stationery', 'Books & Stationery', 'বই ও স্টেশনারি', 'সাহিত্য, নোটবুক ও আর্ট সাপ্লাই', 12],
      ['sports-fitness', 'Sports & Fitness', 'স্পোর্টস ও ফিটনেস', 'ইয়োগা, জিম ও আউটডোর গিয়ার', 13],
      ['gifts-lifestyle', 'Gifts & Lifestyle', 'গিফট ও লাইফস্টাইল', 'উৎসবের গিফট বক্স ও কিউরেটেড উপহার', 14],
    ];
    const insertCat = db.prepare(
      'INSERT INTO categories (slug, name_en, name_bn, description_bn, sort_order) VALUES (?, ?, ?, ?, ?)'
    );
    for (const c of categories) {
      insertCat.run(...c);
    }
  }

  const bannerCount = (db.prepare('SELECT COUNT(*) as count FROM banners').get() as { count: number }).count;
  if (bannerCount === 0) {
    const insertBanner = db.prepare(`
      INSERT INTO banners (title_bn, title_en, subtitle_bn, subtitle_en, cta_text_bn, cta_text_en, image_url, target_category, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insertBanner.run(
      'আপনার পছন্দ, আমাদের আয়োজন!',
      'Curated Elegance Across Bangladesh',
      'হ্যান্ডউইভেন ঢাকাই জামদানি, প্রিমিয়াম লাইফস্টাইল ও প্রযুক্তিপণ্য — সারাদেশে দ্রুত ক্যাশ অন ডেলিভারি।',
      'Handwoven Dhakai Jamdani, refined beauty, and modern tech delivered across all 64 districts with Cash on Delivery.',
      'সংগ্রহ দেখুন',
      'Explore Collection',
      '/src/assets/images/hero_ponnomela_fashion_1795656515534.jpg',
      'womens-fashion',
      1
    );
    insertBanner.run(
      'স্মার্ট প্রযুক্তি ও আধুনিক লাইফস্টাইল',
      'Modern Acoustics & Smart Living',
      'ওয়্যারলেস অডিও, স্মার্টওয়াচ এবং প্রিমিয়াম এক্সেসরিজে বিশেষ ছাড় ও যাচাইকৃত মান।',
      'Curated wireless audio, rose-gold wearables, and everyday tech essentials backed by Ponnomela quality assurance.',
      'গ্যাজেট কিনুন',
      'Shop Tech',
      '/src/assets/images/banner_electronics_studio_1795656516227.jpg',
      'smartphones-accessories',
      2
    );
  } else {
    // Ensure Banner #2 never points to an empty category
    const elecCount = (
      db.prepare("SELECT COUNT(*) as c FROM products WHERE category_slug = 'electronics-gadgets' AND approval_status = 'approved'").get() as { c: number }
    ).c;
    if (elecCount === 0) {
      db.prepare("UPDATE banners SET target_category = 'smartphones-accessories' WHERE target_category = 'electronics-gadgets'").run();
    }
  }

  const couponCount = (db.prepare('SELECT COUNT(*) as count FROM coupons').get() as { count: number }).count;
  if (couponCount === 0) {
    db.prepare(`
      INSERT INTO coupons (code, discount_type, discount_value, min_order, max_discount, is_active)
      VALUES ('PONNO10', 'percent', 10, 1000, 600, 1)
    `).run();
    db.prepare(`
      INSERT INTO coupons (code, discount_type, discount_value, min_order, max_discount, is_active)
      VALUES ('DHAKA150', 'fixed', 150, 1500, 150, 1)
    `).run();
  }

  const productCount = (db.prepare('SELECT COUNT(*) as count FROM products').get() as { count: number }).count;
  if (productCount === 0) {
    const sampleProducts = [
      {
        slug: 'dhakai-rose-jamdani-saree-demo',
        title_bn: 'ঢাকাই রোজ-গোল্ড জামদানি শাড়ি (ডেমো)',
        title_en: 'Dhakai Rose-Gold Zari Jamdani Saree',
        description_bn:
          'রূপগঞ্জের ঐতিহ্যবাহী তাঁতিদের হাতে বোনা কোমল কটন-সিল্ক জামদানি। সূক্ষ্ম সোনালি জরি পাড় ও আরামদায়ক জমিন যেকোনো উৎসবের জন্য উপযুক্ত। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          'Handwoven in Rupganj with fine cotton-silk yarn and luminous gold zari motifs. Breathable drape crafted for weddings and festive occasions across Bangladesh. (Initial demo sample)',
        category_slug: 'womens-fashion',
        brand: 'Rupganj Loom House',
        regular_price: 8500,
        discount_price: 6950,
        stock: 14,
        sizes: ['Standard 12 Haat'],
        colors: ['Blush Rose & Gold', 'Ivory Rose'],
        images: [
          '/src/assets/images/prod_jamdani_saree_1795656516085.jpg',
          '/src/assets/images/hero_ponnomela_fashion_1795656515534.jpg',
        ],
        section_tag: 'flash_deal',
      },
      {
        slug: 'ivory-raw-silk-panjabi-demo',
        title_bn: 'আইভরি র-সিল্ক এমব্রয়ডারি পাঞ্জাবি (ডেমো)',
        title_en: 'Ivory Raw-Silk Embroidered Panjabi',
        description_bn:
          'গ্রীষ্ম ও উৎসব উপযোগী প্রিমিয়াম র-সিল্ক পাঞ্জাবি। কলার ও প্লেটে নিখুঁত শ্যাম্পেন-গোল্ড সুতার কাজ। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          'Tailored ivory raw-silk Panjabi featuring refined champagne-gold collar embroidery and concealed placket buttons for breathable elegance. (Initial demo sample)',
        category_slug: 'mens-fashion',
        brand: 'Dhaka Atelier',
        regular_price: 3600,
        discount_price: 2890,
        stock: 22,
        sizes: ['M', 'L', 'XL', 'XXL'],
        colors: ['Ivory Gold', 'Warm Cream'],
        images: ['/src/assets/images/prod_panjabi_ivory_1795656516906.jpg'],
        section_tag: 'best_seller',
      },
      {
        slug: 'aura-rose-glow-serum-demo',
        title_bn: 'অরা রোজ গ্লো ফেসিয়াল সিরাম ৩০মি.লি. (ডেমো)',
        title_en: 'Aura Rose Glow Botanical Facial Serum 30ml',
        description_bn:
          'নায়াসিনামাইড ও গোলাপ নির্যাস সমৃদ্ধ লাইটওয়েট হাইড্রেটিং সিরাম। বাংলাদেশের আর্দ্র আবহাওয়ায় ত্বকের স্বাভাবিক উজ্জ্বলতা বজায় রাখে। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          'Lightweight botanical brightening serum formulated with rose hydrosol and niacinamide for humid tropical climates. Non-greasy daily hydration. (Initial demo sample)',
        category_slug: 'beauty-personal-care',
        brand: 'Aura Botanics',
        regular_price: 1650,
        discount_price: 1350,
        stock: 35,
        sizes: ['30ml'],
        colors: ['Rose Amber'],
        images: ['/src/assets/images/prod_beauty_serum_1795656517262.jpg'],
        section_tag: 'trending',
      },
      {
        slug: 'champagne-smartwatch-pro-demo',
        title_bn: 'শ্যাম্পেন গোল্ড অ্যামোলেড স্মার্টওয়াচ (ডেমো)',
        title_en: 'Champagne Gold AMOLED Smartwatch',
        description_bn:
          '১.৮৫ ইঞ্চি অ্যামোলেড ডিসপ্লে, ব্লুটুথ কলিং, হার্ট-রেট সেন্সর এবং ৭ দিনের ব্যাটারি ব্যাকআপসহ সফট লেদার স্ট্র্যাপ। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          '1.85" crisp AMOLED timepiece with stainless champagne-gold bezel, Bluetooth calling, wellness tracking, and stitched leather band. (Initial demo sample)',
        category_slug: 'watches-accessories',
        brand: 'Kronos Studio',
        regular_price: 6200,
        discount_price: 4990,
        stock: 18,
        sizes: ['42mm'],
        colors: ['Champagne Blush', 'Obsidian Gold'],
        images: [
          '/src/assets/images/prod_smartwatch_gold_1795656517212.jpg',
          '/src/assets/images/banner_electronics_studio_1795656516227.jpg',
        ],
        section_tag: 'flash_deal',
      },
      {
        slug: 'dusty-rose-leather-tote-demo',
        title_bn: 'ডাস্টি রোজ স্ট্রাকচার্ড লেদার টোট ব্যাগ (ডেমো)',
        title_en: 'Dusty Rose Structured Leather Tote',
        description_bn:
          'উন্নত মানের পেবলড লেদার এবং ব্রাশড গোল্ড টার্ন-লক ক্ল্যাপসহ অফিস ও প্রতিদিনের ব্যবহারের জন্য আদর্শ হ্যান্ডব্যাগ। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          'Structured pebbled-grain tote handbag finished with brushed gold clasp hardware, spacious interior pocket, and detachable shoulder strap. (Initial demo sample)',
        category_slug: 'shoes-bags',
        brand: 'Mahal Leathercraft',
        regular_price: 4800,
        discount_price: 3950,
        stock: 11,
        sizes: ['Medium Tote'],
        colors: ['Dusty Rose', 'Alabaster'],
        images: ['/src/assets/images/prod_leather_handbag_1795656517403.jpg'],
        section_tag: 'best_seller',
      },
      {
        slug: 'gold-rim-ceramic-tea-set-demo',
        title_bn: 'হ্যান্ডক্রাফটেড গোল্ড-রিম সিরামিক টি-সেট (ডেমো)',
        title_en: 'Handcrafted Gold-Rim Ceramic Tea Set',
        description_bn:
          'ব্যাম্বু হ্যান্ডেলসহ ম্যাট ক্রিম কেটলি ও ২টি সোনালি কিনারার কাপ। অতিথি আপ্যায়ন বা প্রিয়জনকে উপহারের জন্য চমৎকার। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          'Artisanal speckled stoneware teapot with natural bamboo handle and two hand-glazed gold-rimmed cups. Ideal for home dining and gifting. (Initial demo sample)',
        category_slug: 'home-kitchen',
        brand: 'Padma Ceramics',
        regular_price: 2900,
        discount_price: 2450,
        stock: 16,
        sizes: ['3-Piece Set'],
        colors: ['Matte Cream & Gold'],
        images: ['/src/assets/images/prod_ceramic_teaset_1795656519668.jpg'],
        section_tag: 'recommended',
      },
      {
        slug: 'tiny-blooms-baby-festive-set-demo',
        title_bn: 'অর্গানিক কটন বেবি ফেস্টিভ ড্রেস সেট (ডেমো)',
        title_en: 'Organic Cotton Baby Festive Dress & Booties',
        description_bn:
          'শিশুদের সংবেদনশীল ত্বকের জন্য ১০০% কোমল অর্গানিক সুতির ফ্রক, কার্ডিগান ও হাতে বোনা জুতা। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          '100% combed organic cotton floral dress paired with a soft knit cardigan and crochet blush booties for gentle all-day comfort. (Initial demo sample)',
        category_slug: 'kids-baby',
        brand: 'Tiny Blooms BD',
        regular_price: 2200,
        discount_price: 1790,
        stock: 24,
        sizes: ['6-12M', '1-2Y', '2-3Y'],
        colors: ['Blush Cream'],
        images: ['/src/assets/images/prod_kids_cotton_set_1795656518633.jpg'],
        section_tag: 'new_arrival',
      },
      {
        slug: 'pearl-anc-wireless-earbuds-demo',
        title_bn: 'পার্ল অ্যাক্টিভ নয়েজ ক্যান্সেলিং ইয়ারবাডস (ডেমো)',
        title_en: 'Pearl ANC Wireless Earbuds Studio',
        description_bn:
          '৪২ ডিবি নয়েজ ক্যান্সেলেশন, ইউএসবি-সি ফাস্ট চার্জিং এবং শ্যাম্পেন-গোল্ড হিঞ্জ কেসসহ ৩২ ঘণ্টা প্লেটাইম। (প্রদর্শনী ডেমো পণ্য)',
        description_en:
          '42dB hybrid active noise cancellation, quad-mic clear calls, USB-C fast charging, and 32-hour battery life in a pearl-gold case. (Initial demo sample)',
        category_slug: 'smartphones-accessories',
        brand: 'Sonora Acoustics',
        regular_price: 3900,
        discount_price: 3150,
        stock: 27,
        sizes: ['Standard'],
        colors: ['Pearl & Champagne'],
        images: [
          '/src/assets/images/prod_wireless_earbuds_1795656518295.jpg',
          '/src/assets/images/banner_electronics_studio_1795656516227.jpg',
        ],
        section_tag: 'trending',
      },
    ];

    const insertProd = db.prepare(`
      INSERT INTO products (
        slug, title_bn, title_en, description_bn, description_en,
        category_slug, brand, regular_price, discount_price, stock,
        sizes_json, colors_json, images_json, section_tag, is_demo, approval_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'approved')
    `);

    for (const p of sampleProducts) {
      insertProd.run(
        p.slug,
        p.title_bn,
        p.title_en,
        p.description_bn,
        p.description_en,
        p.category_slug,
        p.brand,
        p.regular_price,
        p.discount_price,
        p.stock,
        JSON.stringify(p.sizes),
        JSON.stringify(p.colors),
        JSON.stringify(p.images),
        p.section_tag
      );
    }
  }
}

export function mapProductRow(row: any) {
  return {
    id: row.id,
    slug: row.slug,
    title_bn: row.title_bn,
    title_en: row.title_en,
    description_bn: row.description_bn,
    description_en: row.description_en,
    category_slug: row.category_slug,
    brand: row.brand,
    regular_price: row.regular_price,
    discount_price: row.discount_price,
    stock: row.stock,
    sizes: JSON.parse(row.sizes_json || '[]'),
    colors: JSON.parse(row.colors_json || '[]'),
    images: JSON.parse(row.images_json || '[]'),
    section_tag: row.section_tag,
    is_demo: Boolean(row.is_demo),
    vendor_id: row.vendor_id,
    approval_status: row.approval_status,
    commission_rate: row.commission_rate,
    rating_avg: Number(row.rating_avg || 0),
    review_count: Number(row.review_count || 0),
    created_at: row.created_at,
  };
}
