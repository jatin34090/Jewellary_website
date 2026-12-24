import { Module } from "@nestjs/common";

import { AdminReviewsController, ProductReviewsController } from "./reviews.controller";
import { ReviewsService } from "./reviews.service";

@Module({
  controllers: [ProductReviewsController, AdminReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
