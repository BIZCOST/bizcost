import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { VatCategory } from '../catalog/keys'
import { fixed, toDec } from '../numbers/decimal'
import type { Money, Percent, Quantity } from '../numbers/kinds'
import type { CurrencyCode } from '../numbers/rounding'
import {
  applyDeductions,
  deductionsOf,
  partOfRates,
  rateKey,
  type DocumentRate,
  type RateAmount,
} from './invoice'
import type { LineDiscount } from './line'
import { printedRow } from './printed-row'
import {
  printedInvoiceTotals,
  type InvoiceTotalsDocument,
  type InvoiceTotalsLine,
  type InvoiceTotalsRow,
  type PrintedInvoiceTotals,
} from './printed-totals'
import {
  computeSale,
  printedSubtotal,
  roundTheTotalError,
  saleError,
  solveRoundAmount,
  type SaleAmounts,
  type SaleInput,
  type SaleLineInput,
} from './sale'
import { subtractDecimals, sumDecimals } from './split'

// An invoice's totals read with its rows (D-368; the owner's decision 5B, D-367): every amount is a
// column added up, each step one + or −, the discount before the total and the rounding apart. The
// goldens are the decision's worked cases on the real engine; the properties hold on every invoice the
// engine makes: prices before VAT, with VAT and both kinds, 5 %, 0 % and exempt, line and document
// discounts, "Round the total" up and down, plain invoices, payments, parts and final invoices.
// Fictional amounts only.

const m = (value: string) => value as Money

const item = (
  qty: string,
  unitPrice: string,
  over: Partial<Omit<SaleLineInput, 'kind'>> & { vatCategory?: VatCategory } = {},
): SaleLineInput => ({
  kind: 'item',
  qty: qty as Quantity,
  unitPrice: m(unitPrice),
  priceIncludesVat: false,
  vatCategory: 'standard',
  ...over,
})
const incl = { priceIncludesVat: true }
const off = (amount: string): { discount: LineDiscount } => ({ discount: { amount: m(amount) } })
const percent = (value: string): LineDiscount => ({ percent: value as Percent })

/** An invoice as its document stores it, with what the tests check it against. */
interface Case {
  readonly lines: readonly InvoiceTotalsLine[]
  /** Each line's VAT category (the totals do not need it; the VAT rows are checked by it). */
  readonly categories: readonly (VatCategory | null)[]
  /** Each line's stored subtotal and own discount (today's block was made of them). */
  readonly stored: readonly { readonly subtotal: string; readonly lineDiscount: string }[]
  readonly document: InvoiceTotalsDocument
  readonly currency: CurrencyCode
}

/** The engine's amounts of `input`, rounded to `wanted` when given. */
function saleOf(input: SaleInput, wanted?: string, currency: CurrencyCode = 'AED'): SaleAmounts {
  return wanted ? solveRoundAmount(input, m(wanted), currency).sale : computeSale(input, currency)
}

/** An invoice of a sale's amounts (from scratch, a quotation or an order), as it is stored. */
function invoiceOf(
  input: SaleInput,
  amounts: SaleAmounts,
  paid: string | null = null,
  currency: CurrencyCode = 'AED',
): Case {
  const tax = input.vatRegistered
  return {
    lines: amounts.lines.map((line, i) => ({
      qty: input.lines[i]!.qty,
      unitPrice: input.lines[i]!.unitPrice,
      priceIncludesVat: line.priceIncludesVat,
      vatRate: line.vatRate,
      net: line.net,
      vat: line.vat,
      total: line.total,
    })),
    categories: amounts.lines.map((line) => line.vatCategory),
    stored: amounts.lines.map((line) => ({ subtotal: line.subtotal, lineDiscount: line.discount })),
    document: {
      tax,
      discountTotal: sumDecimals([
        ...amounts.lines.map((line) => line.discount),
        amounts.documentDiscount,
      ]),
      adjustment: amounts.adjustment,
      net: amounts.net,
      rates: tax ? amounts.rates : [],
      total: amounts.total,
      roundingDifference: amounts.roundingDifference,
      payable: amounts.payable,
      paid,
    },
    currency,
  }
}

/** A part of a source (a stage or a deposit, D-302): one line per rate, priced with VAT. */
function partOf(
  source: SaleAmounts,
  billed: readonly DocumentRate[],
  amount: string,
  paid: string | null = null,
  currency: CurrencyCode = 'AED',
): Case {
  const shares = partOfRates(source.rates, billed, m(amount), currency)
  const registered = source.vatRegistered
  const taxed = (rate: RateAmount) =>
    registered && rate.vatRate !== null && toDec(rate.vatRate).gt(0)
  const total = sumDecimals(shares.map((r) => r.gross))
  return {
    lines: shares.map((r) => ({
      qty: '1',
      unitPrice: r.gross,
      priceIncludesVat: taxed(r),
      vatRate: registered ? r.vatRate : null,
      net: r.net,
      vat: r.vat,
      total: r.gross,
    })),
    categories: shares.map((r) => (registered ? r.vatCategory : null)),
    stored: shares.map((r) => ({ subtotal: r.gross, lineDiscount: '0' })),
    document: {
      tax: registered,
      discountTotal: '0',
      adjustment: '0',
      net: sumDecimals(shares.map((r) => r.net)),
      rates: registered ? shares : [],
      total,
      roundingDifference: '0',
      payable: total,
      paid,
    },
    currency,
  }
}

