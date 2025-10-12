"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import {
  getProduct,
  getCategories,
  type Product,
  type Category,
} from "@/lib/api";
import { toast } from "sonner";

/** Normalize API base; allow fallback to Next.js rewrite (/api) */
const RAW_BASE = process.env.NEXT_PUBLIC_API_BASE || "";
const API_BASE = RAW_BASE.replace(/\/+$/, "");
const buildUrl = (p: string) => {
  const path = p.startsWith("/") ? p : `/${p}`;
  if (API_BASE) return `${API_BASE}${path}`;
  // Fallback: require a rewrite from /api -> backend in next.config.js
  return `${window.location.origin}/api${path}`;
};

/* ----------------------------- helpers ----------------------------- */

type Status = "active" | "inactive" | "draft";

// Some backends return `category` as an id string, a populated object, or {_id}
type WithId = { _id?: string; id?: string };
function extractCategoryId(cat: unknown): string {
  if (!cat) return "";
  if (typeof cat === "string") return cat;
  if (typeof cat === "object") {
    const c = cat as WithId;
    return c._id ?? c.id ?? "";
  }
  return "";
}

function isStatus(v: string): v is Status {
  return v === "active" || v === "inactive" || v === "draft";
}

function toStatus(v: string, fallback: Status = "active"): Status {
  return isStatus(v) ? v : fallback;
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return "Unexpected error";
  }
}

/* ----------------------------- component ----------------------------- */

