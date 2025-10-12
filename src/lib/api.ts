// lib/api.ts — real API only (no mocks), typed + guarded (no `any`)

/* ======================= Config & HTTP helper ======================= */
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:5001";

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `HTTP ${res.status}`);
  }

  // Some DELETE/PUT endpoints may return 204 No Content
  if (res.status === 204) return undefined as unknown as T;

  return (await res.json()) as T;
}

/* ======================= Small runtime guards ======================= */
type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

type ApiEnvelope<T> = { data: T };

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}
function hasProp<T extends string>(
  x: unknown,
  prop: T
): x is Record<T, unknown> {
  return isObject(x) && prop in x;
}
function unwrap<T>(payload: unknown): T {
  if (hasProp(payload, "data")) {
    return payload.data as T;
  }
  return payload as T;
}
function unwrapArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (hasProp(payload, "data") && Array.isArray(payload.data)) {
    return payload.data as unknown[];
  }
  return [];
}
function str(v: unknown): string {
  return typeof v === "string" ? v : String(v ?? "");
}
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/* ======================= Dashboard ======================= */
export interface DashboardData {
  totalSales: number;
  totalOrders: number;
  totalCustomers: number;
  lowStockAlerts: number;
  salesTrend: {
    labels: string[];
    data: number[];
  };
}

export async function fetchDashboardData(): Promise<DashboardData> {
  const payload = await http<unknown>(`/api/dashboard`);
  return unwrap<DashboardData>(payload);
}

/* ======================= Categories ======================= */
export interface Category {
  _id: string; // normalized backend id
  name: string;
  order?: number;
}

function normalizeCategory(raw: unknown): Category {
  const r = isObject(raw) ? raw : {};
  const id = r._id ?? r.id;
  return {
    _id: str(id),
    name: str(r.name),
    order: typeof r.order === "number" ? r.order : undefined,
  };
}

// GET /api/categories → Category[]
export async function getCategories(): Promise<Category[]> {
  const payload = await http<unknown>("/api/categories");
  const list = unwrapArray(payload);
  return list.map(normalizeCategory);
}

// POST /api/categories { name } → Category
export async function addCategory(name: string): Promise<Category> {
  const created = await http<unknown>("/api/categories", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  return normalizeCategory(unwrap<unknown>(created));
}

// PUT /api/categories/:id { name?, order? } → Category
export async function updateCategory(
  id: string,
  updates: { name?: string; order?: number }
): Promise<Category> {
  const updated = await http<unknown>(`/api/categories/${id}`, {
    method: "PUT",
    body: JSON.stringify(updates),
  });
  return normalizeCategory(unwrap<unknown>(updated));
}

// DELETE /api/categories/:id → 204/200
export async function deleteCategory(id: string): Promise<void> {
  await http<void>(`/api/categories/${id}`, { method: "DELETE" });
}

// PUT /api/categories/order { ids: string[] } → 204/200
export async function reorderCategories(ids: string[]): Promise<void> {
  await http<void>("/api/categories/order", {
    method: "PUT",
    body: JSON.stringify({ ids }),
  });
}

/* ======================= Products ======================= */
export interface Product {
  id: string; // app-facing id
  name: string;
  price: number;
  category: string; // category _id
  stock: number;
  status: "active" | "inactive" | "draft";
  images: string[];
}

type ProductDTO = Omit<Product, "id"> & { _id: string };

function productFromUnknown(raw: unknown): Product {
  const r = isObject(raw) ? raw : {};
  const _id = r._id ?? r.id;
  // `images` may be array of strings or objects with `url`
  const imgsRaw = Array.isArray(r.images) ? (r.images as unknown[]) : [];
  const images = imgsRaw.map((x) =>
    isObject(x) && typeof x.url === "string" ? x.url : str(x)
  );

  const statusVal = str(r.status);
  const status: Product["status"] =
    statusVal === "inactive" || statusVal === "draft" ? (statusVal as Product["status"]) : "active";

  return {
    id: str(_id),
    name: str(r.name),
    price: num(r.price),
    category: str(r.category),
    stock: num(r.stock),
    status,
    images,
  };
}

function toProductDTO(p: Partial<Omit<Product, "id">>): Partial<ProductDTO> {
  return p as Partial<ProductDTO>;
}

// GET /api/products → Product[]
export async function fetchProducts(): Promise<Product[]> {
  const payload = await http<unknown>("/api/products");
  const list = unwrapArray(payload);
  return list.map(productFromUnknown);
}

// POST /api/products → Product
export async function addProduct(product: Omit<Product, "id">): Promise<Product> {
  const created = await http<unknown>("/api/products", {
    method: "POST",
    body: JSON.stringify(toProductDTO(product)),
  });
  return productFromUnknown(unwrap<unknown>(created));
}

// PUT /api/products/:id → Product
export async function updateProduct(
  id: string,
  updates: Partial<Omit<Product, "id">>
): Promise<Product> {
  const updated = await http<unknown>(`/api/products/${id}`, {
    method: "PUT",
    body: JSON.stringify(toProductDTO(updates)),
  });
  return productFromUnknown(unwrap<unknown>(updated));
}

// DELETE /api/products/:id → 204/200
export async function deleteProduct(id: string): Promise<void> {
  await http<void>(`/api/products/${id}`, { method: "DELETE" });
}

// GET /api/products/:id → Product
export async function getProduct(id: string): Promise<Product> {
  const payload = await http<unknown>(`/api/products/${id}`);
  return productFromUnknown(unwrap<unknown>(payload));
}

/* ======================= Inventory ======================= */
export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  stock: number;
  price: number;
  minStockLevel: number;
}