/** The final invoice of a source after its deposit invoices: its lines and one deduction a rate. */
function finalOf(
  input: SaleInput,
  source: SaleAmounts,
  deposits: readonly (readonly RateAmount[])[],
  paid: string | null = null,
  currency: CurrencyCode = 'AED',
): Case | null {
  const deductions = deductionsOf(deposits.map((rates, i) => ({ id: `deposit-${i}`, rates })))
  const after = applyDeductions(source.rates, deductions, currency)
  if (typeof after === 'string') return null
  const work = invoiceOf(input, source, paid, currency)
  const neg = (value: string) => subtractDecimals('0', value)
  return {
    lines: [
      ...work.lines,
      ...deductions.map((d) => ({
        qty: '-1',
        unitPrice: d.net,
        priceIncludesVat: false,
        vatRate: d.vatRate,
        net: neg(d.net),
        vat: neg(d.vat),
        total: neg(sumDecimals([d.net, d.vat])),
      })),
    ],
    categories: [...work.categories, ...deductions.map((d) => d.vatCategory)],
    stored: [
      ...work.stored,
      ...deductions.map((d) => ({ subtotal: neg(d.net), lineDiscount: '0' })),
    ],
    document: {
      ...work.document,
      net: after.net,
      rates: work.document.tax ? after.rates : [],
      total: after.total,
      payable: sumDecimals([after.total, source.roundingDifference]),
    },
    currency,
  }
}

const totalsOf = (c: Case): PrintedInvoiceTotals =>
  printedInvoiceTotals(c.lines, c.document, c.currency)

/** The block as a person reads it: label, amount (and a VAT row's taxable amount); * = strong. */
const block = (c: Case) =>
  totalsOf(c).totals.map(
    (row) =>
      `${row.strong ? '*' : ''}${row.label} ${row.amount}${row.rate ? ` on ${row.rate.taxable}` : ''}`,
  )

const discounts = (c: Case) => totalsOf(c).rows.map((row) => row.discount)

// ---------------------------------------------------------------------------------------------------
// The worked cases (D-368)
// ---------------------------------------------------------------------------------------------------

const G2: SaleInput = {
  vatRegistered: true,
  lines: [item('2', '500', off('100')), item('1', '250.50')],
}
const G4: SaleInput = { ...G2, discount: percent('10') }
const G5: SaleInput = {
  vatRegistered: true,
  lines: [item('10', '105', incl)],
  discount: percent('10'),
}
const G8: SaleInput = {
  vatRegistered: true,
  lines: [item('2', '500', off('100')), item('1', '262.50', { ...incl, ...off('12.50') })],
}

