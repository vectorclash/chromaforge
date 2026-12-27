// "Your order is on its way": one email per package, sent by order-watchdog. Printful only writes to
// the store's owner, and Stripe's page promises the customer tracking by email.
//
// Customers are only written to while the SHIPPING_EMAILS secret is "true". A sample to the owner
// (order-watchdog's {"shippingSample": orderId}) works either way.

import { sendMail, sendOrderFailureAlert } from "./orderAlert.ts";
import { fetchShipments, type Shipment } from "./printfulShipments.ts";

const MAX_FAILED_TRIES = 5;
const PRINTFUL_TIMEOUT_MS = 10000;
const REPLY_TO = "support@chromaforge.app";
const PALETTE = ["#0DD0FF", "#752DFF", "#CEE9FF", "#001784", "#D3F292"];
const WIDTHS = [[100], [60, 40], [44, 32, 24], [38, 26, 20, 16], [34, 22, 18, 14, 12], [28, 20, 16, 14, 12, 10]];

const SELECT =
  "id,status,printful_order_id,shipments,shipping_emailed,shipping_email_tries," +
  "order_items(product_title,variant_label,quantity,design_data)";

type Item = {
  product_title: string;
  variant_label: string | null;
  quantity: number;
  design_data: { colors?: unknown } | null;
};
type Order = {
  id: string;
  status: string;
  printful_order_id: string;
  shipments: Shipment[] | null;
  shipping_emailed: string[];
  shipping_email_tries: number;
  order_items: Item[];
};

// Migration 0029 builds the same key in SQL.
export const shipmentKey = (s: Shipment) => s.tracking_number ?? s.tracking_url ?? s.shipped_at;

const escape = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const isUnsent = (s: Shipment, sent: string[]) => {
  const key = shipmentKey(s);
  return key !== null && !s.delivered_at && !sent.includes(key);
};

