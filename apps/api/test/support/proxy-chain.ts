import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";

export interface ProxyChain {
  /** Address of the outermost proxy. Clients connect here. */
  url: string;
  close(): Promise<void>;
}

/**
 * Starts `hops` reverse proxies on 127.0.0.1 in front of `targetPort`. Each one behaves like Nginx
 * with `proxy_add_x_forwarded_for`: it appends the address the connection came from to whatever
 * X-Forwarded-For the client sent, and passes the rest of the request on. `stripHeaders` names
 * headers the proxy removes first, as Nginx would for internal-only headers.
 */
export async function startProxyChain(
  targetPort: number,
  hops: number,
  options: { stripHeaders?: string[] } = {},
): Promise<ProxyChain> {
  const servers: Server[] = [];
  let upstreamPort = targetPort;

  for (let index = 0; index < hops; index += 1) {
    const forwardTo = upstreamPort;
    const server = createServer((req, res) => {
      const headers: IncomingHttpHeaders = { ...req.headers };
      const strip = new Set((options.stripHeaders ?? []).map((name) => name.toLowerCase()));
      for (const name of Object.keys(headers)) {
        if (strip.has(name)) Reflect.deleteProperty(headers, name);
      }
      const previous = req.headers["x-forwarded-for"];
      const seenFrom = req.socket.remoteAddress ?? "";
      const chain = [previous, seenFrom].filter((part) => part !== undefined && part !== "");
      headers["x-forwarded-for"] = chain.map(String).join(", ");

      const upstream = httpRequest(
        { host: "127.0.0.1", port: forwardTo, method: req.method, path: req.url, headers },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstream.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    servers.push(server);
    upstreamPort = (server.address() as AddressInfo).port;
  }

  return {
    url: `http://127.0.0.1:${upstreamPort}`,
    close: async () => {
      await Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((resolve) => {
              server.close(() => {
                resolve();
              });
            }),
        ),
      );
    },
  };
}