describe('the worked cases', () => {
  it('G1: nothing off, prices before VAT: no Subtotal, as today', () => {
    const c = invoiceOf(
      { vatRegistered: true, lines: [item('2', '500'), item('1', '250.50')] },
      computeSale({ vatRegistered: true, lines: [item('2', '500'), item('1', '250.50')] }, 'AED'),
    )
    expect(discounts(c)).toEqual(['0.00', '0.00'])
    expect(block(c)).toEqual(['net 1250.50', 'vatRate 62.53 on 1250.50', '*total 1313.03'])
  })

  it("G2: a line's own discount only now prints Subtotal and Discount", () => {
    const c = invoiceOf(G2, computeSale(G2, 'AED'))
    expect(discounts(c)).toEqual(['100.00', '0.00'])
    expect(block(c)).toEqual([
      'subtotal 1250.50',
      'discount -100.00',
      'net 1150.50',
      'vatRate 57.53 on 1150.50',
      '*total 1208.03',
    ])
  })

  it('G3: a document discount only, 10 %: as today', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('10', '100'), item('1', '250.50')],
      discount: percent('10'),
    }
    const c = invoiceOf(input, computeSale(input, 'AED'))
    expect(discounts(c)).toEqual(['100.00', '25.05'])
    expect(block(c)).toEqual([
      'subtotal 1250.50',
      'discount -125.05',
      'net 1125.45',
      'vatRate 56.27 on 1125.45',
      '*total 1181.72',
    ])
  })

  it("G4 (D-360's first limit): both kinds of discount: the Discount is the column, 215.05", () => {
    const c = invoiceOf(G4, computeSale(G4, 'AED'))
    expect(discounts(c)).toEqual(['190.00', '25.05'])
    expect(block(c)).toEqual([
      'subtotal 1250.50',
      'discount -215.05',
      'net 1035.45',
      'vatRate 51.77 on 1035.45',
      '*total 1087.22',
    ])
  })

  it("G5 (D-360's second limit): prices with VAT, 10 % off: in the rows' basis, then the VAT in them", () => {
    const c = invoiceOf(G5, computeSale(G5, 'AED'))
    expect(totalsOf(c).rows).toEqual([
      { includesVat: true, asTyped: '1050.00', discount: '105.00' },
    ])
    expect(block(c)).toEqual([
      'subtotal 1050.00',
      'discount -105.00',
      'vatIncluded -45.00',
      'net 900.00',
      'vatRate 45.00 on 900.00',
      '*total 945.00',
    ])
  })

  it('G6: prices with VAT, nothing off: as today', () => {
    const input: SaleInput = { vatRegistered: true, lines: [item('3', '10', incl)] }
    expect(block(invoiceOf(input, computeSale(input, 'AED')))).toEqual([
      'net 28.57',
      'vatRate 1.43 on 28.57',
      '*total 30.00',
    ])
  })

  it("G7: prices with VAT, a line's own discount only", () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('10', '105', { ...incl, ...off('21') }), item('3', '10', incl)],
    }
    expect(block(invoiceOf(input, computeSale(input, 'AED')))).toEqual([
      'subtotal 1080.00',
      'discount -21.00',
      'vatIncluded -50.43',
      'net 1008.57',
      'vatRate 50.43 on 1008.57',
      '*total 1059.00',
    ])
  })

  it('G8: both kinds of price (D-121), each with its own discount', () => {
    const c = invoiceOf(G8, computeSale(G8, 'AED'))
    expect(discounts(c)).toEqual(['100.00', '12.50'])
    expect(block(c)).toEqual([
      'subtotal 1262.50',
      'discount -112.50',
      'vatIncluded -11.90',
      'net 1138.10',
      'vatRate 56.90 on 1138.10',
      '*total 1195.00',
    ])
  })

  it('G9: G8 rounded to 1,200.00: the rounding moved the column by 4.81 (4.76 before VAT)', () => {
    const solved = solveRoundAmount(G8, m('1200.00'), 'AED')
    expect(solved.adjustment).toBe('4.76')
    const c = invoiceOf(G8, solved.sale)
    expect(discounts(c)).toEqual(['96.24', '11.45'])
    expect(block(c)).toEqual([
      'subtotal 1262.50',
      'discount -112.50',
      'adjustment 4.81',
      'vatIncluded -11.95',
      'net 1142.86',
      'vatRate 57.14 on 1142.86',
      '*total 1200.00',
    ])
  })

  it('G10: mixed rates, 5 % off: one VAT row a rate, as today', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [
        item('1', '2000'),
        item('1', '500', { vatCategory: 'zero_rated' }),
        item('1', '300', { vatCategory: 'exempt' }),
      ],
      discount: percent('5'),
    }
    expect(block(invoiceOf(input, computeSale(input, 'AED')))).toEqual([
      'subtotal 2800.00',
      'discount -140.00',
      'net 2660.00',
      'vatRate 95.00 on 1900.00',
      'zeroRated 0.00 on 475.00',
      'exempt 0.00 on 285.00',
      '*total 2755.00',
    ])
  })

  it("G11: D-221's mixed rates rounded to 2,500.00: as today", () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('1', '2000'), item('1', '500', { vatCategory: 'zero_rated' })],
    }
    expect(block(invoiceOf(input, saleOf(input, '2500.00')))).toEqual([
      'subtotal 2500.00',
      'adjustment -96.15',
      'net 2403.85',
      'vatRate 96.15 on 1923.08',
      'zeroRated 0.00 on 480.77',
      '*total 2500.00',
    ])
  })

  it('G12: rounded down, a price before VAT: as today', () => {
    const input: SaleInput = { vatRegistered: true, lines: [item('1', '1066.67')] }
    expect(block(invoiceOf(input, saleOf(input, '1100.00')))).toEqual([
      'subtotal 1066.67',
      'adjustment -19.05',
      'net 1047.62',
      'vatRate 52.38 on 1047.62',
      '*total 1100.00',
    ])
  })

  it('G13: rounded down, a price with VAT: −20.00, as its row reads (−19.05 before VAT)', () => {
    const input: SaleInput = { vatRegistered: true, lines: [item('1', '1120', incl)] }
    const c = invoiceOf(input, saleOf(input, '1100.00'))
    expect(discounts(c)).toEqual(['20.00'])
    expect(block(c)).toEqual([
      'subtotal 1120.00',
      'adjustment -20.00',
      'vatIncluded -52.38',
      'net 1047.62',
      'vatRate 52.38 on 1047.62',
      '*total 1100.00',
    ])
  })

  it('G14: G4 rounded to 1,080.00: the Discount as offered, the rounding apart', () => {
    const c = invoiceOf(G4, saleOf(G4, '1080.00'))
    expect(discounts(c)).toEqual(['195.38', '26.55'])
    expect(block(c)).toEqual([
      'subtotal 1250.50',
      'discount -215.05',
      'adjustment -6.88',
      'net 1028.57',
      'vatRate 51.43 on 1028.57',
      '*total 1080.00',
    ])
  })

  it('G15: rounded up: a rounding, never a discount; one line or two', () => {
    const one: SaleInput = { vatRegistered: true, lines: [item('1', '1000')] }
    const c = invoiceOf(one, saleOf(one, '1100.00'))
    expect(discounts(c)).toEqual(['-47.62'])
    const expected = [
      'subtotal 1000.00',
      'adjustment 47.62',
      'net 1047.62',
      'vatRate 52.38 on 1047.62',
      '*total 1100.00',
    ]
    expect(block(c)).toEqual(expected)
    const two: SaleInput = { vatRegistered: true, lines: [item('1', '600'), item('2', '200')] }
    const d = invoiceOf(two, saleOf(two, '1100.00'))
    expect(discounts(d)).toEqual(['-28.57', '-19.05'])
    expect(block(d)).toEqual(expected)
  })

  it("G16: rounded up with a line's own discount: 68.72 − 8.70 = 100.00 − 39.98", () => {
    const c = invoiceOf(G2, saleOf(G2, '1250.00'))
    expect(discounts(c)).toEqual(['68.72', '-8.70'])
    expect(block(c)).toEqual([
      'subtotal 1250.50',
      'discount -100.00',
      'adjustment 39.98',
      'net 1190.48',
      'vatRate 59.52 on 1190.48',
      '*total 1250.00',
    ])
  })

  it('G17: rounded up, prices with VAT', () => {
    const c = invoiceOf(G5, saleOf(G5, '950.00'))
    expect(discounts(c)).toEqual(['100.00'])
    expect(block(c)).toEqual([
      'subtotal 1050.00',
      'discount -105.00',
      'adjustment 5.00',
      'vatIncluded -45.24',
      'net 904.76',
      'vatRate 45.24 on 904.76',
      '*total 950.00',
    ])
  })

  it('G18: a rounding difference: as today', () => {
    const input: SaleInput = { vatRegistered: true, lines: [item('1', '1000')] }
    expect(block(invoiceOf(input, saleOf(input, '1000.12')))).toEqual([
      'subtotal 1000.00',
      'adjustment -47.51',
      'net 952.49',
      'vatRate 47.62 on 952.49',
      'total 1000.11',
      'roundingDifference 0.01',
      '*payable 1000.12',
    ])
  })

  it('G19: both kinds of price rounded up to 1,300.00, with a rounding difference', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('2', '500', off('100')), item('1', '262.50', incl)],
    }
    const c = invoiceOf(input, saleOf(input, '1300.00'))
    expect(discounts(c)).toEqual(['31.06', '-20.11'])
    expect(block(c)).toEqual([
      'subtotal 1262.50',
      'discount -100.00',
      'adjustment 89.05',
      'vatIncluded -13.46',
      'net 1238.09',
      'vatRate 61.90 on 1238.09',
      'total 1299.99',
      'roundingDifference 0.01',
      '*payable 1300.00',
    ])
  })

  it('G20: payments, and Balance due never below 0.00', () => {
    const amounts = computeSale(G4, 'AED')
    expect(block(invoiceOf(G4, amounts, '500.00')).slice(-3)).toEqual([
      'total 1087.22',
      'paid -500.00',
      '*balanceDue 587.22',
    ])
    expect(block(invoiceOf(G4, amounts, '1200.00')).slice(-3)).toEqual([
      'total 1087.22',
      'paid -1200.00',
      '*balanceDue 0.00',
    ])
    // Nothing paid, or the page (null): no payment rows.
    expect(block(invoiceOf(G4, amounts, '0')).at(-1)).toBe('*total 1087.22')
    expect(block(invoiceOf(G4, amounts, null)).at(-1)).toBe('*total 1087.22')
  })

  it('G21: a plain invoice: Subtotal, Discount, Total; never VAT', () => {
    const input: SaleInput = { ...G4, vatRegistered: false }
    const c = invoiceOf(input, computeSale(input, 'AED'))
    expect(discounts(c)).toEqual(['190.00', '25.05'])
    expect(block(c)).toEqual(['subtotal 1250.50', 'discount -215.05', '*total 1035.45'])
  })

  it('G22, G23: a plain invoice rounded down and up', () => {
    const plain: SaleInput = { ...G4, vatRegistered: false }
    const down = invoiceOf(plain, saleOf(plain, '1000.00'))
    expect(discounts(down)).toEqual(['217.73', '32.77'])
    expect(block(down)).toEqual([
      'subtotal 1250.50',
      'discount -215.05',
      'adjustment -35.45',
      '*total 1000.00',
    ])
    const up: SaleInput = { vatRegistered: false, lines: [item('3', '350')] }
    expect(block(invoiceOf(up, saleOf(up, '1100.00')))).toEqual([
      'subtotal 1050.00',
      'adjustment 50.00',
      '*total 1100.00',
    ])
  })

  it('G24: a price with VAT beside 0 % and exempt, 10 % off', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [
        item('1', '2100', incl),
        item('1', '500', { vatCategory: 'zero_rated' }),
        item('1', '300', { vatCategory: 'exempt' }),
      ],
      discount: percent('10'),
    }
    expect(block(invoiceOf(input, computeSale(input, 'AED')))).toEqual([
      'subtotal 2900.00',
      'discount -290.00',
      'vatIncluded -90.00',
      'net 2520.00',
      'vatRate 90.00 on 1800.00',
      'zeroRated 0.00 on 450.00',
      'exempt 0.00 on 270.00',
      '*total 2610.00',
    ])
  })

  it('G25: prices with VAT and zero-rated, 10 % off, rounded to 1,100.00', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('10', '105', incl), item('1', '200', { vatCategory: 'zero_rated' })],
      discount: percent('10'),
    }
    expect(block(invoiceOf(input, saleOf(input, '1100.00')))).toEqual([
      'subtotal 1250.00',
      'discount -125.00',
      'adjustment -25.00',
      'vatIncluded -44.00',
      'net 1056.00',
      'vatRate 44.00 on 880.00',
      'zeroRated 0.00 on 176.00',
      '*total 1100.00',
    ])
  })

  it('G26: a discount rounded back up: every row 0.00, the block as today', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('1', '1000')],
      discount: percent('10'),
    }
    const c = invoiceOf(input, saleOf(input, '1050.00'))
    expect(discounts(c)).toEqual(['0.00'])
    expect(block(c)).toEqual([
      'subtotal 1000.00',
      'discount -100.00',
      'adjustment 100.00',
      'net 1000.00',
      'vatRate 50.00 on 1000.00',
      '*total 1050.00',
    ])
  })

  describe('parts and final invoices (D-302, D-321)', () => {
    const source: SaleInput = {
      vatRegistered: true,
      lines: [item('1', '60000'), item('2', '20000')],
    }

    it('G27: a deposit, priced with VAT, paid: no Subtotal, as today', () => {
      const c = partOf(computeSale(source, 'AED'), [], '31500.00', '31500.00')
      expect(totalsOf(c).rows).toEqual([
        { includesVat: true, asTyped: '31500.00', discount: '0.00' },
      ])
      expect(c.lines[0]).toMatchObject({ net: '30000.00', vat: '1500.00' })
      expect(block(c)).toEqual([
        'net 30000.00',
        'vatRate 1500.00 on 30000.00',
        'total 31500.00',
        'paid -31500.00',
        '*balanceDue 0.00',
      ])
    })

    it('G28: the final invoice after it: the deposit read as 1 × −30,000.00, as today', () => {
      const work = computeSale(source, 'AED')
      const deposit = partOfRates(work.rates, [], m('31500.00'), 'AED')
      const c = finalOf(source, work, [deposit], '20000.00')!
      expect(totalsOf(c).rows.at(-1)).toEqual({
        includesVat: false,
        asTyped: '-30000.00',
        discount: '0.00',
      })
      expect(block(c)).toEqual([
        'net 70000.00',
        'vatRate 3500.00 on 70000.00',
        'total 73500.00',
        'paid -20000.00',
        '*balanceDue 53500.00',
      ])
    })

    it('G29: the same work 5 % off, a deposit of 30,000.00, then the final invoice', () => {
      const input: SaleInput = { ...source, discount: percent('5') }
      const work = computeSale(input, 'AED')
      const deposit = partOfRates(work.rates, [], m('30000.00'), 'AED')
      expect(block(finalOf(input, work, [deposit])!)).toEqual([
        'subtotal 71428.57',
        'discount -5000.00',
        'net 66428.57',
        'vatRate 3321.43 on 66428.57',
        '*total 69750.00',
      ])
    })

    it('G30: work priced with VAT, 525.00 off, a deposit of 5,000.00, then the final invoice', () => {
      const input: SaleInput = {
        vatRegistered: true,
        lines: [item('10', '1050', incl), item('1', '525', incl)],
        discount: { amount: m('525') },
      }
      const work = computeSale(input, 'AED')
      const deposit = partOfRates(work.rates, [], m('5000.00'), 'AED')
      const c = finalOf(input, work, [deposit])!
      expect(discounts(c)).toEqual(['500.00', '25.00', '0.00'])
      expect(c.lines.at(-1)).toMatchObject({ qty: '-1', unitPrice: '4761.90' })
      expect(block(c)).toEqual([
        'subtotal 6263.10',
        'discount -525.00',
        'vatIncluded -500.00',
        'net 5238.10',
        'vatRate 261.90 on 5238.10',
        '*total 5500.00',
      ])
    })

    it('G31: stages of 11,850.00: no "Discount 0.01" (D-321)', () => {
      const work = computeSale({ vatRegistered: true, lines: [item('1', '37619.05')] }, 'AED')
      expect(work.payable).toBe('39500.00')
      const first = partOf(work, [], '11850.00')
      expect(block(first)).toEqual([
        'net 11285.71',
        'vatRate 564.29 on 11285.71',
        '*total 11850.00',
      ])
      const second = partOf(work, first.document.rates as readonly DocumentRate[], '11850.00')
      expect(block(second)).toEqual([
        'net 11285.72',
        'vatRate 564.28 on 11285.72',
        '*total 11850.00',
      ])
    })

    it('G32: a final invoice of a rounded work, after a deposit, part paid', () => {
      const input: SaleInput = {
        vatRegistered: true,
        lines: [item('1', '18500', off('500')), item('2', '6250')],
        discount: percent('5'),
      }
      const solved = solveRoundAmount(input, m('30000.00'), 'AED')
      const rounded: SaleInput = {
        ...input,
        adjustment: solved.adjustment,
        roundingDifference: solved.roundingDifference,
      }
      const deposit = partOfRates(solved.sale.rates, [], m('10500.00'), 'AED')
      expect(block(finalOf(rounded, solved.sale, [deposit], '12000.00')!)).toEqual([
        'subtotal 21000.00',
        'discount -2025.00',
        'adjustment -403.57',
        'net 18571.43',
        'vatRate 928.57 on 18571.43',
        'total 19500.00',
        'paid -12000.00',
        '*balanceDue 7500.00',
      ])
    })
  })

  it('a currency of 3 decimals prints its own digits', () => {
    const input: SaleInput = {
      vatRegistered: true,
      lines: [item('3', '1.125', off('0.125'))],
    }
    const c = invoiceOf(input, computeSale(input, 'KWD'), null, 'KWD')
    expect(block(c)).toEqual([
      'subtotal 3.375',
      'discount -0.125',
      'net 3.250',
      'vatRate 0.163 on 3.250',
      '*total 3.413',
    ])
  })

  it('throws RangeError for a value that is not a decimal string', () => {
    const c = invoiceOf(G4, computeSale(G4, 'AED'))
    expect(() =>
      printedInvoiceTotals(c.lines, { ...c.document, discountTotal: '1e3' }, 'AED'),
    ).toThrow(RangeError)
    expect(() => printedInvoiceTotals([{ ...c.lines[0]!, vat: 'NaN' }], c.document, 'AED')).toThrow(
      RangeError,
    )
    expect(() => printedInvoiceTotals(c.lines, { ...c.document, paid: '5e2' }, 'AED')).toThrow(
      RangeError,
    )
  })
})

