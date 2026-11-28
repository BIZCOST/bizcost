import type { InvoiceDto } from '@bizcost/contracts'
import {
  printedInvoiceTotals,
  type CurrencyCode,
  type InvoiceTotalsLabel,
  type InvoiceTotalsRow,
  type PrintedInvoiceTotals,
} from '@bizcost/domain'
import type { I18nKey } from '@bizcost/i18n'

// An invoice's totals as its page shows them: exactly what its PDF prints (D-368, printedInvoiceTotals),
// read with the rows' columns: Subtotal, Discount, Rounding adjustment, VAT included in prices, Total
// before VAT, VAT per rate, Total, Rounding difference, Amount to pay. A tax invoice is the kind the PDF
// reads (a plain invoice never shows VAT). What was paid and what is still owed stay in the payments
// panel (its live figures), so the page passes no payments: screen = PDF down to the amount to pay.

type Source = Pick<
  InvoiceDto,
  | 'kind'
  | 'currency'
  | 'discountTotal'
  | 'adjustment'
  | 'netTotal'
  | 'total'
  | 'roundingDifference'
  | 'payable'
> & {
  readonly vatRates: readonly InvoiceDto['vatRates'][number][]
  readonly lines: readonly Pick<
    InvoiceDto['lines'][number],
    'qty' | 'unitPrice' | 'priceIncludesVat' | 'vatRate' | 'net' | 'vat' | 'total'
  >[]
}

/** The invoice's rows and totals, as its PDF prints them (without its payments). */
export function invoiceTotalsOf(invoice: Source): PrintedInvoiceTotals {
  const tax = invoice.kind === 'tax_invoice'
  return printedInvoiceTotals(
    invoice.lines.map((line) => ({
      qty: line.qty,
      unitPrice: line.unitPrice,
      priceIncludesVat: line.priceIncludesVat,
      vatRate: line.vatRate,
      net: line.net,
      vat: line.vat,
      total: line.total,
    })),
    {
      tax,
      discountTotal: invoice.discountTotal,
      adjustment: invoice.adjustment,
      net: invoice.netTotal,
      rates: tax ? invoice.vatRates : [],
      total: invoice.total,
      roundingDifference: invoice.roundingDifference,
      payable: invoice.payable,
      paid: null,
    },
    invoice.currency as CurrencyCode,
  )
}

/** The message of a totals row's label (the PDF's own). */
export function totalsLabelKey(label: InvoiceTotalsLabel): I18nKey {
  return `documents.pdf.totals.${label}`
}

/** A row's `data-total` key: the quotation's keys where the e2e tests read them. */
export function totalsDataKey(row: InvoiceTotalsRow): string {
  if (row.kind === 'vat') {
    return `vat-${row.rate?.vatCategory ?? 'none'}-${row.rate?.vatRate ?? ''}`
  }
  return row.kind === 'roundingDifference' ? 'difference' : row.kind
}
