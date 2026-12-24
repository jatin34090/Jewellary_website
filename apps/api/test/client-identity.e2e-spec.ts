import "reflect-metadata";

import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { API, createTestContext, type ApiBody, type TestContext } from "./support/app";
import type { Server } from "node:http";
import { startProxyChain, type ProxyChain } from "./support/proxy-chain";
import { uniquePhone } from "./support/phone";

const RUN = randomUUID().slice(0, 8);
const PASSWORD = "Correct-horse-1";
const SERVICE_KEY = `svc-${RUN}-`.padEnd(40, "x");
const CLIENT_IP = "127.0.0.1";

/** The underlying HTTP server, typed. Nest exposes it as `any`. */
function serverOf(ctx: TestContext): Server {
  return ctx.app.getHttpServer() as Server;
}

/** Starts the app on a real loopback port, so proxies in front of it can reach it. */
async function listen(ctx: TestContext): Promise<number> {
  await ctx.app.listen(0, "127.0.0.1");
  return (serverOf(ctx).address() as AddressInfo).port;
}

function emailFor(label: string): string {
  return `e2e-${RUN}-${label}-${randomUUID().slice(0, 8)}@example.com`;
}

function registerBody(email: string) {
  return { email, phone: uniquePhone(), password: PASSWORD, firstName: "Asha" };
}

/** The IP stored with the newest refresh session for this account. */
async function sessionIpFor(ctx: TestContext, email: string): Promise<string | null> {
  const session = await ctx.prisma.refreshToken.findFirst({
    where: { user: { email } },
    orderBy: { createdAt: "desc" },
    select: { ipAddress: true },
  });
  return session?.ipAddress ?? null;
}

async function registerCustomerToken(ctx: TestContext, label: string): Promise<string> {
  const res = await ctx.http
    .post(`${API}/auth/register`, registerBody(emailFor(label)))
    .expect(201);
  return (res.body as ApiBody<{ accessToken: string }>).data.accessToken;
}

const contexts: TestContext[] = [];
const chains: ProxyChain[] = [];

async function open(options: Parameters<typeof createTestContext>[0]): Promise<TestContext> {
  const ctx = await createTestContext(options);
  contexts.push(ctx);
  return ctx;
}

afterAll(async () => {
  for (const chain of chains) await chain.close();
  for (const ctx of contexts) {
    await ctx.prisma.user.deleteMany({ where: { email: { contains: RUN } } });
    await ctx.app.close();
    await ctx.prisma.$disconnect();
  }
});