// ---------------------------------------------------------------------------------------------------
// Today's block (build.ts before D-368, with printedSubtotal), for the identity property
// ---------------------------------------------------------------------------------------------------

type Row = Pick<InvoiceTotalsRow, 'kind' | 'label' | 'amount' | 'strong'>

function legacyInvoiceTotals(c: Case): Row[] {
  const digits = c.currency === 'KWD' ? 3 : 2
  const print = (value: string) => fixed(toDec(value), digits) as Money
  const zero = (value: string) => toDec(value).isZero()
  const inv = c.document
  const includesVat = (line: InvoiceTotalsLine) =>
    inv.tax && line.priceIncludesVat && line.vatRate !== null && toDec(line.vatRate).gt(0)
  const lineDiscounts = sumDecimals(c.stored.map((s) => s.lineDiscount))
  const printed = printedSubtotal(
    c.lines.map((line, i) => ({
      amount: m(subtractDecimals(c.stored[i]!.subtotal, c.stored[i]!.lineDiscount)),
      priceIncludesVat: includesVat(line),
      vatRate: line.vatRate as Percent | null,
    })),
    {
      documentDiscount: m(subtractDecimals(inv.discountTotal, lineDiscounts)),
      net: m(inv.net),
      adjustment: m(inv.adjustment),
    },
    c.currency,
  )
  const rows: Omit<Row, 'strong'>[] = []
  const hasDiscount = !zero(printed.discount)
  const hasAdjustment = !zero(inv.adjustment)
  const hasDifference = !zero(inv.roundingDifference)
  if (hasDiscount || hasAdjustment) {
    rows.push({ kind: 'subtotal', label: 'subtotal', amount: print(printed.subtotal) })
  }
  if (hasDiscount) {
    rows.push({
      kind: 'discount',
      label: 'discount',
      amount: print(subtractDecimals('0', printed.discount)),
    })
  }
  if (hasAdjustment) {
    rows.push({ kind: 'adjustment', label: 'adjustment', amount: print(inv.adjustment) })
  }
  if (inv.tax) {
    rows.push({ kind: 'net', label: 'net', amount: print(inv.net) })
    for (const rate of inv.rates) {
      rows.push({
        kind: 'vat',
        label:
          rate.vatCategory === 'exempt'
            ? 'exempt'
            : rate.vatCategory === 'zero_rated'
              ? 'zeroRated'
              : 'vatRate',
        amount: print(rate.vat),
      })
    }
  }
  const paid = inv.paid ?? '0'
  rows.push({ kind: 'total', label: 'total', amount: print(inv.total) })
  if (hasDifference) {
    rows.push({
      kind: 'roundingDifference',
      label: 'roundingDifference',
      amount: print(inv.roundingDifference),
    })
    rows.push({ kind: 'payable', label: 'payable', amount: print(inv.payable) })
  }
  if (!zero(paid)) {
    rows.push({ kind: 'paid', label: 'paid', amount: print(subtractDecimals('0', paid)) })
    const due = subtractDecimals(inv.payable, paid)
    rows.push({
      kind: 'balanceDue',
      label: 'balanceDue',
      amount: print(toDec(due).lt(0) ? '0' : due),
    })
  }
  return rows.map((row, i) => ({ ...row, strong: i === rows.length - 1 }))
}

