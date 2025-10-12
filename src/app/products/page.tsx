"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { fetchProducts, deleteProduct, type Product } from "@/lib/api";
import { getCategories } from "@/lib/api";
import { toast } from "sonner";

/** Normalize API base; allow fallback to Next.js rewrite (/api → backend) */
const RAW_BASE = process.env.NEXT_PUBLIC_API_BASE || "";
const API_BASE = RAW_BASE.replace(/\/+$/, "");
const buildUrl = (p: string) => {
  const path = p.startsWith("/") ? p : `/${p}`;
  if (API_BASE) return `${API_BASE}${path}`;
  // Fallback requires next.config.js rewrite for /api/* → backend
  return `${window.location.origin}/api${path}`;
};

type Status = "active" | "inactive" | "draft";

/** Minimal category shape needed here (avoids `never` if upstream type is too narrow) */
type CategoryLite = { _id: string; name: string };

/** Accept a few common product shapes without `any` */
type ProductLike = Omit<Product, "category" | "images" | "id"> & {
  _id?: string;
  id?: string;
  status: Status | string;
  category?: string | { _id?: string; id?: string; name?: string };
  images?: Array<string | { url?: string }>;
};

type NewProductState = {
  name: string;
  price: number;
  category: string; // Category _id
  stock: number;
  status: Status;
  files: File[];
};

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return "Unexpected error";
  }
}

function getId(p: ProductLike): string {
  return p._id ?? p.id ?? "";
}

function getCategoryName(p: ProductLike): string {
  const c = p.category;
  if (!c) return "";
  if (typeof c === "string") return c;
  return c.name ?? c._id ?? c.id ?? "";
}

function getPrimaryImageUrl(p: ProductLike): string | null {
  const imgs =
    Array.isArray(p.images) ? (p.images as Array<string | { url?: string }>) : [];
  const first: string | { url?: string } | undefined = imgs[0];
  if (!first) return null;
  return typeof first === "string" ? first : first.url ?? null;
}

async function readError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text) as { error?: string; message?: string };
      return json.error || json.message || text || `${res.status}`;
    } catch {
      return text || `${res.status}`;
    }
  } catch {
    return `${res.status}`;
  }
}

