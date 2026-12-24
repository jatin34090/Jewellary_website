import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, Public, Roles } from "../../common/auth/auth.decorators";
import type { AuthenticatedUser } from "../../common/auth/authenticated-user";
import { CATALOGUE_ROLES } from "../../common/auth/roles.constants";
import { CreateReviewDto, ModerateReviewDto } from "./dto/reviews.dto";
import { ReviewsService, type ModerationReview, type ProductReviews } from "./reviews.service";

@ApiTags("Reviews")
@Controller("products/:slug/reviews")
export class ProductReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "Approved reviews and the average rating for one product" })
  list(@Param("slug") slug: string): Promise<ProductReviews> {
    return this.reviews.listApproved(slug);
  }

  @ApiBearerAuth()
  @Post()
  @ApiOperation({ summary: "Write a review (signed-in customers; shown after approval)" })
  create(
    @Param("slug") slug: string,
    @Body() dto: CreateReviewDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ status: "PENDING" }> {
    return this.reviews.create(slug, user.id, dto);
  }
}

@ApiTags("Admin: Reviews")
@ApiBearerAuth()
@Roles(...CATALOGUE_ROLES)
@Controller("admin/reviews")
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiOperation({ summary: "List reviews by moderation status (pending by default)" })
  list(@Query("status") status?: string): Promise<ModerationReview[]> {
    return this.reviews.listForModeration(status === "approved" ? "approved" : "pending");
  }

  @Patch(":id")
  @ApiOperation({ summary: "Approve or hide a review" })
  moderate(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ModerateReviewDto,
  ): Promise<{ id: string; isApproved: boolean }> {
    return this.reviews.moderate(id, dto);
  }
}
