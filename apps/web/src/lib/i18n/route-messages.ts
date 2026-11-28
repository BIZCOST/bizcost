import type { MessageSpec } from '@bizcost/i18n'
import type { SettingsSection } from '@/features/settings/sections'

// What each part of the app needs of the translations (D-092): the browser receives only these, in
// the page's language. Every page has ROOT; a route adds the specs of the layouts and pages it is in.
// `emails` is never sent: only the API writes emails.

/** Every page (root layout): the shared words and the error messages. */
export const ROOT_MESSAGES: readonly MessageSpec[] = ['common', 'errors']

/**
 * What a page that bills its document (M3 Step 8) needs of the invoices' words: "This invoice bills"
 * (a quotation's or an order's), "Invoice this sale", and an invoice's row and state (an order's or a
 * customer's invoices).
 */
const INVOICE_LINK_WORDS: MessageSpec = {
  namespace: 'documents',
  paths: [
    'invoices.bill',
    'invoices.start',
    'invoices.list',
    'invoices.status',
    'invoices.kinds',
    'invoices.links',
  ],
}

/**
 * The emirates' names, for the customer form's address (M3 Step 8: asked with Invoices on), wherever
 * the form opens (a customer's page, an order, a sale, a quotation, an invoice).
 */
const EMIRATE_WORDS: MessageSpec = { namespace: 'documents', paths: ['emirates'] }

/** Sign in, sign up, codes, password reset and the invitation page ((auth) layout). */
export const AUTH_MESSAGES: readonly MessageSpec[] = ['auth']

/** The account page: its sections and the code flows of sign-in. */
export const ACCOUNT_MESSAGES: readonly MessageSpec[] = ['account', 'auth']

/** The owner's beta page (D-357). */
export const PLATFORM_MESSAGES: readonly MessageSpec[] = ['platform']

/** Smart Setup: the questions, the review and the module names. */
export const SETUP_MESSAGES: readonly MessageSpec[] = ['setup', 'modules']

/**
 * The Dashboard: its checklist, the setup's statements about the business, and the units of the
 * decision cards (M3 Step 3: what was sold, a cost per unit).
 */
export const DASHBOARD_MESSAGES: readonly MessageSpec[] = [
  'dashboard',
  { namespace: 'setup', paths: ['cap', 'review.groups.about'] },
  { namespace: 'units', paths: ['qty', 'per'] },
  // M3 Step 5: Recent orders' status and payment badges.
  { namespace: 'orders', paths: ['status', 'paymentState'] },
  // M3 Step 8: "Needs a look" lists the deposits recorded without their tax invoice.
  { namespace: 'documents', paths: ['invoices.deposits'] },
]

/**
 * Materials and Products & Services (M2 Step 2; their layouts): the lists, the forms and the unit
 * names.
 */
export const CATALOG_MESSAGES: readonly MessageSpec[] = ['catalog', 'units']

/**
 * Suppliers (M2 Step 3; its layout): the list frame and form words of the catalog, and the
 * purchasing messages.
 */
export const SUPPLIERS_MESSAGES: readonly MessageSpec[] = [
  { namespace: 'catalog', paths: ['list', 'form', 'numbers'] },
  'purchasing',
]

/**
 * Purchases, supplier returns and credit notes (M2 Step 3; its layout): the purchasing messages,
 * the catalog's list and form words (the supplier and material forms open from a purchase) and the
 * unit names.
 */
export const PURCHASES_MESSAGES: readonly MessageSpec[] = ['catalog', 'units', 'purchasing']

/** The starter names of the categories (their order in the pickers, D-167). */
const STARTER_CATEGORIES: MessageSpec = { namespace: 'setup', paths: ['cost_categories'] }

/**
 * Expenses (M2 Step 5; its layout): the expenses messages, the purchasing messages (how it was paid,
 * the document types, receipts, payments and the supplier form), the catalog's list and form words and
 * the starter categories.
 */
export const EXPENSES_MESSAGES: readonly MessageSpec[] = [
  { namespace: 'catalog', paths: ['list', 'form', 'numbers'] },
  'purchasing',
  'expenses',
  STARTER_CATEGORIES,
]

/**
 * Running Costs (M2 Step 5; its layout): the expenses messages (running costs and the shared
 * categories), the catalog's list and form words, the few purchasing words of its form (and of the
 * money box), and the starter categories.
 */