export default function UpsertProductPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const productId = params?.id ?? "";
  const isCreate = !productId || productId === "new";

  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // FORM FIELDS
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number>(0);
  const [category, setCategory] = useState<string>("");
  const [stock, setStock] = useState<number>(0);
  const [status, setStatus] = useState<Status>("active");

  // Images
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);

  // Previews
  const previews = useMemo(
    () => selectedFiles.map((f) => URL.createObjectURL(f)),
    [selectedFiles]
  );
  useEffect(() => {
    return () => {
      previews.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [previews]);

  // Load categories and (if editing) the product
  useEffect(() => {
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [cats, prod] = await Promise.all([
          getCategories().catch(() => [] as Category[]),
          isCreate ? Promise.resolve(null) : getProduct(productId),
        ]);

        setCategories(cats);

        if (prod) {
          setProduct(prod);
          setName(prod.name);
          setPrice(prod.price);
          setCategory(extractCategoryId((prod as unknown as { category?: unknown })?.category));
          setStock(prod.stock);
          setStatus(toStatus((prod as unknown as { status?: string })?.status ?? "active"));
        } else {
          setCategory((prev) => prev || (cats[0]?._id ?? ""));
        }
      } catch (e) {
        const msg = errorMessage(e);
        setError("Failed to load data");
        if (!isCreate) toast.error(msg || "Failed to load product.");
      } finally {
        setLoading(false);
      }
    })();
  }, [productId, isCreate]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setSelectedFiles((prev) => [...prev, ...Array.from(files)]);
    e.currentTarget.value = "";
  }
  function removeSelected(idx: number) {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx));
  }
  function moveSelected(idx: number, dir: -1 | 1) {
    const j = idx + dir;
    setSelectedFiles((prev) => {
      if (j < 0 || j >= prev.length) return prev;
      const clone = [...prev];
      [clone[idx], clone[j]] = [clone[j], clone[idx]];
      return clone;
    });
  }

  async function readError(res: Response): Promise<string> {
    try {
      const text = await res.text();
      try {
        const json = JSON.parse(text) as { error?: string; message?: string };
        return json?.error || json?.message || text || `${res.status}`;
      } catch {
        return text || `${res.status}`;
      }
    } catch {
      return `${res.status}`;
    }
  }

  async function createProductMultipart(): Promise<Product> {
    if (selectedFiles.length < 3 || selectedFiles.length > 5) {
      throw new Error("Please attach 3–5 images for a new product.");
    }
    const fd = new FormData();
    fd.append("name", name.trim());
    fd.append("price", String(price));
    fd.append("category", category);
    fd.append("stock", String(stock));
    fd.append("status", status);
    selectedFiles.forEach((file) => fd.append("images", file)); // must be 'images'

    const url = buildUrl("/products");
    const res = await fetch(url, { method: "POST", body: fd });
    if (!res.ok) throw new Error(await readError(res));
    return (await res.json()) as Product;
  }

  async function updateProductSmart(): Promise<Product> {
    if (selectedFiles.length > 0) {
      if (selectedFiles.length < 3 || selectedFiles.length > 5) {
        throw new Error("When replacing images, attach 3–5 files.");
      }
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("price", String(price));
      fd.append("category", category);
      fd.append("stock", String(stock));
      fd.append("status", status);
      selectedFiles.forEach((file) => fd.append("images", file));

      const url = buildUrl(`/products/${productId}`);
      const res = await fetch(url, { method: "PUT", body: fd });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as Product;
    }

    const url = buildUrl(`/products/${productId}`);
    const res = await fetch(url, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        price: Number(price),
        category,
        stock: Number(stock),
        status,
      }),
    });
    if (!res.ok) throw new Error(await readError(res));
    return (await res.json()) as Product;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (!name.trim()) return toast.error("Product name is required.");
    if (!category) return toast.error("Please select a category.");
    if (price < 0) return toast.error("Price must be ≥ 0.");
    if (!Number.isInteger(Number(stock)) || Number(stock) < 0) {
      return toast.error("Stock must be a non-negative integer.");
    }

    // Guard: tell the dev if API base is missing and no rewrite fallback probable
    if (!API_BASE && !window?.location?.origin) {
      toast.error("API base is not configured.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      if (isCreate) {
        await toast.promise(createProductMultipart(), {
          loading: "Creating product…",
          success: "Product created.",
          error: (err) => errorMessage(err) || "Failed to create product.",
        });
      } else {
        await toast.promise(updateProductSmart(), {
          loading: "Saving changes…",
          success: "Product updated.",
          error: (err) => errorMessage(err) || "Failed to update product.",
        });
      }
      router.push("/products");
    } catch (e) {
      console.error(e);
      setError(errorMessage(e) || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="p-6">
        <div className="animate-pulse">
          <div className="h-8 bg-muted rounded w-1/4 mb-6" />
          <div className="h-64 bg-muted rounded" />
        </div>
      </div>
    );
  }

  if (error && !isCreate && !product) {
    return (
      <div className="p-6">
        <div className="text-center space-y-4">
          <p className="text-red-700 dark:text-red-300">{error}</p>
          <button
            onClick={() => router.push("/products")}
            className="bg-primary text-primary-foreground px-6 py-2 rounded-lg font-medium hover:opacity-90 transition"
          >
            Back to Products
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground">
          {isCreate ? "Add Product" : "Edit Product"}
        </h1>
        <button
          onClick={() => router.push("/products")}
          className="px-4 py-2 rounded-lg bg-muted text-foreground border border-border hover:bg-muted/80 transition"
        >
          Back to Products
        </button>
      </div>

      <div className="bg-card text-card-foreground shadow rounded-lg p-6 border border-border">
        {error && (
          <div className="mb-4 p-4 rounded-md border border-red-500/20 bg-red-500/10">
            <p className="text-red-700 dark:text-red-300">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Name */}
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">
                Product Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            {/* Price */}
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">
                Price (₹)
              </label>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                min={0}
                step={0.01}
                required
              />
            </div>

            {/* Category */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-sm font-medium text-muted-foreground">
                  Category
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const fresh = await getCategories();
                      setCategories(fresh);
                      toast.success("Categories refreshed");
                    } catch (e) {
                      toast.error(errorMessage(e) || "Failed to refresh categories");
                    }
                  }}
                  className="text-xs px-2 py-1 rounded border border-border bg-muted hover:bg-muted/80"
                  title="Reload categories"
                >
                  Reload
                </button>
              </div>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
                required
                disabled={!categories.length}
              >
                <option value="" disabled>
                  {categories.length ? "Select a category" : "No categories found"}
                </option>
                {categories.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                Categories are fetched from your database.
              </p>
            </div>

            {/* Stock */}
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">
                Stock Quantity
              </label>
              <input
                type="number"
                value={stock}
                onChange={(e) => setStock(Number(e.target.value))}
                className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
                min={0}
                required
              />
            </div>

            {/* Status */}
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(toStatus(e.target.value, status))}
                className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="draft">Draft</option>
              </select>
            </div>

            {/* Images */}
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-muted-foreground mb-2">
                Images {isCreate ? "(3–5 required)" : "(3–5 required only if replacing)"}
              </label>

              <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleFileChange}
                className="w-full px-3 py-2 bg-background text-foreground border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-primary"
              />

              {previews.length > 0 && (
                <>
                  <ul className="mt-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {previews.map((src, i) => (
                      <li
                        key={`${src}-${i}`}
                        className="relative border border-border rounded-lg overflow-hidden"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt={`image-${i}`} className="w-full h-28 object-cover" />
                        <div className="absolute top-1 right-1 flex gap-1">
                          <button
                            type="button"
                            onClick={() => moveSelected(i, -1)}
                            className="px-2 py-1 text-xs rounded bg-muted/80 border border-border"
                            title="Move left"
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            onClick={() => moveSelected(i, 1)}
                            className="px-2 py-1 text-xs rounded bg-muted/80 border border-border"
                            title="Move right"
                          >
                            →
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSelected(i)}
                            className="px-2 py-1 text-xs rounded bg-red-600 text-white"
                            title="Remove"
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-muted-foreground mt-2">
                    {selectedFiles.length} file(s) selected
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => router.push("/products")}
              className="px-6 py-2 rounded bg-muted text-foreground border border-border hover:bg-muted/80 transition"
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              onClick={handleSubmit}
              className="px-6 py-2 rounded bg-primary text-primary-foreground hover:opacity-90 transition disabled:opacity-50"
              disabled={saving}
            >
              {saving
                ? isCreate
                  ? "Creating..."
                  : "Saving..."
                : isCreate
                ? "Create"
                : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
