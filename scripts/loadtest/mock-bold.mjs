#!/usr/bin/env node
/**
 * Local Bold payment-link stand-in for isolated reconcile tests.
 * Never deploy this process and never point production at it.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_BOLD_PORT || 3200);
const links = new Map();

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "POST" && url.pathname === "/loadtest/paid") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (!body.id) {
      json(res, 400, { error: "id_required" });
      return;
    }
    links.set(String(body.id), {
      id: String(body.id),
      status: "PAID",
      total: Number(body.total ?? 0),
      reference: body.reference ?? null,
      transaction_id: body.transactionId ?? `txn_${body.id}`,
      payment_method: body.paymentMethod ?? "PSE",
    });
    json(res, 200, { ok: true });
    return;
  }

  const match = url.pathname.match(/^\/online\/link\/v1\/([^/]+)$/);
  if (req.method === "GET" && match) {
    const id = decodeURIComponent(match[1]);
    const row = links.get(id) ?? {
      id,
      status: "ACTIVE",
      total: 0,
      reference: null,
      transaction_id: null,
      payment_method: null,
    };
    json(res, 200, { payload: row });
    return;
  }

  json(res, 404, { error: "not_found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock bold on ${PORT}`);
});
