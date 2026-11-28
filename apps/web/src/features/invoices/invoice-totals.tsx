'use client'

import type { InvoiceDto } from '@bizcost/contracts'
import { useTranslation } from 'react-i18next'
import { useFormatQuantity } from '@/features/catalog/unit-parts'
import { TotalsList } from '@/features/quotations/quotation-totals'
import { invoiceTotalsOf, totalsDataKey, totalsLabelKey } from './invoice-total-rows'

// An invoice's totals on its page, a draft's and an issued one's: the rows its PDF prints, in the
// page's language (D-368).

export function InvoiceTotals({
  invoice,
  money,
}: {
  invoice: InvoiceDto
  money: (amount: string) => string
}) {
  const { t } = useTranslation()
  const quantity = useFormatQuantity()
  const rows = invoiceTotalsOf(invoice).totals.map((row) => ({
    key: totalsDataKey(row),
    label: t(
      totalsLabelKey(row.label),
      row.rate ? { rate: quantity(row.rate.vatRate ?? '0'), taxable: money(row.rate.taxable) } : {},
    ),
    value: row.amount,
    strong: row.strong,
  }))
  return <TotalsList rows={rows} money={money} />
}