describe("Client identity behind real proxy chains", () => {
  it("records the address the proxy saw, not a forged X-Forwarded-For", async () => {
    const ctx = await open({ trustProxy: 1 });
    const port = await listen(ctx);
    const chain = await startProxyChain(port, 1);
    chains.push(chain);

    const email = emailFor("forged-xff");
    await request(chain.url)
      .post(`${API}/auth/register`)
      .set("X-Forwarded-For", "203.0.113.9")
      .send(registerBody(email))
      .expect(201);

    expect(await sessionIpFor(ctx, email)).toBe(CLIENT_IP);
  });

  it("ignores other browser-supplied identity headers", async () => {
    const ctx = await open({ trustProxy: 1 });
    const port = await listen(ctx);
    const chain = await startProxyChain(port, 1);
    chains.push(chain);

    const email = emailFor("other-headers");
    await request(chain.url)
      .post(`${API}/auth/register`)
      .set("X-Real-IP", "203.0.113.10")
      .set("X-Client-IP", "203.0.113.11")
      .set("Forwarded", "for=203.0.113.12")
      .send(registerBody(email))
      .expect(201);

    expect(await sessionIpFor(ctx, email)).toBe(CLIENT_IP);
  });

  it("applies the register limit to the real client, not to forged addresses", async () => {
    const ctx = await open({ trustProxy: 1 });
    const port = await listen(ctx);
    const chain = await startProxyChain(port, 1);
    chains.push(chain);

    // The register limit is 5 per minute. Each attempt forges a different address.
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await request(chain.url)
        .post(`${API}/auth/register`)
        .set("X-Forwarded-For", `203.0.113.${100 + attempt}`)
        .send(registerBody(emailFor(`limit-${attempt}`)))
        .expect(201);
    }
    const blocked = await request(chain.url)
      .post(`${API}/auth/register`)
      .set("X-Forwarded-For", "203.0.113.200")
      .send(registerBody(emailFor("limit-6")))
      .expect(429);
    expect((blocked.body as { error: { code: string } }).error.code).toBe("RATE_LIMITED");
  });

  it("follows two proxy hops when TRUST_PROXY_HOPS is 2", async () => {
    const ctx = await open({ trustProxy: 2 });
    const port = await listen(ctx);
    const chain = await startProxyChain(port, 2);
    chains.push(chain);

    const email = emailFor("two-hops");
    await request(chain.url)
      .post(`${API}/auth/register`)
      .set("X-Forwarded-For", "203.0.113.20")
      .send(registerBody(email))
      .expect(201);

    expect(await sessionIpFor(ctx, email)).toBe(CLIENT_IP);
  });

  it("documents the risk: more trusted hops than real proxies accepts a forged address", async () => {
    // One proxy exists but two hops are trusted. The forged value is then taken as the client.
    // This is why TRUST_PROXY_HOPS must match the real topology. The test pins the behaviour.
    const ctx = await open({ trustProxy: 2 });
    const port = await listen(ctx);
    const chain = await startProxyChain(port, 1);
    chains.push(chain);

    const email = emailFor("too-many-hops");
    await request(chain.url)
      .post(`${API}/auth/register`)
      .set("X-Forwarded-For", "203.0.113.30")
      .send(registerBody(email))
      .expect(201);

    expect(await sessionIpFor(ctx, email)).toBe("203.0.113.30");
  });

  it("ignores X-Forwarded-For entirely when no proxy is configured", async () => {
    const ctx = await open({ trustProxy: 0 });
    const email = emailFor("direct");

    await request(serverOf(ctx))
      .post(`${API}/auth/register`)
      .set("X-Forwarded-For", "203.0.113.40")
      .send(registerBody(email))
      .expect(201);

    expect(await sessionIpFor(ctx, email)).toBe(CLIENT_IP);
  });

  it("strips the internal key at the edge, so a client cannot claim the service identity", async () => {
    const ctx = await open({
      trustProxy: 1,
      env: { INTERNAL_SERVICE_KEY: SERVICE_KEY, SERVICE_RATE_LIMIT_PER_MINUTE: "3" },
    });
    const port = await listen(ctx);
    // Proxy that strips the header, as the Nginx configuration must do (Phase 8).
    const stripping = await startProxyChain(port, 1, { stripHeaders: ["x-internal-service-key"] });
    chains.push(stripping);

    // A client that knows the key but goes through the stripping proxy is public, so the
    // service ceiling of 3 does not apply to its five requests.
    for (let i = 0; i < 5; i += 1) {
      await request(stripping.url)
        .get(`${API}/categories`)
        .set("X-Internal-Service-Key", SERVICE_KEY)
        .expect(200);
    }
  });

  it("counts the same key against the service ceiling when no proxy strips it", async () => {
    const ctx = await open({
      trustProxy: 1,
      env: { INTERNAL_SERVICE_KEY: SERVICE_KEY, SERVICE_RATE_LIMIT_PER_MINUTE: "3" },
    });
    const port = await listen(ctx);
    const passing = await startProxyChain(port, 1);
    chains.push(passing);

    for (let i = 0; i < 3; i += 1) {
      await request(passing.url)
        .get(`${API}/categories`)
        .set("X-Internal-Service-Key", SERVICE_KEY)
        .expect(200);
    }
    await request(passing.url)
      .get(`${API}/categories`)
      .set("X-Internal-Service-Key", SERVICE_KEY)
      .expect(429);
  });
});

