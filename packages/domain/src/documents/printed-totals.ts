import type Decimal from 'decimal.js'
import type { VatCategory } from '../catalog/keys'
import { fixed, toDec } from '../numbers/decimal'
import type { Money } from '../numbers/kinds'
import { currencyMinorUnit, type CurrencyCode } from '../numbers/rounding'
import { printedRow, type PrintedRow, type PrintedRowInput } from './printed-row'

// An invoice's totals block as it prints, read with its rows (D-368; the owner's decision 5B, D-367).
// Every amount is the sum of a column printed above it, and reading down each step is one + or − with
// its sign printed:
//
//   Subtotal (Σ unit price × qty) + Discount + Rounding adjustment (together: −Σ the Discount column)
//   + VAT included in prices (−Σ the VAT cells of the rows marked "incl. VAT") = Total before VAT
//   (Σ Before VAT); + one VAT row per rate (Σ its VAT cells, "on" Σ its Before VAT cells) = Total
//   (Σ the Total column); + Rounding difference = Amount to pay; − Paid = Balance due (never below 0).
//
// A plain invoice: Subtotal + Discount + Rounding adjustment = Total, then the same payment rows. A row
// that would add nothing is left out; nothing taken off means no Subtotal (the rows already say 0.00).
//
// The Discount is what was offered: the lines' own discounts and the document's, as typed (the stored
// discount_total). The Rounding adjustment is what "Round the total" moved the column by: the rest of
// the column, so the two add up to it and a total rounded up is never called a discount. On a document
// with no price including VAT it is the stored adjustment exactly; on prices with VAT it is with VAT
// (D-221's 1,120.00 → 1,100.00 reads −20.00, where the editor's note says −19.05 before VAT). With no
// stored adjustment the Discount is the column itself. Quotations and the invoice draft editor keep
// D-296's block (printedSubtotal); credit notes keep theirs (D-315).

/** A line of the invoice: its row (D-360) and its VAT. */
export interface InvoiceTotalsLine extends PrintedRowInput {
  readonly vat: string
}

/** One VAT rate of the invoice, as stored (ibg-23). */
export interface InvoiceTotalsRate {
  readonly vatCategory: VatCategory | null
  readonly vatRate: string | null
  /** Its taxable amount (Σ its lines' net). */
  readonly net: string
  readonly vat: string
}

/** The invoice's own stored amounts. */
export interface InvoiceTotalsDocument {
  /** A tax invoice (VAT rows and "Total before VAT"); a plain one never prints VAT. */
  readonly tax: boolean
  /** Σ the lines' own discounts + the document discount, as typed (the stored discount_total). */
  readonly discountTotal: string
  /** "Round the total", before VAT (D-221), as stored. */
  readonly adjustment: string
  /** Σ the lines' net (ibt-109). */
  readonly net: string
  /** In the stored order; ignored on a plain invoice. */
  readonly rates: readonly InvoiceTotalsRate[]
  readonly total: string
  /** ibt-114. */
  readonly roundingDifference: string
  readonly payable: string
  /** What it was paid (the PDF: Σ its payments); null: no payment rows (the page). */
  readonly paid: string | null
}

/** The label of a totals row: `documents.pdf.totals.<label>`. */
export type InvoiceTotalsLabel =
  | 'subtotal'
  | 'discount'
  | 'adjustment'
  | 'vatIncluded'
  | 'net'
  | 'vatRate'
  | 'zeroRated'
  | 'exempt'
  | 'total'
  | 'roundingDifference'
  | 'payable'
  | 'paid'
  | 'balanceDue'

export interface InvoiceTotalsRow {
  readonly kind:
    | 'subtotal'
    | 'discount'
    | 'adjustment'
    | 'vatIncluded'
    | 'net'
    | 'vat'
    | 'total'
    | 'roundingDifference'
    | 'payable'
    | 'paid'
    | 'balanceDue'
  readonly label: InvoiceTotalsLabel
  /** Signed as it prints (a discount and what was paid below zero). */
  readonly amount: Money
  /** The last row only: what is asked. */
  readonly strong: boolean
  /** A VAT row's rate (the raw stored rate) and its taxable amount. */
  readonly rate?: {
    readonly vatCategory: VatCategory | null
    readonly vatRate: string | null
    readonly taxable: Money
  }
}

