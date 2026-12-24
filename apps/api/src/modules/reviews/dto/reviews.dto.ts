import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Max, Min } from "class-validator";

export class CreateReviewDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string;
}

export class ModerateReviewDto {
  @IsBoolean()
  isApproved!: boolean;
}