export const RUNNING_COSTS_MESSAGES: readonly MessageSpec[] = [
  { namespace: 'catalog', paths: ['list', 'form', 'numbers'] },
  {
    namespace: 'purchasing',
    paths: [
      'optional',
      'notes',
      'notesHint',
      'tooLong',
      'editor.errors.date',
      'editor.amountPlaceholder',
    ],
  },
  'expenses',
  STARTER_CATEGORIES,
]

/**
 * Product costs (M2 Step 6; its layout): its own words, and the catalog's (the list frame, the
 * product form and the recipe, which open from a product's cost) with the unit names.
 */
export const PRODUCT_COSTS_MESSAGES: readonly MessageSpec[] = ['costing', 'catalog', 'units']

/**
 * Sales (M3 Step 2; its layout; released with Release A, Step 6): the sales messages, the catalog's
 * words and the unit names (a sale line names a product or service, and its
 * quick-add opens the product form), and the purchasing words of the document parts they share (the
 * line editor, the totals, a line's discount; features/documents).
 */
export const SALES_MESSAGES: readonly MessageSpec[] = [
  'sales',
  'catalog',
  'units',
  {
    namespace: 'purchasing',
    paths: [
      'editor',
      'totals',
      'view.discountPercent',
      'view.discountAmount',
      // M3 Step 5: how a customer paid, and the payment form's own checks.
      'paymentMethods',
      'payment',
    ],
  },
  // M3 Step 5: One sale's customer and "They'll pay later", its payments and refunds.
  'orders',
  // M3 Step 8: "Invoice this sale", and a sale an invoice or a credit note posted.
  INVOICE_LINK_WORDS,
  EMIRATE_WORDS,
]

/** The purchasing words the customer payment forms share (how it was paid, a payment's checks). */
const PAYMENT_WORDS: MessageSpec = {
  namespace: 'purchasing',
  paths: ['paymentMethods', 'payment', 'editor'],
}

/**
 * Orders (M3 Step 5; its layout; released with Release A, Step 6): the orders messages and the sales
 * ones (an order's lines, delivery and refunds are a sale's), the catalog's
 * words and the unit names (a line names a product; its quick-add opens the product form), and the
 * purchasing words of the shared document parts, payments and files.
 */
export const ORDERS_MESSAGES: readonly MessageSpec[] = [
  'orders',
  'sales',
  'catalog',
  'units',
  {
    namespace: 'purchasing',
    paths: [
      'editor',
      'totals',
      'view.discountPercent',
      'view.discountAmount',
      'paymentMethods',
      'payment',
      'receipts',
    ],
  },
  // M3 Step 8: an order's invoices, and "Invoice this order".
  INVOICE_LINK_WORDS,
  EMIRATE_WORDS,
]

/**
 * Quotations (M3 Step 7; its layout): their own words (documents), the orders messages (the customer
 * picker and form, an order made from a quotation), a sale's list, branch and "incl. VAT" words, the catalog's
 * words and the unit names (a line names a product or service, typed or picked, and "Save as a work
 * item" opens the product form), and the purchasing words of the shared document parts and files.
 */
export const QUOTATIONS_MESSAGES: readonly MessageSpec[] = [
  { namespace: 'documents', paths: ['quotations', 'pdfFile', 'emirates'] },
  // M3 Step 8: "Invoice this quotation" (everything, a stage, a part or a deposit).
  INVOICE_LINK_WORDS,
  'orders',
  { namespace: 'sales', paths: ['list', 'editor.location', 'view.inclVat'] },
  'catalog',
  'units',
  {
    namespace: 'purchasing',
    paths: ['editor', 'view.discountPercent', 'view.discountAmount', 'receipts'],
  },
]

/**
 * Invoices (M3 Step 8; its layout): their own words and the quotation editor's (an invoice made from
 * scratch has a quotation's lines, discount and "Round the total"), the PDF dialog's, the orders
 * messages (the customer picker and form, payments and what is owed), a sale's list, branch and
 * "incl. VAT" words, the catalog's words and the unit names, and the purchasing words of the shared
 * document parts, payments and files.
 */
export const INVOICES_MESSAGES: readonly MessageSpec[] = [
  {
    namespace: 'documents',
    paths: [
      'invoices',
      'pdfFile',
      // The invoice's page reads its lines in the columns the PDF prints (D-360), and its totals in
      // the PDF's rows (D-368).
      'pdf.table',
      'pdf.totals',
      'pdf.vatCategory',
      'pdf.amountsIn',
      'pdf.amountsInAed',
      'emirates',
      'quotations.editor',
      'quotations.totals',
      'quotations.view.typed',
    ],
  },
  'orders',
  { namespace: 'sales', paths: ['list', 'editor.location', 'view.inclVat'] },
  'catalog',
  'units',
  {
    namespace: 'purchasing',
    paths: [
      'editor',
      'view.discountPercent',
      'view.discountAmount',
      'receipts',
      'paymentMethods',
      'payment',
    ],
  },
]

