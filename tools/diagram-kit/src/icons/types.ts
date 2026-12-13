export type CloudProvider = "aws" | "gcp" | "azure";

export interface VendoredIcon {
  viewBox: string;
  body: string;
}

export interface VendoredCloudIcon extends VendoredIcon {
  /** service, resource, group, or category, as the vendor's package groups them. */
  kind: string;
  category: string;
}

export interface CloudIconSet {
  provider: CloudProvider;
  source: string;
  release: string;
  icons: Record<string, VendoredCloudIcon>;
}

export type IconProvider = CloudProvider | "brand" | "lucide" | "file";

export interface ResolvedIcon {
  /** Canonical `provider:name` reference, for example `aws:amazon-elastic-kubernetes-service`. */
  ref: string;
  provider: IconProvider;
  viewBox: string;
  body: string;
  /**
   * Monochrome icons are drawn with the element color: lucide icons as strokes,
   * brand marks as fills (defaulting to the brand color).
   */
  paint: { mode: "native" } | { mode: "stroke" } | { mode: "fill"; defaultColor: string };
}
