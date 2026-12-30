// scripts/update-product.mjs
// Run with: node --env-file=.env scripts/update-product.mjs

const DOMAIN = process.env.PUBLIC_SHOPIFY_STORE_DOMAIN?.trim();
const API_VERSION = (process.env.PUBLIC_SHOPIFY_STOREFRONT_API_VERSION || '2026-10').trim();
const CLIENT_ID = process.env.SHOPIFY_ADMIN_CLIENT_ID?.trim();
const CLIENT_SECRET = process.env.SHOPIFY_ADMIN_CLIENT_SECRET?.trim();

const PRODUCT_ID = 'gid://shopify/Product/10717564961063';

// Edit these values before running
const CONFIG = {
    vendor: 'Rashmi Sarees',
    price: '12999.00',
    compareAtPrice: '18500.00',
    tags: ['Banarasi Silk', 'Bridal Saree', 'Gold Zari', 'Jaal Weave', 'Maroon'],
    seo: {
        title: 'Maroon Banarasi Silk Bridal Saree with Gold Zari Jaal | Rashmi Sarees',
        description:
            'Maroon Banarasi silk saree featuring antique gold zari floral jaal weave, broad heritage border, and unstitched blouse piece. Demo storefront built with Shopify Headless & Astro.',
    },
    metafields: [
        { key: 'fabric', name: 'Fabric', value: 'Katan Banarasi Silk' },
        { key: 'weave', name: 'Weave', value: 'All-Over Floral Jaal (Jangla)' },
        { key: 'zari_type', name: 'Zari Type', value: 'Antique Gold Zari' },
        { key: 'saree_length', name: 'Saree Length', value: '5.5 meters' },
        { key: 'blouse_piece', name: 'Blouse Piece', value: 'Included (0.8 m unstitched, matching maroon)' },
        { key: 'occasion', name: 'Occasion', value: 'Bridal, Wedding, Reception, Festive' },
        { key: 'care', name: 'Care Instructions', value: 'Dry clean only. Store folded in muslin cloth.' },
        { key: 'origin', name: 'Origin', value: 'Varanasi, Uttar Pradesh' },
    ],
};

if (!DOMAIN || !CLIENT_ID || !CLIENT_SECRET) {
    throw new Error('Missing PUBLIC_SHOPIFY_STORE_DOMAIN, SHOPIFY_ADMIN_CLIENT_ID, or SHOPIFY_ADMIN_CLIENT_SECRET in .env');
}

async function getAdminToken() {
    const res = await fetch(`https://${DOMAIN}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
        }),
    });

    if (!res.ok) {
        throw new Error(`Token exchange failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    if (!data.access_token) throw new Error(`No access_token returned: ${JSON.stringify(data)}`);
    return data.access_token;
}

async function adminGraphQL(token, query, variables = {}) {
    const res = await fetch(`https://${DOMAIN}/admin/api/${API_VERSION}/graphql.json`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': token,
        },
        body: JSON.stringify({ query, variables }),
    });

    if (!res.ok) throw new Error(`Admin HTTP ${res.status}: ${await res.text()}`);
    const json = await res.json();
    if (json.errors?.length) throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
    return json.data;
}

async function main() {
    console.log('1/5 Fetching 24-hour Admin access token...');
    const token = await getAdminToken();

    console.log('2/5 Reading primary variant ID...');
    const existing = await adminGraphQL(
        token,
        `query ($id: ID!) {
      product(id: $id) {
        id
        variants(first: 1) { nodes { id price } }
      }
    }`,
        { id: PRODUCT_ID }
    );

    const variantId = existing.product?.variants?.nodes?.[0]?.id;
    if (!variantId) throw new Error('Product or variant not found.');

    console.log('3/5 Updating vendor, tags, and SEO fields...');
    const prodRes = await adminGraphQL(
        token,
        `mutation ($product: ProductUpdateInput!) {
      productUpdate(product: $product) {
        product { id vendor tags seo { title description } }
        userErrors { field message }
      }
    }`,
        {
            product: {
                id: PRODUCT_ID,
                vendor: CONFIG.vendor,
                tags: CONFIG.tags,
                seo: CONFIG.seo,
            },
        }
    );
    if (prodRes.productUpdate.userErrors.length) {
        throw new Error(`productUpdate errors: ${JSON.stringify(prodRes.productUpdate.userErrors)}`);
    }

    console.log('4/5 Updating variant price & compare-at price...');
    const varRes = await adminGraphQL(
        token,
        `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        productVariants { id price compareAtPrice }
        userErrors { field message }
      }
    }`,
        {
            productId: PRODUCT_ID,
            variants: [{ id: variantId, price: CONFIG.price, compareAtPrice: CONFIG.compareAtPrice }],
        }
    );
    if (varRes.productVariantsBulkUpdate.userErrors.length) {
        throw new Error(`variant errors: ${JSON.stringify(varRes.productVariantsBulkUpdate.userErrors)}`);
    }

    console.log('5/5 Creating Storefront-readable metafield definitions & setting values...');
    for (const mf of CONFIG.metafields) {
        const defRes = await adminGraphQL(
            token,
            `mutation ($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) {
          createdDefinition { id namespace key }
          userErrors { field message code }
        }
      }`,
            {
                definition: {
                    name: mf.name,
                    namespace: 'custom',
                    key: mf.key,
                    ownerType: 'PRODUCT',
                    type: 'single_line_text_field',
                    access: { storefront: 'PUBLIC_READ' },
                },
            }
        );
        const nonTakenErrors = defRes.metafieldDefinitionCreate.userErrors.filter(
            (e) => e.code !== 'TAKEN'
        );
        if (nonTakenErrors.length) {
            throw new Error(`definition error (${mf.key}): ${JSON.stringify(nonTakenErrors)}`);
        }
    }

    const mfRes = await adminGraphQL(
        token,
        `mutation ($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { namespace key value }
        userErrors { field message code }
      }
    }`,
        {
            metafields: CONFIG.metafields.map((mf) => ({
                ownerId: PRODUCT_ID,
                namespace: 'custom',
                key: mf.key,
                type: 'single_line_text_field',
                value: mf.value,
            })),
        }
    );
    if (mfRes.metafieldsSet.userErrors.length) {
        throw new Error(`metafieldsSet errors: ${JSON.stringify(mfRes.metafieldsSet.userErrors)}`);
    }

    console.log('DONE:', {
        vendor: prodRes.productUpdate.product.vendor,
        price: varRes.productVariantsBulkUpdate.productVariants[0],
        metafieldsSet: mfRes.metafieldsSet.metafields.length,
    });
}

main().catch((err) => {
    console.error('FAILED:', err.message);
    process.exit(1);
});