/**
 * Customers (M3 Step 5; its layout): the orders messages (customers, their orders, payments and what
 * they owe), the catalog's list and form words, and the sales words of a customer's sales. M3 Step 8:
 * their invoices and their statement (its own words, the entries' names and the PDF dialog's).
 */
export const CUSTOMERS_MESSAGES: readonly MessageSpec[] = [
  'orders',
  { namespace: 'catalog', paths: ['list', 'form', 'numbers'] },
  { namespace: 'sales', paths: ['list', 'status', 'view.title'] },
  PAYMENT_WORDS,
  INVOICE_LINK_WORDS,
  { namespace: 'documents', paths: ['invoices.statement', 'pdf.statement', 'pdfFile', 'emirates'] },
]

/** What customers owe (M3 Step 5; its layout): the orders messages and the payment forms' words. */
export const RECEIVABLES_MESSAGES: readonly MessageSpec[] = [
  'orders',
  { namespace: 'catalog', paths: ['list', 'numbers'] },
  { namespace: 'sales', paths: ['list.namesSeparator', 'list.moreItems'] },
  PAYMENT_WORDS,
]

/**
 * Reports → Real profit (M3 Step 3; its layout; released with Release A, Step 6): its own words and
 * the unit names (a product's quantity sold).
 */
export const REPORTS_MESSAGES: readonly MessageSpec[] = ['reports', 'units']

/**
 * Stock (M4 Step 2; its layout; planned until Release A of M4): its own words, the unit names (stock
 * and counts said in packs and units), and the catalog's number messages (a counted quantity), list
 * words ("Show more", the search) and the unit picker's word for a unit of another kind.
 */
export const STOCK_MESSAGES: readonly MessageSpec[] = [
  'stock',
  'units',
  { namespace: 'catalog', paths: ['numbers', 'list', 'form.otherKindOption'] },
]

/** Settings of a business (layout): the section list, the settings home and every section's frame. */
export const SETTINGS_MESSAGES: readonly MessageSpec[] = ['settings']

/**
 * A member's own permissions (Settings → Team → a member, M2 Step 7): the permission groups are named
 * after their modules. "Branches they work in" (M3 Step 2, Q12) has its own words (settings).
 */
export const MEMBER_ACCESS_MESSAGES: readonly MessageSpec[] = ['modules']

/** What each settings section adds (its page). */
export const SETTINGS_SECTION_MESSAGES: Readonly<Record<SettingsSection, readonly MessageSpec[]>> =
  {
    // The sections switching VAT turns on or off, by name.
    // M3 Step 7: the emirates of the address (with Quotations or Invoices on).
    business: [
      'modules',
      { namespace: 'setup', paths: ['review.alsoOn', 'review.alsoOff'] },
      { namespace: 'documents', paths: ['emirates'] },
    ],
    locations: [],
    // The note on a solo business, the invite form's email and "confirm it's you" (ownership).
    members: [
      { namespace: 'setup', paths: ['review.teamNote'] },
      { namespace: 'auth', paths: ['verify', 'fields', 'errors', 'validation'] },
    ],
    // A released module's permissions are grouped under its name.
    roles: ['modules'],
    // Customize BizCost: the setup's rules, statements and module names.
    modules: ['setup', 'modules'],
    // Closing the books: its own words (settings) only.
    books: [],
    // Whether expenses need approval: its own words (settings) only.
    approval: [],
    // Sales channels (M3 Step 2): the presets' names and the commission's box are its own words
    // (settings); the percentage box's placeholder is the purchasing one, and the numbers' messages.
    channels: [
      { namespace: 'purchasing', paths: ['editor.percentPlaceholder'] },
      { namespace: 'catalog', paths: ['numbers'] },
    ],
    // How product costs are worked out: how running costs reach products (costing), the money box's
    // placeholder and "per hour".
    costing: [
      { namespace: 'costing', paths: ['rate', 'time'] },
      { namespace: 'purchasing', paths: ['editor.amountPlaceholder'] },
      { namespace: 'units', paths: ['per.h'] },
      { namespace: 'catalog', paths: ['numbers'] },
    ],
    language: [],
    // Settings → Documents (M3 Step 7): the letterhead preview's emirates and the numbers' messages.
    documents: [
      { namespace: 'documents', paths: ['emirates'] },
      { namespace: 'catalog', paths: ['numbers'] },
    ],
  }
