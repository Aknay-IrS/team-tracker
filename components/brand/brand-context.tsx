"use client";

import { createContext, useContext } from "react";
import type { BrandMark } from "@/lib/brand";

/** Team Tracker's own branding: used outside a BrandProvider and on the product pages. */
export const PRODUCT_MARK: BrandMark = { name: "Team Tracker", logoUrl: null, iconUrl: null, custom: false };

const BrandContext = createContext<BrandMark>(PRODUCT_MARK);

/** Provides the workspace's name and logo URLs (set in the root layout from getBrand()). */
export function BrandProvider({ value, children }: { value: BrandMark; children: React.ReactNode }) {
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export const useBrandMark = () => useContext(BrandContext);