export default function ProductsPage() {
  const [products, setProducts] = useState<ProductLike[]>([]);
  const [categories, setCategories] = useState<CategoryLite[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | Status>("all");

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newProduct, setNewProduct] = useState<NewProductState>({
    name: "",
    price: 0,
    category: "",
    stock: 0,
    status: "active",
    files: [],
  });

  // Previews
  const previews = useMemo(
    () => newProduct.files.map((f) => URL.createObjectURL(f)),
    [newProduct.files]
  );
  useEffect(() => {
    return () => previews.forEach((u) => URL.revokeObjectURL(u));
  }, [previews]);

  // Load products
  useEffect(() => {
    const loadProducts = async () => {
      try {
        const data = await fetchProducts();
        setProducts(data as ProductLike[]);
      } catch (e) {
        console.error("Failed to fetch products:", e);
        toast.error("Failed to fetch products.");
      } finally {
        setLoading(false);
      }
    };
    loadProducts();
  }, []);

  // Load categories (coerce to CategoryLite to avoid `never`)
  useEffect(() => {
    const loadCategories = async () => {
      try {
        const data = await getCategories();
        const safe = (Array.isArray(data) ? data : []).map((c) => ({
          _id: (c as { _id?: string })._id ?? "",
          name: (c as { name?: string }).name ?? "",
        })) as CategoryLite[];
        setCategories(safe);
      } catch (e) {
        console.error("Failed to load categories:", e);
        toast.error("Failed to fetch categories.");
      }
    };
    loadCategories();
  }, []);

  // Filtered lists
  const categoryOptions = useMemo(
    () => categories.map((c) => c.name),
    [categories]
  );

  const filteredProducts = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return products.filter((p) => {
      const matchesSearch = p.name?.toLowerCase().includes(q);
      const catName = getCategoryName(p);
      const matchesCategory =
        categoryFilter === "all" || catName.toLowerCase() === categoryFilter.toLowerCase();
      const matchesStatus = statusFilter === "all" || p.status === statusFilter;
      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [products, searchTerm, categoryFilter, statusFilter]);

  // File selection
  function onModalFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const allowed = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"];
    const picked: File[] = [];
    let rejected = 0;

    Array.from(files).forEach((f) => {
      if (!allowed.includes(f.type)) rejected++;
      else picked.push(f);
    });

    setNewProduct((prev) => ({ ...prev, files: [...prev.files, ...picked] }));

    if (rejected > 0) {
      toast.warning(`${rejected} file(s) skipped — only JPG/PNG/GIF/WebP/AVIF allowed.`);
    }
    if (picked.length > 0) toast.success(`${picked.length} image(s) selected.`);

    e.currentTarget.value = "";
  }

  function removeSelectedFile(idx: number) {
    setNewProduct((prev) => ({
      ...prev,
      files: prev.files.filter((_, i) => i !== idx),
    }));
  }

  // Create Product
  async function handleAddProduct() {
    try {
      if (!newProduct.name.trim()) return toast.warning("Please enter a product name.");
      if (!newProduct.category.trim()) return toast.warning("Please select a category.");
      if (newProduct.price <= 0) return toast.warning("Price must be greater than 0.");
      if (!Number.isInteger(newProduct.stock) || newProduct.stock < 0)
        return toast.warning("Stock must be a non-negative integer.");
      if (newProduct.files.length < 3 || newProduct.files.length > 5)
        return toast.warning("Please attach 3–5 product images.");

      const fd = new FormData();
      fd.append("name", newProduct.name.trim());
      fd.append("price", String(newProduct.price));
      fd.append("category", newProduct.category.trim());
      fd.append("stock", String(newProduct.stock));
      fd.append("status", newProduct.status);
      newProduct.files.forEach((f) => fd.append("images", f));

      const url = buildUrl("/products");
      const res = await fetch(url, { method: "POST", body: fd });
      if (!res.ok) throw new Error(await readError(res));
      const created = (await res.json()) as ProductLike;

      const first =
        Array.isArray(created.images) && created.images.length > 0
          ? created.images[0]
          : undefined;
      const imgUrl = typeof first === "string" ? first : first?.url;
      if (imgUrl) toast.success("Uploaded to Cloudinary ✅");

      setProducts((prev) => [...prev, created]);
      setIsAddModalOpen(false);
      setNewProduct({
        name: "",
        price: 0,
        category: "",
        stock: 0,
        status: "active",
        files: [],
      });
      toast.success("Product added successfully.");
    } catch (e) {
      console.error("Failed to add product:", e);
      toast.error(errorMessage(e) || "Failed to add product. Please try again.");
    }
  }

  async function handleDeleteProduct(productId: string) {
    if (!window.confirm("Are you sure you want to delete this product?")) return;
    try {
      await deleteProduct(productId);
      setProducts((prev) => prev.filter((p) => getId(p) !== productId));
      toast.success("Product deleted.");
    } catch (e) {
      console.error("Failed to delete product:", e);
      toast.error("Failed to delete product. Please try again.");
    }
  }

  if (loading) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-muted rounded w-1/3" />
          <div className="h-10 bg-muted rounded" />
          <div className="h-48 bg-muted rounded" />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="p-6 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <h1 className="text-2xl font-bold text-foreground">Products</h1>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="w-full sm:w-auto bg-primary text-primary-foreground px-5 py-2 rounded-lg font-medium hover:opacity-90 transition shadow-sm"
          >
            Add Product
          </button>
        </div>

        {/* Filters */}
        <div className="bg-card shadow rounded-lg p-4 border border-border">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <input
              type="text"
              placeholder="Search by name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary text-sm"
            />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary text-sm"
            >
              <option value="all">All Categories</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | Status)}
              className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary text-sm"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="draft">Draft</option>
            </select>
          </div>
        </div>

        {/* Product Table */}
        <div className="hidden sm:block bg-card shadow rounded-lg border border-border overflow-x-auto">
          <table className="w-full table-auto text-sm">
            <thead className="bg-muted/60 text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-left">Image</th>
                <th className="px-4 py-2 text-left">Product</th>
                <th className="px-4 py-2 text-left">Price</th>
                <th className="px-4 py-2 text-left">Category</th>
                <th className="px-4 py-2 text-left">Stock</th>
                <th className="px-4 py-2 text-left">Status</th>
                <th className="px-4 py-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-muted-foreground">
                    No products found
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const imgUrl = getPrimaryImageUrl(p);
                  const pid = getId(p);
                  return (
                    <tr key={pid}>
                      <td className="px-4 py-3">
                        {imgUrl ? (
                          <Image
                            src={imgUrl}
                            alt={p.name}
                            width={40}
                            height={40}
                            className="h-10 w-10 object-cover rounded-md border"
                            unoptimized
                          />
                        ) : (
                          <div className="h-10 w-10 border border-dashed grid place-items-center text-xs text-muted-foreground rounded-md">
                            N/A
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">{p.name}</td>
                      <td className="px-4 py-3">₹{Number(p.price || 0).toLocaleString()}</td>
                      <td className="px-4 py-3">{getCategoryName(p) || "—"}</td>
                      <td className="px-4 py-3">{p.stock}</td>
                      <td className="px-4 py-3">{p.status}</td>
                      <td className="px-4 py-3 flex gap-2">
                        <Link href={`/products/${pid}`} className="text-primary font-medium">
                          Edit
                        </Link>
                        <button
                          onClick={() => handleDeleteProduct(pid)}
                          className="text-red-600 font-medium"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Product Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card text-card-foreground rounded-lg p-5 w-full max-w-md max-h-[90vh] overflow-auto border border-border shadow-lg">
            <h2 className="text-xl font-semibold mb-4">Add Product</h2>

            <div className="space-y-4">
              {/* Name */}
              <div>
                <label className="block text-sm font-medium mb-1">Name</label>
                <input
                  type="text"
                  value={newProduct.name}
                  onChange={(e) => setNewProduct((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 border rounded-md text-sm"
                />
              </div>

              {/* Price */}
              <div>
                <label className="block text-sm font-medium mb-1">Price (₹)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={newProduct.price}
                  onChange={(e) =>
                    setNewProduct((p) => ({ ...p, price: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 border rounded-md text-sm"
                />
              </div>

              {/* Category Dropdown */}
              <div>
                <label className="block text-sm font-medium mb-1">Category</label>
                <select
                  value={newProduct.category}
                  onChange={(e) => setNewProduct((p) => ({ ...p, category: e.target.value }))}
                  className="w-full px-3 py-2 border rounded-md text-sm"
                >
                  <option value="">Select a Category</option>
                  {categories.map((cat) => (
                    <option key={cat._id} value={cat._id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Stock */}
              <div>
                <label className="block text-sm font-medium mb-1">Stock</label>
                <input
                  type="number"
                  min={0}
                  value={newProduct.stock}
                  onChange={(e) =>
                    setNewProduct((p) => ({ ...p, stock: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 border rounded-md text-sm"
                />
              </div>

              {/* Status */}
              <div>
                <label className="block text-sm font-medium mb-1">Status</label>
                <select
                  value={newProduct.status}
                  onChange={(e) =>
                    setNewProduct((p) => ({ ...p, status: e.target.value as Status }))
                  }
                  className="w-full px-3 py-2 border rounded-md text-sm"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="draft">Draft</option>
                </select>
              </div>

              {/* Images */}
              <div>
                <label className="block text-sm font-medium mb-1">Images (3–5 required)</label>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={onModalFileChange}
                  className="w-full text-sm"
                />
                {previews.length > 0 && (
                  <ul className="mt-3 grid grid-cols-3 gap-2">
                    {previews.map((src, i) => (
                      <li key={`${src}-${i}`} className="relative border rounded overflow-hidden">
                        <Image
                          src={src}
                          alt={`preview-${i}`}
                          width={200}
                          height={200}
                          className="w-full h-24 object-cover"
                          unoptimized
                        />
                        <button
                          type="button"
                          onClick={() => removeSelectedFile(i)}
                          className="absolute top-1 right-1 bg-red-600 text-white text-xs px-1.5 py-0.5 rounded"
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="px-4 py-2 bg-muted rounded-md text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleAddProduct}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