// ---------------------------------------------------------------------------------------------------
// The properties: every invoice the engine makes
// ---------------------------------------------------------------------------------------------------

/** A decimal string up to `maxWhole` with `digits` decimals, from whole numbers. */
const decimal = (maxWhole: number, digits: number) =>
  fc.integer({ min: 0, max: maxWhole * 10 ** digits }).map((value) => {
    const text = String(value).padStart(digits + 1, '0')
    return `${text.slice(0, -digits)}.${text.slice(-digits)}`
  })

const lineArbitrary = (priced: fc.Arbitrary<boolean>): fc.Arbitrary<SaleLineInput> =>
  fc
    .record({
      kind: fc.constantFrom('item', 'item', 'item', 'delivery', 'charge'),
      vatCategory: fc.constantFrom<VatCategory>('standard', 'standard', 'zero_rated', 'exempt'),
      qty: decimal(50, 3).filter((qty) => toDec(qty).gt(0)),
      unitPrice: decimal(5000, 2),
      priceIncludesVat: priced,
      discount: fc.oneof(
        { weight: 3, arbitrary: fc.constant(null) },
        { weight: 1, arbitrary: decimal(40, 2).map(percent) },
        { weight: 1, arbitrary: decimal(300, 2).map((amount) => ({ amount: m(amount) })) },
      ),
    })
    .map(({ kind, vatCategory, qty, unitPrice, priceIncludesVat, discount }): SaleLineInput => {
      const base = { qty: qty as Quantity, unitPrice: m(unitPrice), priceIncludesVat, discount }
      return kind === 'delivery'
        ? { kind: 'delivery', ...base }
        : { kind: kind as 'item' | 'charge', vatCategory, ...base }
    })

