import { decimalishToNumber, formatMoney } from './money';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PAY_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
};

export type PrintableSaleLike = {
  id: string;
  createdAt: string;
  subtotalCatalog: unknown;
  discountPromotions: unknown;
  manualDiscount?: unknown;
  note?: string | null;
  total: unknown;
  items: Array<{
    quantity: unknown;
    lineTotal: unknown;
    product: { name: string; sku: string };
  }>;
  applications?: Array<{ label: string; discountTotal: unknown }>;
  mixedPayments?: Array<{ kind: string; amount: unknown }>;
};

/**
 * Ventana monocromática y `window.print()` — válido para ticketera térmica 80 mm configurada como impresora de sistema.
 */
export function printSaleTicket(params: {
  branchName: string;
  cashierLabel: string;
  sale: PrintableSaleLike;
}): void {
  const { branchName, cashierLabel, sale } = params;
  const when = new Date(sale.createdAt).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' });

  const linesHtml = sale.items
    .map((it) => {
      const name = esc(it.product.name);
      const sku = esc(it.product.sku);
      const qty = esc(String(decimalishToNumber(it.quantity)));
      const ln = esc(formatMoney(it.lineTotal));
      return `<tr><td colspan="3" style="padding:4px 0;border-bottom:1px dashed #bbb;">${name}<br/><span style="font-size:11px;color:#555;">SKU ${sku}</span></td></tr><tr><td style="padding:2px 0;">${qty} ud</td><td></td><td style="text-align:right">${ln}</td></tr>`;
    })
    .join('');

  const apps = sale.applications?.length
    ? sale.applications
        .map((a) => {
          const d = esc(formatMoney(a.discountTotal));
          return `<li>${esc(a.label)} &nbsp; −${d}</li>`;
        })
        .join('')
    : '';

  const pays = sale.mixedPayments?.length
    ? sale.mixedPayments
        .map((p) => {
          const label = PAY_LABEL[p.kind] ?? p.kind;
          return `<div>${esc(label)} … ${esc(formatMoney(p.amount))}</div>`;
        })
        .join('')
    : '';

  const noteHtml = sale.note?.trim()
    ? `<p style="font-size:11px;margin-top:8px;"><strong>Nota:</strong> ${esc(sale.note.trim())}</p>`
    : '';

  const manual = decimalishToNumber(sale.manualDiscount ?? 0);
  const manualRow =
    manual > 1e-8
      ? `<div>Desc. manual <span style="float:right">−${esc(formatMoney(sale.manualDiscount))}</span></div>`
      : '';

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Venta ${esc(sale.id.slice(0, 8))}</title>
<style>
  body{font-family:'Segoe UI',system-ui,sans-serif;font-size:13px;color:#111;max-width:280px;margin:12px;}
  h1{font-size:16px;text-align:center;margin:0;}
  table{width:100%;border-collapse:collapse;}
  .tot{font-weight:bold;font-size:15px;margin-top:8px;text-align:right;}
</style></head><body>
<h1>POS Tienda</h1>
<p style="text-align:center;margin:4px 0;font-size:12px;">${esc(branchName)}</p>
<hr/>
<p style="font-size:12px;line-height:1.4;">${when}<br/>Venta ${esc(sale.id)}<br/>Cajero: ${esc(cashierLabel)}</p>
<hr/>
<table>${linesHtml}</table>
${apps ? `<div style="margin-top:8px;"><strong>Promociones</strong><ul style="margin:4px 0;padding-left:18px;">${apps}</ul></div>` : ''}
<hr/>
<div>Subtotal cat. <span style="float:right">${esc(formatMoney(sale.subtotalCatalog))}</span></div>
<div>Desc. promos <span style="float:right">−${esc(formatMoney(sale.discountPromotions))}</span></div>
${manualRow}
<hr/>
<p class="tot">TOTAL ${esc(formatMoney(sale.total))}</p>
${pays ? `<div style="margin-top:8px;"><strong>Pagos</strong>${pays}</div>` : ''}
${noteHtml}
<p style="text-align:center;font-size:11px;color:#777;margin-top:16px;">Gracias por su compra</p>
<script>window.onload=function(){window.print();setTimeout(function(){window.close();},320);}</script>
</body></html>`;

  const w = window.open('', '_blank', 'width=360,height=700');
  if (!w) {
    window.alert('Permití ventanas emergentes para imprimir el ticket.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
