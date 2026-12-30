export interface ShopifyMoney {
    amount: string;
    currencyCode: string;
}

export interface ShopifyImage {
    url: string;
    altText: string | null;
    width: number | null;
    height: number | null;
}

export interface ShopifyVariant {
    id: string;
    title: string;
    availableForSale: boolean;
    price: ShopifyMoney;
    compareAtPrice: ShopifyMoney | null;
}

export interface ShopifyMetafield {
    key: string;
    value: string;
}

export interface ShopifyProduct {
    id: string;
    title: string;
    handle: string;
    description: string;
    descriptionHtml: string;
    vendor: string;
    tags: string[];
    featuredImage: ShopifyImage | null;
    images: { nodes: ShopifyImage[] };
    priceRange: { minVariantPrice: ShopifyMoney };
    compareAtPriceRange: { minVariantPrice: ShopifyMoney };
    variants: { nodes: ShopifyVariant[] };
    seo: { title: string | null; description: string | null };
    metafields: Array<ShopifyMetafield | null>;
}

const DOMAIN = import.meta.env.PUBLIC_SHOPIFY_STORE_DOMAIN?.trim();
const API_VERSION = (import.meta.env.PUBLIC_SHOPIFY_STOREFRONT_API_VERSION || '2026-10').trim();
const TOKEN = import.meta.env.PUBLIC_SHOPIFY_STOREFRONT_TOKEN?.trim();

export const STOREFRONT_PUBLIC_CONFIG = {
    domain: DOMAIN ?? '',
    apiVersion: API_VERSION,
    token: TOKEN ?? '',
};

export async function shopifyFetch<T>(
    query: string,
    variables: Record<string, unknown> = {}
): Promise<T> {
    if (!DOMAIN || !TOKEN) {
        throw new Error('Missing PUBLIC_SHOPIFY_STORE_DOMAIN or PUBLIC_SHOPIFY_STOREFRONT_TOKEN in .env');
    }

    const res = await fetch(`https://${DOMAIN}/api/${API_VERSION}/graphql.json`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Storefront-Access-Token': TOKEN,
        },
        body: JSON.stringify({ query, variables }),
    });

    if (!res.ok) {
        throw new Error(`Shopify HTTP ${res.status}: ${await res.text()}`);
    }

    const json = (await res.json()) as { data?: T; errors?: unknown[] };
    if (json.errors?.length || !json.data) {
        throw new Error(`Shopify GraphQL error: ${JSON.stringify(json.errors ?? 'Empty data')}`);
    }

    return json.data;
}

const PRIMARY_PRODUCT_QUERY = `
  query PrimaryProduct {
    products(first: 1) {
      nodes {
        id
        title
        handle
        description
        descriptionHtml
        vendor
        tags
        featuredImage { url altText width height }
        images(first: 6) { nodes { url altText width height } }
        priceRange { minVariantPrice { amount currencyCode } }
        compareAtPriceRange { minVariantPrice { amount currencyCode } }
        variants(first: 10) {
          nodes {
            id
            title
            availableForSale
            price { amount currencyCode }
            compareAtPrice { amount currencyCode }
          }
        }
        seo { title description }
        metafields(identifiers: [
          { namespace: "custom", key: "fabric" },
          { namespace: "custom", key: "weave" },
          { namespace: "custom", key: "zari_type" },
          { namespace: "custom", key: "saree_length" },
          { namespace: "custom", key: "blouse_piece" },
          { namespace: "custom", key: "occasion" },
          { namespace: "custom", key: "care" },
          { namespace: "custom", key: "origin" }
        ]) {
          key
          value
        }
      }
    }
  }
`;

export async function getPrimaryProduct(): Promise<ShopifyProduct> {
    const data = await shopifyFetch<{ products: { nodes: ShopifyProduct[] } }>(
        PRIMARY_PRODUCT_QUERY
    );
    const product = data.products.nodes[0];
    if (!product) {
        throw new Error('No product published to the Headless sales channel.');
    }
    return product;
}

export function formatMoney(amount: string | number, currencyCode = 'INR'): string {
    const numeric = Number(amount);
    if (Number.isNaN(numeric)) return `${currencyCode} ${amount}`;
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: currencyCode,
        maximumFractionDigits: 0,
    }).format(numeric);
}

export function getMetafieldMap(metafields: Array<ShopifyMetafield | null>): Record<string, string> {
    const map: Record<string, string> = {};
    for (const field of metafields) {
        if (field?.key && field.value) {
            map[field.key] = field.value;
        }
    }
    return map;
}