// GET /api/inventory → InventoryItem[] (normalize _id → id)
export async function fetchInventory(): Promise<InventoryItem[]> {
  const payload = await http<unknown>("/api/inventory");
  const list = unwrapArray(payload);
  return list.map((raw) => {
    const r = isObject(raw) ? raw : {};
    const id = r._id ?? r.id;
    return {
      id: str(id),
      name: str(r.name),
      category: str(r.category),
      stock: num(r.stock),
      price: num(r.price),
      minStockLevel: num(r.minStockLevel),
    };
  });
}

/* ======================= Orders ======================= */
export interface OrderItem {
  productId: string;
  productName: string;
  quantity: number;
  price: number;
}

export interface ShippingAddress {
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
}

export interface Order {
  id: string;
  customerName: string;
  customerEmail: string;
  totalAmount: number;
  date: string;
  status: "pending" | "shipped" | "completed" | "cancelled";
  items: OrderItem[];
  shippingAddress: ShippingAddress;
  paymentMethod: string;
  courier?: string;
  trackingNumber?: string;
}

function orderFromUnknown(raw: unknown): Order {
  const r = isObject(raw) ? raw : {};
  const _id = r._id ?? r.id;

  const itemsArr = Array.isArray(r.items) ? (r.items as unknown[]) : [];
  const items: OrderItem[] = itemsArr.map((it) => {
    const o = isObject(it) ? it : {};
    return {
      productId: str(o.productId),
      productName: str(o.productName),
      quantity: num(o.quantity),
      price: num(o.price),
    };
    });

  const addrObj = isObject(r.shippingAddress) ? r.shippingAddress : {};
  const shippingAddress: ShippingAddress = {
    street: str(addrObj.street),
    city: str(addrObj.city),
    state: str(addrObj.state),
    zipCode: str(addrObj.zipCode),
    country: str(addrObj.country),
  };

  const st = str(r.status);
  const status: Order["status"] =
    st === "pending" || st === "shipped" || st === "completed" || st === "cancelled"
      ? (st as Order["status"])
      : "pending";

  return {
    id: str(_id),
    customerName: str(r.customerName),
    customerEmail: str(r.customerEmail),
    totalAmount: num(r.totalAmount),
    date: str(r.date),
    status,
    items,
    shippingAddress,
    paymentMethod: str(r.paymentMethod),
    courier: r.courier ? str(r.courier) : undefined,
    trackingNumber: r.trackingNumber ? str(r.trackingNumber) : undefined,
  };
}

export async function fetchOrders(): Promise<Order[]> {
  const payload = await http<unknown>("/api/orders");
  const list = unwrapArray(payload);
  return list.map(orderFromUnknown);
}