/**
 * Prices before VAT, with VAT or both kinds; a document discount dropped where it is refused.
 * `identity`: prices before VAT and no line's own discount (today's block, P5).
 */
const documents = (currency: CurrencyCode, identity = false): fc.Arbitrary<SaleInput> =>
  fc
    .constantFrom<'before' | 'with' | 'both'>(...(identity ? (['before'] as const) : WAYS))
    .chain((ways) =>
      fc.record({
        lines: fc.array(
          lineArbitrary(ways === 'both' ? fc.boolean() : fc.constant(ways === 'with')).map(
            (line) => (identity ? { ...line, discount: null } : line),
          ),
          { minLength: 1, maxLength: 8 },
        ),
        vatRegistered: fc.boolean(),
        discount: fc.oneof(
          { weight: 2, arbitrary: fc.constant(null) },
          { weight: 1, arbitrary: decimal(30, 2).map(percent) },
          { weight: 1, arbitrary: decimal(500, 2).map((amount) => ({ amount: m(amount) })) },
        ),
      }),
    )
    .map((input) =>
      saleError(input, currency)?.code === 'document_discount_mixed_prices'
        ? { ...input, discount: null }
        : input,
    )
    .filter((input) => saleError(input, currency) === null)

/** "Round the total" to 40–160 % of the total (some to round tens), when it can be. */
function rounded(
  input: SaleInput,
  rounding: { percent: number; tens: boolean } | null,
  currency: CurrencyCode,
): { input: SaleInput; amounts: SaleAmounts } {
  const amounts = computeSale(input, currency)
  if (rounding === null) return { input, amounts }
  const exact = toDec(amounts.total).times(rounding.percent).dividedBy(100)
  const wanted = rounding.tens
    ? fixed(exact.dividedBy(10).toDecimalPlaces(0).times(10), currency === 'KWD' ? 3 : 2)
    : fixed(exact, currency === 'KWD' ? 3 : 2)
  if (roundTheTotalError(input, m(wanted), currency) !== null) return { input, amounts }
  const solved = solveRoundAmount(input, m(wanted), currency)
  return {
    input: {
      ...input,
      adjustment: solved.adjustment,
      roundingDifference: solved.roundingDifference,
    },
    amounts: solved.sale,
  }
}