export function buildShippingEmail(
  item: Item,
  packages: Shipment[],
  { picture = null, part = false }: { picture?: string | null; part?: boolean } = {}
) {
  const title = part ? "Part of your order is on its way" : "Your order is on its way";
  const name = item.product_title.replace(/^All-Over Print /, "");
  const detail = [item.variant_label, item.quantity > 1 ? `Quantity ${item.quantity}` : null].filter(Boolean).join(", ");
  const rest = part ? " The rest will follow in its own package." : "";
  const said = `Your piece is printed, packed and with the carrier.${rest}`;
  const own = Array.isArray(item.design_data?.colors)
    ? item.design_data.colors.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 6)
    : [];
  const colors = own.length > 1 ? own : PALETTE;
  const bar = colors
    .map((c, i) => {
      const w = WIDTHS[colors.length - 1][i];
      return `<td width="${w}%" height="10" bgcolor="${c}" style="height:10px; line-height:10px; font-size:0; background-color:${c};">&nbsp;</td>`;
    })
    .join("");
  const sans = "font-family:Archivo,Arial,Helvetica,sans-serif;";
  const heavy = "font-family:Archivo,'Arial Black',Arial,Helvetica,sans-serif;";

  const links = packages.map((s, i) => ({
    url: s.tracking_url ?? "https://chromaforge.app/account",
    label: s.tracking_url ? (packages.length > 1 ? `Track package ${i + 1}` : "Track package") : "See your order",
    by: [s.carrier, s.tracking_number].filter(Boolean).join(" ")
  }));
  const buttons = links
    .map(
      l => `
            <tr>
              <td style="padding:28px 0 0 0;">
                <table role="presentation" class="button" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td bgcolor="#0DD0FF" style="background-color:#0DD0FF;">
                      <a href="${escape(l.url)}" style="display:inline-block; padding:19px 24px; ${heavy} font-size:20px; font-weight:750; font-stretch:118%; line-height:1.1; color:#0c0c0e; text-decoration:none;">${l.label}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>${
              l.by
                ? `
            <tr>
              <td style="padding:8px 0 0 0; font-family:'JetBrains Mono',Menlo,Consolas,monospace; font-size:12px; line-height:1.4; color:#63635e; word-break:break-all;">${escape(l.by)}</td>
            </tr>`
                : ""
            }`
    )
    .join("");
  const photo = picture
    ? `
            <tr>
              <td bgcolor="#ffffff" style="padding:0; background-color:#ffffff;">
                <img src="${escape(picture)}" width="560" alt="${escape(name)}, as you ordered it" style="display:block; width:100%; max-width:560px; height:auto; border:0; color:#131313; ${sans} font-size:13px;" />
              </td>
            </tr>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${title}</title>
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..900&family=JetBrains+Mono:wght@500&display=swap');
      :root { color-scheme: light; }
      @media (max-width: 480px) {
        .title { font-size: 28px !important; }
        .button a { display: block !important; }
        .button { width: 100% !important; }
      }
    </style>
  </head>
  <body style="margin:0; padding:0; background-color:#f4f4f1;">
    <div style="display:none; max-height:0; overflow:hidden; font-size:1px; line-height:1px; color:#f4f4f1;">${escape(name)}: printed, packed and ready to follow.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f1" style="background-color:#f4f4f1;">
      <tr>
        <td align="center" style="padding:32px 20px 40px 20px;">
          <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:560px; text-align:left;">
            <tr>
              <td style="padding:0 0 24px 0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td width="36" style="padding:0 10px 0 0;"><img src="https://chromaforge.app/email/logo.png" width="36" height="36" alt="" style="display:block; border:0;" /></td>
                    <td style="${heavy} font-size:19px; font-weight:800; font-stretch:122%; line-height:1; color:#131313;">Chromaforge</td>
                  </tr>
                </table>
              </td>
            </tr>${photo}
            <tr>
              <td style="padding:0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" aria-hidden="true"><tr>${bar}</tr></table>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 0 0 0;">
                <h1 class="title" style="margin:0; ${heavy} font-size:34px; font-weight:850; font-stretch:122%; line-height:1.08; color:#131313;">${title}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 0 0 0; ${sans} font-size:16px; line-height:1.5; color:#131313;">
                <b>${escape(name)}</b>${detail ? `<br />${escape(detail)}` : ""}
              </td>
            </tr>
            <tr>
              <td style="padding:14px 0 0 0; ${sans} font-size:16px; line-height:1.5; color:#131313;">${said}</td>
            </tr>${buttons}
            <tr>
              <td style="padding:32px 0 0 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="border-top:1px solid #c9c9c2; padding:16px 0 0 0; ${sans} font-size:14px; line-height:1.5; color:#63635e;">
                      Tracking can take a day or two to start moving.<br />
                      Questions? Reply to this email, or write to <a href="mailto:${REPLY_TO}" style="color:#131313; text-decoration:underline;">${REPLY_TO}</a>.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;
  const text =
    `${title}\n\n${name}${detail ? `\n${detail}` : ""}\n\n${said}\n\n` +
    links.map(l => `${l.label}: ${l.url}${l.by ? `\n${l.by}` : ""}`).join("\n\n") +
    `\n\nTracking can take a day or two to start moving.\nQuestions? Reply to this email, or write to ${REPLY_TO}.\n`;
  return { subject: part ? "Part of your Chromaforge order is on its way" : "Your Chromaforge order is on its way", html, text };
}

// Any order's email, to the owner's own alert address. Changes nothing.
export async function sendShippingSample(supabaseUrl: string, headers: Record<string, string>, orderId: string) {
  const to = Deno.env.get("ORDER_ALERT_EMAIL_TO");
  if (!to || !/^[0-9a-f-]{36}$/.test(orderId)) return false;
  const res = await fetch(`${supabaseUrl}/rest/v1/orders?select=${SELECT}&id=eq.${orderId}`, { headers });
  const order: Order | undefined = res.ok ? (await res.json())[0] : undefined;
  if (!order?.order_items[0]) return false;
  const { moving, picture } = await fetchShipments(order.printful_order_id, AbortSignal.timeout(PRINTFUL_TIMEOUT_MS));
  if (!moving.length) return false;
  await sendMail({ to, replyTo: REPLY_TO, ...buildShippingEmail(order.order_items[0], moving, { picture }) });
  return true;
}

// Writes about every package not yet written about. Returns how many emails went out.
export async function sendShippingEmails(supabaseUrl: string, headers: Record<string, string>): Promise<number> {
  if (Deno.env.get("SHIPPING_EMAILS") !== "true") return 0;
  // Not 'delivered': "on its way" would no longer be true
  const res = await fetch(
    `${supabaseUrl}/rest/v1/orders?select=${SELECT}&status=in.(submitted,on_hold,fulfilled)` +
      `&shipments=not.is.null&printful_order_id=not.is.null`,
    { headers }
  );
  if (!res.ok) throw new Error(`shipped orders query failed (${res.status})`);
  const orders: Order[] = await res.json();
  const due = orders.filter(
    o =>
      o.shipping_email_tries < o.shipping_emailed.length + MAX_FAILED_TRIES &&
      (o.shipments ?? []).some(s => isUnsent(s, o.shipping_emailed))
  );
  const results = await Promise.allSettled(due.map(o => writeAbout(o, supabaseUrl, headers)));
  for (const r of results) if (r.status === "rejected") console.error("shipping-email:", r.reason);
  return results.filter(r => r.status === "fulfilled" && r.value).length;
}

async function writeAbout(order: Order, supabaseUrl: string, headers: Record<string, string>): Promise<boolean> {
  const patch = async (where: string, body: Record<string, unknown>) => {
    const res = await fetch(`${supabaseUrl}/rest/v1/orders?id=eq.${order.id}${where}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`PATCH order ${order.id} -> ${res.status}`);
    return (await res.json()).length > 0;
  };

  const { moving, email, picture } = await fetchShipments(
    order.printful_order_id,
    AbortSignal.timeout(PRINTFUL_TIMEOUT_MS)
  );
  const packages = moving.filter(s => isUnsent(s, order.shipping_emailed));
  if (!packages.length || !order.order_items[0]) return false;

  // Claimed before it is sent: a run that dies in between loses one email, where the other way
  // round would send the same one every five minutes.
  const tries = order.shipping_email_tries + 1;
  const claimed = await patch(`&shipping_email_tries=eq.${order.shipping_email_tries}`, {
    shipping_email_tries: tries,
    shipping_emailed: [...order.shipping_emailed, ...packages.map(shipmentKey)]
  });
  if (!claimed) return false;

  try {
    if (!email) throw new Error("the order has no email address");
    await sendMail({
      to: email,
      replyTo: REPLY_TO,
      ...buildShippingEmail(order.order_items[0], packages, { picture, part: order.status !== "fulfilled" })
    });
    return true;
  } catch (err) {
    await patch(`&shipping_email_tries=eq.${tries}`, { shipping_emailed: order.shipping_emailed });
    if (tries >= order.shipping_emailed.length + MAX_FAILED_TRIES) {
      await sendOrderFailureAlert(
        order.id,
        `It has shipped, but the shipping email could not be sent: ${err instanceof Error ? err.message : err}`,
        "Nothing is wrong with the order itself. Write to the customer with their tracking link, which is on the order in Printful."
      );
    }
    throw err;
  }
}
