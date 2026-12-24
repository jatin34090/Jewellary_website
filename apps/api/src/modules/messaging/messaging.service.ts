import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import * as nodemailer from "nodemailer";

import { ENV, INTEGRATIONS } from "../../config/config.module";
import type { Env } from "../../config/env";
import type { Integrations } from "../../config/integrations";

const MSG91_FLOW_URL = "https://control.msg91.com/api/v5/flow";

/**
 * Sends OTP texts (MSG91) and account emails (SMTP). When a provider is not configured, development
 * prints the message to the server log so the flow can be tested. Production refuses to pretend.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    @Inject(INTEGRATIONS) private readonly integrations: Integrations,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Sends a one-time code by SMS. `phone` is in E.164 form, e.g. +919876543210. */
  async sendOtp(phone: string, code: string): Promise<void> {
    const sms = this.integrations.sms;
    if (!sms) {
      this.devFallback(`SMS OTP for ${phone.slice(0, 4)}******${phone.slice(-2)}: ${code}`);
      return;
    }
    const response = await fetch(MSG91_FLOW_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authkey: sms.authKey },
      body: JSON.stringify({
        template_id: sms.templateId,
        short_url: "0",
        recipients: [{ mobiles: phone.replace(/^\+/, ""), otp: code }],
      }),
    });
    if (!response.ok) {
      this.logger.error(`MSG91 rejected an OTP send with status ${response.status}`);
      throw new ServiceUnavailableException(
        "We could not send the code. Please try again shortly.",
      );
    }
  }

  /** Emails a six-digit code. The purpose only changes the wording. */
  async sendCodeEmail(to: string, code: string, purpose: string): Promise<void> {
    const reason =
      purpose === "RESET_PASSWORD" ? "reset your VRINOOR password" : "confirm your VRINOOR email";
    await this.sendEmail(
      to,
      purpose === "RESET_PASSWORD" ? "Your VRINOOR password reset code" : "Your VRINOOR code",
      `Use this code to ${reason}:\n\n${code}\n\nIt expires in 10 minutes and works once. If you did not ask for it, you can ignore this email.`,
    );
  }

  async sendEmail(to: string, subject: string, text: string): Promise<void> {
    const mail = this.integrations.mail;
    if (!mail) {
      this.devFallback(`Email to ${to}: ${subject}\n${text}`);
      return;
    }
    const transport = nodemailer.createTransport({
      host: mail.host,
      port: mail.port,
      secure: mail.secure,
      auth: { user: mail.user, pass: mail.password },
    });
    try {
      await transport.sendMail({ from: mail.from, to, subject, text });
    } catch (error) {
      this.logger.error(`SMTP send failed: ${error instanceof Error ? error.name : "unknown"}`);
      throw new ServiceUnavailableException(
        "We could not send the email. Please try again shortly.",
      );
    } finally {
      transport.close();
    }
  }

  private devFallback(message: string): void {
    if (this.env.nodeEnv === "production") {
      throw new ServiceUnavailableException("Messaging is not configured on this server.");
    }
    this.logger.warn(`[dev, not sent] ${message}`);
  }
}