/** Paid: nothing, 0, or 0 to more than it asks. */
const paidArbitrary = fc.oneof(
  fc.constant<number | null>(null),
  fc.constant<number | null>(0),
  fc.integer({ min: 0, max: 130 }),
)
const paidOf = (share: number | null, payable: string, currency: CurrencyCode) =>
  share === null
    ? null
    : fixed(toDec(payable).times(share).dividedBy(100), currency === 'KWD' ? 3 : 2)

const roundingArbitrary = fc.option(
  fc.record({ percent: fc.integer({ min: 40, max: 160 }), tens: fc.boolean() }),
  { nil: null },
)

/** An invoice of a sale, a part of a source, or a final invoice after a deposit. */
const cases = (currency: CurrencyCode, identity = false): fc.Arbitrary<Case> =>
  fc
    .record({
      shape: fc.constantFrom<'sale' | 'part' | 'final'>('sale', 'sale', 'sale', 'part', 'final'),
      input: documents(currency, identity),
      rounding: roundingArbitrary,
      share: fc.integer({ min: 1, max: 99 }),
      paid: paidArbitrary,
    })
    .map(({ shape, input: typed, rounding, share, paid }): Case | null => {
      const { input, amounts } = rounded(typed, rounding, currency)
      if (shape === 'sale')
        return invoiceOf(input, amounts, paidOf(paid, amounts.payable, currency), currency)
      const digits = currency === 'KWD' ? 3 : 2
      const part = fixed(toDec(amounts.total).times(share).dividedBy(100), digits)
      if (toDec(part).lte(0)) return null
      if (shape === 'part') {
        // A part of a source registered for VAT is priced with VAT: not today's identity.
        if (identity && input.vatRegistered) return null
        return partOf(amounts, [], part, paidOf(paid, part, currency), currency)
      }
      const deposit = partOfRates(amounts.rates, [], m(part), currency)
      const final = finalOf(input, amounts, [deposit], null, currency)
      if (final === null) return null
      return {
        ...final,
        document: { ...final.document, paid: paidOf(paid, final.document.payable, currency) },
      }
    })
    .filter((c): c is Case => c !== null)

const WAYS = ['before', 'with', 'both'] as const

const ORDER: readonly InvoiceTotalsRow['kind'][] = [
  'subtotal',
  'discount',
  'adjustment',
  'vatIncluded',
  'net',
  'vat',
  'total',
  'roundingDifference',
  'payable',
  'paid',
  'balanceDue',
]

const amountOf = (totals: readonly InvoiceTotalsRow[], kind: InvoiceTotalsRow['kind']) =>
  totals.find((row) => row.kind === kind)?.amount
const has = (totals: readonly InvoiceTotalsRow[], kind: InvoiceTotalsRow['kind']) =>
  totals.some((row) => row.kind === kind)
const eq = (a: string, b: string) => toDec(a).eq(toDec(b))
const isZero = (value: string) => toDec(value).isZero()

/** Σ of `values` (decimal strings). */
const sum = (values: readonly string[]) => sumDecimals(values.length ? values : ['0'])

const RUNS = { numRuns: 1000 }

