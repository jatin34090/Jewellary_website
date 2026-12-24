import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

import { PublicUserDto } from "../../users/dto/public-user.dto";

const normaliseEmail = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

const PHONE_PATTERN = /^\+?[0-9 ()-]{10,20}$/;
const PHONE_MESSAGE = "Enter a valid 10-digit mobile number";

export class RegisterDto {
  @ApiPropertyOptional({ example: "asha@example.com", maxLength: 255 })
  @IsOptional()
  @Transform(normaliseEmail)
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiProperty({
    example: "+919876543210",
    description: "Required. Verified by a one-time SMS code.",
  })
  @Transform(trimmed)
  @Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })
  phone!: string;

  @ApiProperty({ example: "Asha", maxLength: 100 })
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @ApiPropertyOptional({ example: "Rao", maxLength: 100 })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @Length(1, 100)
  lastName?: string;

  @ApiProperty({
    minLength: 8,
    maxLength: 128,
    description: "At least 8 characters, including a letter and a digit.",
  })
  @IsString()
  @Length(8, 128)
  @Matches(/[A-Za-z]/, { message: "password must contain at least one letter" })
  @Matches(/\d/, { message: "password must contain at least one digit" })
  password!: string;
}

export class LoginDto {
  @ApiPropertyOptional({ example: "+919876543210 or asha@example.com" })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(255)
  identifier?: string;

  /** Older clients send `email`. It works the same as `identifier`. */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @Transform(normaliseEmail)
  @IsString()
  @MaxLength(255)
  email?: string;

  // Upper bound prevents very long inputs from making the memory-hard hash expensive.
  @ApiProperty({ maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  // Upper bound prevents very long inputs from making the memory-hard hash expensive.
  @ApiProperty({ maxLength: 128 })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class SetPhoneDto {
  @ApiProperty({ example: "+919876543210" })
  @Transform(trimmed)
  @Matches(PHONE_PATTERN, { message: PHONE_MESSAGE })
  phone!: string;
}

export class VerifyPhoneDto {
  @ApiProperty({ example: "482913" })
  @Transform(trimmed)
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code" })
  code!: string;
}

export class VerifyEmailDto {
  @ApiProperty({ description: "The token from the verification link." })
  @IsString()
  @Length(20, 200)
  token!: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: "+919876543210 or asha@example.com" })
  @Transform(trimmed)
  @IsString()
  @Length(1, 255)
  identifier!: string;
}

export class VerifyResetCodeDto {
  @ApiProperty({ example: "+919876543210 or asha@example.com" })
  @Transform(trimmed)
  @IsString()
  @Length(1, 255)
  identifier!: string;

  @ApiProperty({ example: "482913" })
  @Transform(trimmed)
  @Matches(/^\d{6}$/, { message: "Enter the 6-digit code" })
  code!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: "The reset token returned after the code was checked. Works once." })
  @IsString()
  @Length(20, 200)
  resetToken!: string;

  @ApiProperty({
    minLength: 8,
    maxLength: 128,
    description: "At least 8 characters, including a letter and a digit.",
  })
  @IsString()
  @Length(8, 128)
  @Matches(/[A-Za-z]/, { message: "password must contain at least one letter" })
  @Matches(/\d/, { message: "password must contain at least one digit" })
  password!: string;
}

export class ResetTokenResponseDto {
  @ApiProperty({ description: "Single-use token that authorises one password change." })
  resetToken!: string;

  @ApiProperty({ description: "Seconds until the token expires." })
  expiresIn!: number;
}

export class AuthResponseDto {
  @ApiProperty({ description: "Short-lived bearer token for the Authorization header." })
  accessToken!: string;

  @ApiProperty({ example: "Bearer" })
  tokenType!: string;

  @ApiProperty({ description: "Access token lifetime in seconds." })
  expiresIn!: number;

  @ApiProperty({ type: PublicUserDto })
  user!: PublicUserDto;
}