export async function updateOrder(
  orderId: string,
  updates: Partial<Order>
): Promise<Order> {
  const updated = await http<unknown>(`/api/orders/${orderId}`, {
    method: "PUT",
    body: JSON.stringify(updates),
  });
  return orderFromUnknown(unwrap<unknown>(updated));
}

/* ======================= Sales ======================= */
export interface SalesData {
  totalRevenue: number;
  totalOrders: number;
  totalRefunds: number;
  averageOrderValue: number;
  monthlyTrend: {
    labels: string[];
    data: number[];
  };
}

export async function fetchSalesData(): Promise<SalesData> {
  const payload = await http<unknown>("/api/sales");
  return unwrap<SalesData>(payload);
}

/* ======================= Transactions ======================= */
export interface Transaction {
  id: string;
  orderId: string;
  amount: number;
  status: "completed" | "pending" | "failed" | "refunded";
  paymentMethod: string;
  customerEmail: string;
  date: string;
}

function txnFromUnknown(raw: unknown): Transaction {
  const r = isObject(raw) ? raw : {};
  const _id = r._id ?? r.id;

  const st = str(r.status);
  const status: Transaction["status"] =
    st === "completed" || st === "pending" || st === "failed" || st === "refunded"
      ? (st as Transaction["status"])
      : "pending";

  return {
    id: str(_id),
    orderId: str(r.orderId),
    amount: num(r.amount),
    status,
    paymentMethod: str(r.paymentMethod),
    customerEmail: str(r.customerEmail),
    date: str(r.date),
  };
}

export async function fetchTransactions(): Promise<Transaction[]> {
  const payload = await http<unknown>("/api/transactions");
  const list = unwrapArray(payload);
  return list.map(txnFromUnknown);
}

/* ======================= Blogs ======================= */
export interface Blog {
  id: string;
  title: string;
  author: string;
  content: string;
  excerpt: string;
  featuredImage?: string;
  tags: string[];
  status: "published" | "draft";
  createdAt: string;
  updatedAt: string;
}

function blogFromUnknown(raw: unknown): Blog {
  const r = isObject(raw) ? raw : {};
  const _id = r._id ?? r.id;

  const tags = Array.isArray(r.tags) ? (r.tags as unknown[]).map(str) : [];

  const st = str(r.status);
  const status: Blog["status"] =
    st === "published" || st === "draft" ? (st as Blog["status"]) : "draft";

  return {
    id: str(_id),
    title: str(r.title),
    author: str(r.author),
    content: str(r.content),
    excerpt: str(r.excerpt),
    featuredImage: r.featuredImage ? str(r.featuredImage) : undefined,
    tags,
    status,
    createdAt: str(r.createdAt),
    updatedAt: str(r.updatedAt),
  };
}

// GET /api/blogs → Blog[]
export async function fetchBlogs(): Promise<Blog[]> {
  const payload = await http<unknown>("/api/blogs");
  const list = unwrapArray(payload);
  return list.map(blogFromUnknown);
}

// POST /api/blogs → Blog
export async function addBlog(
  blog: Omit<Blog, "id" | "createdAt" | "updatedAt">
): Promise<Blog> {
  const created = await http<unknown>("/api/blogs", {
    method: "POST",
    body: JSON.stringify(blog),
  });
  return blogFromUnknown(unwrap<unknown>(created));
}

// PUT /api/blogs/:id → Blog
export async function updateBlog(
  id: string,
  updates: Partial<Omit<Blog, "id" | "createdAt">>
): Promise<Blog> {
  const updated = await http<unknown>(`/api/blogs/${id}`, {
    method: "PUT",
    body: JSON.stringify(updates),
  });
  return blogFromUnknown(unwrap<unknown>(updated));
}

// DELETE /api/blogs/:id → 204/200
export async function deleteBlog(id: string): Promise<void> {
  await http<void>(`/api/blogs/${id}`, { method: "DELETE" });
}

// GET /api/blogs/:id → Blog
export async function getBlog(id: string): Promise<Blog> {
  const payload = await http<unknown>(`/api/blogs/${id}`);
  return blogFromUnknown(unwrap<unknown>(payload));
}
