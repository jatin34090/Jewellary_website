import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { AppPrismaClient } from "@jewellery/database";

import { PRISMA } from "../../prisma/prisma.module";
import { summarizeRatings } from "../products/product.views";
import type { CreateReviewDto, ModerateReviewDto } from "./dto/reviews.dto";

export interface PublicReview {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  authorName: string;
  createdAt: string;
}

export interface ProductReviews {
  rating: { average: number | null; count: number };
  items: PublicReview[];
}

export interface ModerationReview {
  id: string;
  productName: string;
  productSlug: string;
  authorName: string;
  rating: number;
  title: string | null;
  body: string | null;
  isApproved: boolean;
  createdAt: string;
}

const LIST_LIMIT = 50;

/** "Priya Sharma" becomes "Priya S." so customers' full names stay private. */
function authorName(user: { firstName: string; lastName: string | null }): string {
  const initial = user.lastName?.trim().charAt(0);
  return initial ? `${user.firstName} ${initial}.` : user.firstName;
}

@Injectable()
export class ReviewsService {
  constructor(@Inject(PRISMA) private readonly prisma: AppPrismaClient) {}

  async listApproved(slug: string): Promise<ProductReviews> {
    const product = await this.findLiveProduct(slug);
    const where = { productId: product.id, isApproved: true };
    const [rows, approved] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: LIST_LIMIT,
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          createdAt: true,
          user: { select: { firstName: true, lastName: true } },
        },
      }),
      this.prisma.review.findMany({ where, select: { rating: true } }),
    ]);

    return {
      rating: summarizeRatings(approved),
      items: rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        title: row.title,
        body: row.body,
        authorName: authorName(row.user),
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** New reviews wait for moderation, so they are not public until an admin approves them. */
  async create(slug: string, userId: string, dto: CreateReviewDto): Promise<{ status: "PENDING" }> {
    const product = await this.findLiveProduct(slug);
    const existing = await this.prisma.review.findUnique({
      where: { productId_userId: { productId: product.id, userId } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException("You have already reviewed this piece.");
    }

    await this.prisma.review.create({
      data: {
        productId: product.id,
        userId,
        rating: dto.rating,
        title: dto.title?.trim() || null,
        body: dto.body?.trim() || null,
        isApproved: false,
      },
    });
    return { status: "PENDING" };
  }

  async listForModeration(status: "pending" | "approved"): Promise<ModerationReview[]> {
    const rows = await this.prisma.review.findMany({
      where: { isApproved: status === "approved" },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        rating: true,
        title: true,
        body: true,
        isApproved: true,
        createdAt: true,
        product: { select: { name: true, slug: true } },
        user: { select: { firstName: true, lastName: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      productName: row.product.name,
      productSlug: row.product.slug,
      authorName: authorName(row.user),
      rating: row.rating,
      title: row.title,
      body: row.body,
      isApproved: row.isApproved,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async moderate(id: string, dto: ModerateReviewDto): Promise<{ id: string; isApproved: boolean }> {
    const existing = await this.prisma.review.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new NotFoundException("Review not found.");
    }
    const updated = await this.prisma.review.update({
      where: { id },
      data: { isApproved: dto.isApproved },
      select: { id: true, isApproved: true },
    });
    return updated;
  }

  private async findLiveProduct(slug: string): Promise<{ id: string }> {
    const product = await this.prisma.product.findFirst({
      where: { slug, status: "ACTIVE", deletedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException("Product not found.");
    }
    return product;
  }
}
