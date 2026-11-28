import {
  computeSale,
  sumDecimals,
  type InvoiceTotalsLabel,
  type Money,
  type Percent,
  type Quantity,
  type SaleInput,
} from '@bizcost/domain'
import { createI18nInstance, hasKey, LOCALES, pickMessages } from '@bizcost/i18n'
import { describe, expect, it } from 'vitest'
import { INVOICES_MESSAGES, ROOT_MESSAGES } from '../../lib/i18n/route-messages'
import { invoiceTotalsOf, totalsDataKey, totalsLabelKey } from './invoice-total-rows'

// The invoice page shows the totals its PDF prints, read with the rows (D-368): the same rows, labels
// and amounts, in the page's language. Fictional amounts.

const item = (qty: string, unitPrice: string, over: object = {}) => ({
  kind: 'item' as const,
  qty: qty as Quantity,
  unitPrice: unitPrice as Money,
  priceIncludesVat: false,
  vatCategory: 'standard' as const,
  ...over,
})

/** An invoice's DTO fields the page reads, as the API gives them from the engine's amounts. */
function dtoOf(input: SaleInput) {
  const amounts = computeSale(input, 'AED')
  return {
    kind: input.vatRegistered ? ('tax_invoice' as const) : ('invoice' as const),
    currency: 'AED',
    discountTotal: sumDecimals([
      ...amounts.lines.map((line) => line.discount),
      amounts.documentDiscount,
    ]),
    adjustment: amounts.adjustment,
    netTotal: amounts.net,
    vatRates: input.vatRegistered ? amounts.rates : [],
    total: amounts.total,
    roundingDifference: amounts.roundingDifference,
    payable: amounts.payable,
    lines: amounts.lines.map((line, i) => ({
      qty: input.lines[i]!.qty,
      unitPrice: input.lines[i]!.unitPrice,
      priceIncludesVat: line.priceIncludesVat,
      vatRate: line.vatRate,
      net: line.net,
      vat: line.vat,
      total: line.total,
    })),
  }
}

const G4: SaleInput = {
  vatRegistered: true,
  lines: [item('2', '500', { discount: { amount: '100' } }), item('1', '250.50')],
  discount: { percent: '10' as Percent },
}
const G5: SaleInput = {
  vatRegistered: true,
  lines: [item('10', '105', { priceIncludesVat: true })],
  discount: { percent: '10' as Percent },
}
const G21: SaleInput = { ...G4, vatRegistered: false }

const rowsOf = (input: SaleInput) =>
  invoiceTotalsOf(dtoOf(input)).totals.map((row) => [
    totalsDataKey(row),
    row.label,
    row.amount,
    row.strong,
  ])

const LABELS: readonly InvoiceTotalsLabel[] = [
  'subtotal',
  'discount',
  'adjustment',
  'vatIncluded',
  'net',
  'vatRate',
  'zeroRated',
  'exempt',
  'total',
  'roundingDifference',
  'payable',
  'paid',
  'balanceDue',
]

describe("an invoice's totals on its page", () => {
  it("G4: both kinds of discount: the Discount is the rows' column", () => {
    expect(rowsOf(G4)).toEqual([
      ['subtotal', 'subtotal', '1250.50', false],
      ['discount', 'discount', '-215.05', false],
      ['net', 'net', '1035.45', false],
      ['vat-standard-5', 'vatRate', '51.77', false],
      ['total', 'total', '1087.22', true],
    ])
    expect(invoiceTotalsOf(dtoOf(G4)).rows.map((row) => row.discount)).toEqual(['190.00', '25.05'])
  })

  it("G5: prices with VAT, 10 % off: in the rows' basis, then the VAT in them", () => {
    expect(rowsOf(G5)).toEqual([
      ['subtotal', 'subtotal', '1050.00', false],
      ['discount', 'discount', '-105.00', false],
      ['vatIncluded', 'vatIncluded', '-45.00', false],
      ['net', 'net', '900.00', false],
      ['vat-standard-5', 'vatRate', '45.00', false],
      ['total', 'total', '945.00', true],
    ])
    const [vat] = invoiceTotalsOf(dtoOf(G5)).totals.filter((row) => row.kind === 'vat')
    expect(vat!.rate).toEqual({ vatCategory: 'standard', vatRate: '5', taxable: '900.00' })
  })

  it('G21: a plain invoice: Subtotal, Discount, Total, and no VAT in any language', () => {
    expect(rowsOf(G21)).toEqual([
      ['subtotal', 'subtotal', '1250.50', false],
      ['discount', 'discount', '-215.05', false],
      ['total', 'total', '1035.45', true],
    ])
    for (const locale of LOCALES) {
      const i18n = createI18nInstance({
        locale,
        messages: { [locale]: pickMessages(locale, [...ROOT_MESSAGES, ...INVOICES_MESSAGES]) },
      })
      for (const row of invoiceTotalsOf(dtoOf(G21)).totals) {
        const label = i18n.t(totalsLabelKey(row.label))
        expect(label).not.toMatch(/\bVAT\b|\btax\b/i)
        expect(label).not.toContain('ضريب')
      }
    }
  })

  it('the rounding difference and the amount to pay keep the keys the e2e tests read', () => {
    const rounded = { ...dtoOf({ vatRegistered: true, lines: [item('1', '1000')] }) }
    const totals = invoiceTotalsOf({
      ...rounded,
      adjustment: '-47.51',
      netTotal: '952.49',
      vatRates: [{ vatCategory: 'standard', vatRate: '5', net: '952.49', vat: '47.62' }],
      total: '1000.11',
      roundingDifference: '0.01',
      payable: '1000.12',
      lines: [{ ...rounded.lines[0]!, net: '952.49', vat: '47.62', total: '1000.11' }],
    }).totals
    expect(totals.map(totalsDataKey)).toEqual([
      'subtotal',
      'adjustment',
      'net',
      'vat-standard-5',
      'total',
      'difference',
      'payable',
    ])
    expect(totals.at(-1)).toMatchObject({ amount: '1000.12', strong: true })
  })

  it('never shows payments: they stay in the payments panel', () => {
    for (const input of [G4, G5, G21]) {
      const kinds = invoiceTotalsOf(dtoOf(input)).totals.map((row) => row.kind)
      expect(kinds).not.toContain('paid')
      expect(kinds).not.toContain('balanceDue')
    }
  })

  it("every label is in the invoice page's messages, in English and Arabic", () => {
    for (const locale of LOCALES) {
      const i18n = createI18nInstance({
        locale,
        messages: { [locale]: pickMessages(locale, [...ROOT_MESSAGES, ...INVOICES_MESSAGES]) },
      })
      for (const label of LABELS) expect(hasKey(i18n, totalsLabelKey(label)), label).toBe(true)
    }
  })
})