export interface PrintedInvoiceTotals {
  /** Each line's row, as printedRow gives it. */
  readonly rows: readonly PrintedRow[]
  readonly totals: readonly InvoiceTotalsRow[]
}

/**
 * The rows and the totals block of an invoice, tax or plain (see above). Every amount has the
 * currency's digits, never "-0.00". Throws RangeError for a value that is not a decimal string.
 */
export function printedInvoiceTotals(
  lines: readonly InvoiceTotalsLine[],
  document: InvoiceTotalsDocument,
  currency: CurrencyCode,
): PrintedInvoiceTotals {
  const digits = currencyMinorUnit(currency)
  const print = (value: Decimal) => fixed(value, digits) as Money
  const zero = toDec('0')
  const rows = lines.map((line) => printedRow(line, currency))

  // Subtotal, the Discount column, and the VAT inside the prices of the rows that read to their total.
  const subtotal = rows.reduce((acc, row) => acc.plus(toDec(row.asTyped)), zero)
  const column = rows.reduce((acc, row) => acc.plus(toDec(row.discount)), zero)
  const included = lines.reduce((acc, line, i) => {
    const vat = toDec(line.vat)
    return rows[i]!.includesVat ? acc.plus(vat) : acc
  }, zero)
  const adjustment = toDec(document.adjustment)
  const discountTotal = toDec(document.discountTotal)
  // What was offered, and what the rounding moved the column by: together, the column.
  const discount = adjustment.isZero() ? column : discountTotal
  const rounding = adjustment.isZero() ? zero : discount.minus(column)

  const totals: Omit<InvoiceTotalsRow, 'strong'>[] = []
  const push = (
    kind: InvoiceTotalsRow['kind'],
    label: InvoiceTotalsLabel,
    amount: Decimal,
    rate?: InvoiceTotalsRow['rate'],
  ) => totals.push({ kind, label, amount: print(amount), ...(rate ? { rate } : {}) })

  // Compared as printed: an amount of more digits than the currency's never prints a row of 0.00.
  const prints = (value: Decimal) => !toDec(print(value)).isZero()
  const hasDiscount = prints(discount)
  const hasRounding = prints(rounding)
  if (hasDiscount || hasRounding) {
    push('subtotal', 'subtotal', subtotal)
    if (hasDiscount) push('discount', 'discount', discount.negated())
    if (hasRounding) push('adjustment', 'adjustment', rounding)
    if (document.tax && prints(included)) {
      push('vatIncluded', 'vatIncluded', included.negated())
    }
  }
  if (document.tax) {
    push('net', 'net', toDec(document.net))
    for (const rate of document.rates) {
      push(
        'vat',
        rate.vatCategory === 'exempt'
          ? 'exempt'
          : rate.vatCategory === 'zero_rated'
            ? 'zeroRated'
            : 'vatRate',
        toDec(rate.vat),
        { vatCategory: rate.vatCategory, vatRate: rate.vatRate, taxable: print(toDec(rate.net)) },
      )
    }
  }
  push('total', 'total', toDec(document.total))
  const difference = toDec(document.roundingDifference)
  if (prints(difference)) {
    push('roundingDifference', 'roundingDifference', difference)
    push('payable', 'payable', toDec(document.payable))
  }
  if (document.paid !== null && prints(toDec(document.paid))) {
    const paid = toDec(document.paid)
    const due = toDec(document.payable).minus(paid)
    push('paid', 'paid', paid.negated())
    push('balanceDue', 'balanceDue', due.lt(0) ? zero : due)
  }
  return {
    rows,
    totals: totals.map((row, i) => ({ ...row, strong: i === totals.length - 1 })),
  }
}