describe('the totals read with the rows (D-368)', () => {
  it('P1: each amount is a column added up', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const { rows, totals } = totalsOf(c)
        const column = sum(rows.map((row) => row.discount))
        if (has(totals, 'subtotal')) {
          expect(eq(amountOf(totals, 'subtotal')!, sum(rows.map((row) => row.asTyped)))).toBe(true)
        }
        // Discount + Rounding adjustment = −the Discount column; neither printed: it is 0.
        const offered = sum([
          amountOf(totals, 'discount') ?? '0',
          amountOf(totals, 'adjustment') ?? '0',
        ])
        expect(eq(offered, subtractDecimals('0', column))).toBe(true)
        const included = sum(c.lines.filter((_, i) => rows[i]!.includesVat).map((l) => l.vat))
        if (has(totals, 'vatIncluded')) {
          expect(eq(amountOf(totals, 'vatIncluded')!, subtractDecimals('0', included))).toBe(true)
        }
        if (c.document.tax) {
          expect(eq(amountOf(totals, 'net')!, sum(c.lines.map((l) => l.net)))).toBe(true)
          for (const row of totals.filter((r) => r.kind === 'vat')) {
            const key = rateKey({ vatCategory: row.rate!.vatCategory, vatRate: row.rate!.vatRate })
            const at = c.lines.filter(
              (l, i) => rateKey({ vatCategory: c.categories[i]!, vatRate: l.vatRate }) === key,
            )
            expect(eq(row.amount, sum(at.map((l) => l.vat)))).toBe(true)
            expect(eq(row.rate!.taxable, sum(at.map((l) => l.net)))).toBe(true)
          }
        }
        expect(eq(amountOf(totals, 'total')!, sum(c.lines.map((l) => l.total)))).toBe(true)
      }),
      RUNS,
    )
  })

  it('P2: reading down, each step is one + or −', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const { totals } = totalsOf(c)
        const total = amountOf(totals, 'total')!
        const reached = c.document.tax ? amountOf(totals, 'net')! : total
        if (has(totals, 'subtotal')) {
          const steps = ['subtotal', 'discount', 'adjustment', 'vatIncluded'] as const
          const added = sum(steps.map((kind) => amountOf(totals, kind) ?? '0'))
          expect(eq(added, reached), `${added} ≠ ${reached}`).toBe(true)
        }
        if (c.document.tax) {
          const vat = totals.filter((r) => r.kind === 'vat').map((r) => r.amount)
          expect(eq(sum([reached, ...vat]), total)).toBe(true)
        }
        const payable = amountOf(totals, 'payable') ?? total
        expect(eq(sum([total, amountOf(totals, 'roundingDifference') ?? '0']), payable)).toBe(true)
        if (has(totals, 'balanceDue')) {
          const due = sum([payable, amountOf(totals, 'paid')!])
          expect(eq(amountOf(totals, 'balanceDue')!, toDec(due).lt(0) ? '0' : due)).toBe(true)
        }
      }),
      RUNS,
    )
  })

  it('P3: which rows print, in a fixed order, the last one strong', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const { rows, totals } = totalsOf(c)
        expect(has(totals, 'subtotal')).toBe(has(totals, 'discount') || has(totals, 'adjustment'))
        const included = sum(c.lines.filter((_, i) => rows[i]!.includesVat).map((l) => l.vat))
        expect(has(totals, 'vatIncluded')).toBe(
          c.document.tax && has(totals, 'subtotal') && !isZero(included),
        )
        const difference = !isZero(c.document.roundingDifference)
        expect(has(totals, 'roundingDifference')).toBe(difference)
        expect(has(totals, 'payable')).toBe(difference)
        const paid = c.document.paid !== null && !isZero(c.document.paid)
        expect(has(totals, 'paid')).toBe(paid)
        expect(has(totals, 'balanceDue')).toBe(paid)
        const positions = totals.map((row) => ORDER.indexOf(row.kind))
        expect(positions).toEqual([...positions].sort((a, b) => a - b))
        expect(totals.filter((row) => row.kind !== 'vat').length).toBe(
          new Set(totals.filter((row) => row.kind !== 'vat').map((row) => row.kind)).size,
        )
        expect(totals.map((row) => row.strong)).toEqual(
          totals.map((_, i) => i === totals.length - 1),
        )
      }),
      RUNS,
    )
  })

  it('P4: a plain invoice has no VAT rows, whatever its data says', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const plain: InvoiceTotalsDocument = {
          ...c.document,
          tax: false,
          rates: c.document.rates.length
            ? c.document.rates
            : [{ vatCategory: 'standard', vatRate: '5', net: '1.00', vat: '0.05' }],
        }
        const { totals } = printedInvoiceTotals(c.lines, plain, c.currency)
        for (const kind of ['vatIncluded', 'net', 'vat'] as const) {
          expect(has(totals, kind)).toBe(false)
        }
      }),
      RUNS,
    )
  })

  it("P5: no price with VAT and no line's own discount: today's block, row for row", () => {
    fc.assert(
      fc.property(cases('AED', true), (c) => {
        const { rows, totals } = totalsOf(c)
        const own = sum(c.stored.map((s) => s.lineDiscount))
        fc.pre(!rows.some((row) => row.includesVat) && isZero(own))
        expect(
          totals.map(({ kind, label, amount, strong }) => ({ kind, label, amount, strong })),
        ).toEqual(legacyInvoiceTotals(c))
      }),
      RUNS,
    )
  })

  it('P6: no price with VAT: the Rounding adjustment is the stored adjustment', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const { rows, totals } = totalsOf(c)
        fc.pre(!rows.some((row) => row.includesVat))
        if (isZero(c.document.adjustment)) expect(has(totals, 'adjustment')).toBe(false)
        else expect(eq(amountOf(totals, 'adjustment')!, c.document.adjustment)).toBe(true)
      }),
      RUNS,
    )
  })

  it('P7: the Discount is never above 0; the Rounding adjustment has the stored sign', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const { totals } = totalsOf(c)
        const discount = amountOf(totals, 'discount')
        if (discount !== undefined) expect(toDec(discount).lt(0)).toBe(true)
        const adjustment = amountOf(totals, 'adjustment')
        if (adjustment !== undefined) {
          expect(toDec(adjustment).comparedTo(0)).toBe(toDec(c.document.adjustment).comparedTo(0))
        }
      }),
      RUNS,
    )
  })

  it("P8: the Subtotal is the lines' stored subtotals (a deduction its own; a part its amount)", () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        const { totals } = totalsOf(c)
        const subtotal = amountOf(totals, 'subtotal')
        if (subtotal !== undefined) {
          expect(eq(subtotal, sum(c.stored.map((s) => s.subtotal)))).toBe(true)
        }
      }),
      RUNS,
    )
  })

  it.each(['AED', 'KWD'] as const)('P9: never "-0", always the digits of %s', (currency) => {
    const digits = currency === 'KWD' ? 3 : 2
    const shape = new RegExp(`^-?\\d+\\.\\d{${digits}}$`)
    fc.assert(
      fc.property(cases(currency), (c) => {
        for (const row of totalsOf(c).totals) {
          for (const amount of [row.amount, ...(row.rate ? [row.rate.taxable] : [])]) {
            expect(amount).toMatch(shape)
            expect(amount).not.toMatch(/^-0\.0+$/)
          }
        }
      }),
      RUNS,
    )
  })

  it('P10: the rows are printedRow of each line', () => {
    fc.assert(
      fc.property(cases('AED'), (c) => {
        expect(totalsOf(c).rows).toEqual(c.lines.map((line) => printedRow(line, c.currency)))
      }),
      RUNS,
    )
  })
})