describe("Service identity", () => {
  it("counts the storefront key against one ceiling shared across routes", async () => {
    const ctx = await open({
      trustProxy: 0,
      env: { INTERNAL_SERVICE_KEY: SERVICE_KEY, SERVICE_RATE_LIMIT_PER_MINUTE: "3" },
    });
    const server = serverOf(ctx);
    const withKey = (path: string) =>
      request(server).get(path).set("X-Internal-Service-Key", SERVICE_KEY);

    await withKey(`${API}/categories`).expect(200);
    await withKey(`${API}/categories`).expect(200);
    await withKey(`${API}/products`).expect(200);
    // Fourth request, on a different route: the shared ceiling of 3 is reached.
    const blocked = await withKey(`${API}/store/settings`).expect(429);
    expect((blocked.body as { error: { code: string } }).error.code).toBe("RATE_LIMITED");

    // Public requests are unaffected by the service ceiling.
    for (let i = 0; i < 5; i += 1) {
      await request(server).get(`${API}/categories`).expect(200);
    }

    // Wrong, empty, differently cased and repeated keys are public, so none of them is limited here.
    for (const presented of [SERVICE_KEY.slice(1), "", SERVICE_KEY.toUpperCase()]) {
      await request(server)
        .get(`${API}/categories`)
        .set("X-Internal-Service-Key", presented)
        .expect(200);
    }

    // The key in the query string is not a credential.
    await request(server).get(`${API}/categories?internalServiceKey=${SERVICE_KEY}`).expect(200);

    // A request with a user's bearer token is a user request, even with the key present.
    const token = await registerCustomerToken(ctx, "bearer-with-key");
    for (let i = 0; i < 5; i += 1) {
      await request(server)
        .get(`${API}/categories`)
        .set("X-Internal-Service-Key", SERVICE_KEY)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
    }
  });

  it("never lets the service identity reach an admin route without a user", async () => {
    const ctx = await open({ env: { INTERNAL_SERVICE_KEY: SERVICE_KEY } });
    await request(serverOf(ctx))
      .get(`${API}/admin/analytics`)
      .set("X-Internal-Service-Key", SERVICE_KEY)
      .expect(401);
  });

  it("never lets the service identity bypass role checks for a customer", async () => {
    const ctx = await open({ env: { INTERNAL_SERVICE_KEY: SERVICE_KEY } });
    const token = await registerCustomerToken(ctx, "role-check");
    await request(serverOf(ctx))
      .get(`${API}/admin/analytics`)
      .set("X-Internal-Service-Key", SERVICE_KEY)
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
  });

  it("records the public client IP on sessions, never the service identity", async () => {
    const ctx = await open({ trustProxy: 0, env: { INTERNAL_SERVICE_KEY: SERVICE_KEY } });
    const email = emailFor("session-ip");
    await request(serverOf(ctx))
      .post(`${API}/auth/register`)
      .set("X-Internal-Service-Key", SERVICE_KEY)
      .send(registerBody(email))
      .expect(201);

    const stored = await sessionIpFor(ctx, email);
    expect(stored).toBe(CLIENT_IP);
    expect(stored).not.toContain("service");
  });

  it("applies per-route limits to service traffic as well as the ceiling", async () => {
    const ctx = await open({ trustProxy: 0, env: { INTERNAL_SERVICE_KEY: SERVICE_KEY } });
    const server = serverOf(ctx);
    // Register allows 5 per minute. The ceiling of 600 is far away, so the route limit must stop it.
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await request(server)
        .post(`${API}/auth/register`)
        .set("X-Internal-Service-Key", SERVICE_KEY)
        .send(registerBody(emailFor(`route-${attempt}`)))
        .expect(201);
    }
    await request(server)
      .post(`${API}/auth/register`)
      .set("X-Internal-Service-Key", SERVICE_KEY)
      .send(registerBody(emailFor("route-6")))
      .expect(429);
  });
});
