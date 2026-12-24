import { Inject, Injectable } from "@nestjs/common";
import { Prisma, type AppPrismaClient, type User, type UserRole } from "@jewellery/database";

import { PRISMA } from "../../prisma/prisma.module";

/** The only shape of a user that leaves the server. Never includes passwordHash or deletedAt. */
export interface PublicUser {
  id: string;
  email: string | null;
  firstName: string;
  lastName: string | null;
  phone: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  role: UserRole;
  createdAt: Date;
}

export interface CreateUserInput {
  email?: string | undefined;
  passwordHash: string;
  firstName: string;
  lastName?: string | undefined;
  phone: string;
}

export function toPublicUser(
  user: Pick<
    User,
    | "id"
    | "email"
    | "firstName"
    | "lastName"
    | "phone"
    | "phoneVerifiedAt"
    | "emailVerifiedAt"
    | "role"
    | "createdAt"
  >,
): PublicUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    phoneVerified: user.phoneVerifiedAt !== null,
    emailVerified: user.emailVerifiedAt !== null,
    role: user.role,
    createdAt: user.createdAt,
  };
}

@Injectable()
export class UsersService {
  constructor(@Inject(PRISMA) private readonly prisma: AppPrismaClient) {}

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { email, deletedAt: null },
    });
  }

  findByPhone(phone: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { phone, deletedAt: null },
    });
  }

  /** Sets the mobile number and clears any earlier verification of it. */
  async setPhone(id: string, phone: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { phone, phoneVerifiedAt: null },
    });
  }

  async markPhoneVerified(id: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id, phoneVerifiedAt: null },
      data: { phoneVerifiedAt: new Date() },
    });
  }

  async markEmailVerified(id: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
  }

  async setPassword(id: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash },
    });
  }

  async findPublicById(id: string): Promise<PublicUser | null> {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });
    return user ? toPublicUser(user) : null;
  }

  findActiveById(id: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null, isActive: true },
    });
  }

  async create(input: CreateUserInput): Promise<User> {
    return this.prisma.user.create({
      data: {
        email: input.email ?? null,
        passwordHash: input.passwordHash,
        firstName: input.firstName,
        lastName: input.lastName ?? null,
        phone: input.phone,
      },
    });
  }

  async recordLogin(id: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  }

  /**
   * The column that broke a unique constraint ("email" or "phone"), or null when it cannot be read.
   * Prisma reports the field in meta.target, either as a list of names or as the index name.
   */
  static uniqueViolationField(error: unknown): string | null {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
    // The driver adapter puts the index name ("User_phone_key") in the error meta, not in meta.target.
    const text = JSON.stringify(error.meta ?? {});
    if (/phone/i.test(text)) return "phone";
    if (/email/i.test(text)) return "email";
    return null;
  }

  /** True when the error is a Prisma unique-constraint violation (P2002), e.g. a duplicate email. */
  static isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
  }
}
