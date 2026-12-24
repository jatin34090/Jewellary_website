import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { API, createTestContext, type ApiBody, type TestContext } from "./support/app";
import { uniquePhone } from "./support/phone";

const RUN = randomUUID().slice(0, 8);
const PASSWORD = "Correct-horse-1";
const SLUG = `variant-media-${RUN}`;

interface VariantMedia {
  images: { url: string }[];
  video: { url: string } | null;
}

interface DetailVariant {
  id: string;
  name: string;
  media: VariantMedia;
}

interface ProductDetail {
  images: { url: string }[];
  video: { url: string } | null;
  variants: DetailVariant[];
}

interface AdminVariant {
  id: string;
  name: string;
  useOwnMedia: boolean;
  images: { id: string; url: string }[];
  videoUrl: string | null;
}

interface AdminProduct {
  id: string;
  variants: AdminVariant[];
}

describe("Colour-level photos and video", () => {
  let ctx: TestContext;
  let adminToken = "";
  let productId = "";
  let goldId = "";
  let roseId = "";

  const photo = (name: string) => `https://res.cloudinary.com/demo/image/upload/${name}.jpg`;
  const clip = (name: string) => `https://res.cloudinary.com/demo/video/upload/${name}.mp4`;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminToken = await signInAdmin(ctx);

    const created = await ctx.http
      .post(
        `${API}/admin/products`,
        {
          sku: `VM-${RUN}`,
          name: "Media Ring",
          description: "Test product",
          price: "1000.00",
          slug: SLUG,
          status: "ACTIVE",
          initialStock: 5,
        },
        adminToken,
      )
      .expect(201);
    productId = (created.body as ApiBody<AdminProduct>).data.id;
    goldId = (created.body as ApiBody<AdminProduct>).data.variants[0]?.id ?? "";

    await ctx.http
      .post(
        `${API}/admin/products/${productId}/images`,
        { url: photo("shared-1"), publicId: "shared-1", isPrimary: true },
        adminToken,
      )
      .expect(201);
    await ctx.http
      .put(
        `${API}/admin/products/${productId}/video`,
        { url: clip("shared-clip"), publicId: "shared-clip" },
        adminToken,
      )
      .expect(200);

    const rose = await ctx.http
      .post(
        `${API}/admin/products/${productId}/variants`,
        { sku: `VM-${RUN}-R`, name: "Rose", initialStock: 3 },
        adminToken,
      )
      .expect(201);
    roseId =
      (rose.body as ApiBody<AdminProduct>).data.variants.find((v) => v.name === "Rose")?.id ?? "";
  });

  afterAll(async () => {
    // Audit rows reference the product, so remove them first. Products cascade to colours and photos.
    await ctx.prisma.auditLog.deleteMany({ where: { entityId: productId } });
    await ctx.prisma.product.deleteMany({ where: { id: productId } });
    await ctx.app.close();
  });

  const detail = async (): Promise<ProductDetail> => {
    const res = await ctx.http.get(`${API}/products/${SLUG}`).expect(200);
    return (res.body as ApiBody<ProductDetail>).data;
  };
  const mediaOf = async (variantId: string): Promise<VariantMedia> => {
    const product = await detail();
    const found = product.variants.find((v) => v.id === variantId);
    if (!found) throw new Error("variant not in the public detail");
    return found.media;
  };

  it("shows the product's photos and video to every colour by default", async () => {
    const gold = await mediaOf(goldId);
    const rose = await mediaOf(roseId);
    expect(gold.images.map((i) => i.url)).toEqual([photo("shared-1")]);
    expect(rose.images.map((i) => i.url)).toEqual([photo("shared-1")]);
    expect(gold.video?.url).toBe(clip("shared-clip"));
    expect(rose.video?.url).toBe(clip("shared-clip"));
  });

  it("gives a colour its own photos and video when it uses its own media", async () => {
    await ctx.http
      .patch(
        `${API}/admin/products/${productId}/variants/${roseId}`,
        { useOwnMedia: true },
        adminToken,
      )
      .expect(200);
    const added = await ctx.http
      .post(
        `${API}/admin/products/${productId}/variants/${roseId}/images`,
        { url: photo("rose-1"), publicId: "rose-1" },
        adminToken,
      )
      .expect(201);
    expect(
      (added.body as ApiBody<AdminProduct>).data.variants.find((v) => v.id === roseId)?.images,
    ).toHaveLength(1);
    await ctx.http
      .put(
        `${API}/admin/products/${productId}/variants/${roseId}/video`,
        { url: clip("rose-clip"), publicId: "rose-clip" },
        adminToken,
      )
      .expect(200);

    const rose = await mediaOf(roseId);
    expect(rose.images.map((i) => i.url)).toEqual([photo("rose-1")]);
    expect(rose.video?.url).toBe(clip("rose-clip"));
    // Gold is unaffected by Rose's own media.
    const gold = await mediaOf(goldId);
    expect(gold.images.map((i) => i.url)).toEqual([photo("shared-1")]);
    expect(gold.video?.url).toBe(clip("shared-clip"));
  });

  it("falls back to the product's photos when a colour with its own media has no photos", async () => {
    const product = (
      await ctx.http.get(`${API}/admin/products/${productId}`, adminToken).expect(200)
    ).body as ApiBody<AdminProduct>;
    const roseImage = product.data.variants.find((v) => v.id === roseId)?.images[0];
    if (!roseImage) throw new Error("Rose has no photo to remove");
    await ctx.http
      .delete(
        `${API}/admin/products/${productId}/variants/${roseId}/images/${roseImage.id}`,
        adminToken,
      )
      .expect(204);

    const rose = await mediaOf(roseId);
    expect(rose.images.map((i) => i.url)).toEqual([photo("shared-1")]);
    expect(rose.video?.url).toBe(clip("rose-clip"));
  });

  it("returns to the product's media when the colour stops using its own", async () => {
    await ctx.http
      .patch(
        `${API}/admin/products/${productId}/variants/${roseId}`,
        { useOwnMedia: false },
        adminToken,
      )
      .expect(200);
    const rose = await mediaOf(roseId);
    expect(rose.video?.url).toBe(clip("shared-clip"));
  });

  it("refuses a photo or video that is not on our Cloudinary account", async () => {
    await ctx.http
      .post(
        `${API}/admin/products/${productId}/variants/${roseId}/images`,
        { url: "https://example.com/photo.jpg", publicId: "x" },
        adminToken,
      )
      .expect(400);
    await ctx.http
      .put(
        `${API}/admin/products/${productId}/variants/${roseId}/video`,
        { url: "https://example.com/clip.mp4", publicId: "x" },
        adminToken,
      )
      .expect(400);
  });
});

async function signInAdmin(ctx: TestContext): Promise<string> {
  const email = `vm-${RUN}-${randomUUID()}@example.com`;
  await ctx.http
    .post(`${API}/auth/register`, {
      email,
      password: PASSWORD,
      phone: uniquePhone(),
      firstName: "Test",
    })
    .expect(201);
  await ctx.prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
  const login = await ctx.http.post(`${API}/auth/login`, { email, password: PASSWORD }).expect(200);
  return (login.body as ApiBody<{ accessToken: string }>).data.accessToken;
}
