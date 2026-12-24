import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";

import { MessagingModule } from "../messaging/messaging.module";
import { UsersModule } from "../users/users.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { TokenService } from "./token.service";
import { VerificationService } from "./verification.service";

@Module({
  imports: [UsersModule, MessagingModule, JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, TokenService, VerificationService],
})
export class AuthModule {}
